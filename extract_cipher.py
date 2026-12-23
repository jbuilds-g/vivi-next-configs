#!/usr/bin/env python3
"""Independent YouTube player config updater for vivi-next.

Fetches the active YouTube web player JS hash, extracts signature timestamp
(sts), signature transform reference (sig), and n-throttle transform hint
(nClass), then merges new entries into player_configs.json without discarding
previously captured hashes.
"""

from __future__ import annotations

import json
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

OUTPUT_PATH = Path("player_configs.json")
IFRAME_API_URL = "https://www.youtube.com/iframe_api"
PLAYER_JS_TEMPLATES = (
    "https://www.youtube.com/s/player/{player_hash}/player_ias.vflset/en_US/base.js",
    "https://www.youtube.com/s/player/{player_hash}/player_es6.vflset/en_US/base.js",
)
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/132.0.0.0 Safari/537.36"
)


def fetch_text(url: str, timeout: int = 30) -> str:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept-Language": "en-US,en;q=0.9",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="replace")


def fetch_player_hash() -> str:
    sources = (
        IFRAME_API_URL,
        "https://www.youtube.com/embed/dQw4w9WgXcQ",
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    )
    pattern = re.compile(r"\\?/s\\?/player\\?/([0-9a-fA-F]{6,16})\\?/")
    last_preview = ""
    for url in sources:
        try:
            body = fetch_text(url)
        except urllib.error.URLError as exc:
            last_preview = f"{url} -> {exc}"
            continue
        match = pattern.search(body)
        if match:
            return match.group(1)
        last_preview = f"{url} -> {body[:200]!r}"
    raise RuntimeError(f"Could not find player hash. Last response: {last_preview}")


def fetch_player_js(player_hash: str) -> str:
    last_err: Exception | None = None
    for template in PLAYER_JS_TEMPLATES:
        url = template.format(player_hash=player_hash)
        try:
            return fetch_text(url)
        except urllib.error.URLError as exc:
            last_err = exc
    raise RuntimeError(f"Failed to download player JS for {player_hash}: {last_err}")


def extract_sts(player_js: str) -> int | None:
    match = re.search(r"(?:signatureTimestamp|sts)\s*[:=]\s*(\d{5,6})", player_js)
    return int(match.group(1)) if match else None


def extract_sig_expr(player_js: str) -> str | None:
    # Matches common call sites where the decipher function receives the sig string.
    patterns = (
        r"\b[cs]\s*&&\s*[adf]\.set\([^,]+,\s*encodeURIComponent\(([a-zA-Z0-9$]+)\(",
        r"\bm\s*=\s*([a-zA-Z0-9$]{2,})\(decodeURIComponent\(h\.s\)\)",
        r"alr\s*==\s*\"yes\".*?([a-zA-Z0-9$]{2,})\(decodeURIComponent\(",
    )
    for pattern in patterns:
        match = re.search(pattern, player_js)
        if match:
            func_name = match.group(1)
            return f"{func_name}(INPUT)"
    return None


def extract_n_class(player_js: str) -> str | None:
    patterns = (
        r"\.get\(\"n\"\)\)&&\(b=([a-zA-Z0-9$]+)(?:\[(\d+)\])?\(b\)",
        r"([a-zA-Z0-9$]+)\s*=\s*function\([a-zA-Z0-9$]+\)\{var\s+[a-zA-Z0-9$]+=[a-zA-Z0-9$]+\.split\(\"\"\)",
    )
    for pattern in patterns:
        match = re.search(pattern, player_js)
        if match:
            return match.group(1)
    return None


def load_existing_config(path: Path) -> dict:
    if not path.exists():
        return {
            "schemaVersion": 1,
            "disabledClients": ["WEB_CREATOR"],
            "players": {},
        }
    data = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(data, dict):
        raise ValueError("Existing player_configs.json must be a JSON object.")
    data.setdefault("schemaVersion", 1)
    data.setdefault("disabledClients", ["WEB_CREATOR"])
    data.setdefault("players", {})
    return data


def main() -> int:
    config = load_existing_config(OUTPUT_PATH)
    player_hash = fetch_player_hash()
    print(f"Active player hash: {player_hash}")

    player_js = fetch_player_js(player_hash)
    sts = extract_sts(player_js)
    sig = extract_sig_expr(player_js)
    n_class = extract_n_class(player_js)

    print(f"Extracted -> sts={sts}, sig={sig}, nClass={n_class}")

    if sts is None and sig is None and n_class is None:
        print("Warning: extraction found no usable fields; keeping existing config.")
        return 0

    existing = config["players"].get(player_hash, {})
    updated_entry = {
        "sig": sig or existing.get("sig", ""),
        "nClass": n_class or existing.get("nClass", ""),
        "sts": sts if sts is not None else existing.get("sts", 0),
        "aliases": existing.get("aliases", []),
    }

    if updated_entry == existing:
        print(f"No changes needed for player {player_hash}.")
        return 0

    config["players"][player_hash] = updated_entry
    config["updatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    OUTPUT_PATH.write_text(json.dumps(config, indent=2) + "\n", encoding="utf-8")
    print(f"Updated {OUTPUT_PATH} for player {player_hash}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
