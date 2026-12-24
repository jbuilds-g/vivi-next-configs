import https from "node:https";
import { createHash } from "node:crypto";
import { HASH } from "./schema.mjs";

const hosts = new Set([
  "www.youtube.com",
  "music.youtube.com",
  "m.youtube.com",
  "www.youtube-nocookie.com",
]);
const UA = "Mozilla/5.0";
const limit = 12 * 1024 * 1024;

export function playerUrl(hash) {
  if (!HASH.test(hash)) throw Error("Invalid player hash");
  return (
    "https://www.youtube.com/s/player/" +
    hash +
    "/player_ias.vflset/en_GB/base.js"
  );
}

export function extractHashes(text) {
  return [
    ...new Set(
      [
        ...text
          .replaceAll("\\/", "/")
          .matchAll(/\/s\/player\/([a-f0-9]{8})\//g),
      ].map((m) => m[1]),
    ),
  ];
}

export function fingerprint(buffer) {
  const source = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  // Vivi's FunctionNameExtractor uses String.take(10000).toByteArray(), not raw bytes.
  // JVM encodes a trailing unpaired surrogate as '?', while Node uses U+FFFD.
  const prefix = source.slice(0, 10000).replace(/[\uD800-\uDBFF]$/, "?");
  return {
    source,
    alias: createHash("md5").update(prefix).digest("hex").slice(0, 8),
    sha256: createHash("sha256").update(buffer).digest("hex"),
  };
}

export function fetchBytes(
  url,
  { maxBytes = limit, hops = 2, signal = AbortSignal.timeout(20000) } = {},
) {
  const target = new URL(url);
  if (
    target.protocol !== "https:" ||
    !hosts.has(target.hostname) ||
    target.username ||
    target.password ||
    target.port
  )
    throw Error("Unsupported discovery origin");
  return new Promise((resolve, reject) => {
    const request = https.get(
      target,
      {
        maxHeaderSize: 128 * 1024,
        signal,
        headers: { "User-Agent": UA, "Accept-Encoding": "identity" },
      },
      (response) => {
        const status = response.statusCode;
        if (
          status >= 300 &&
          status < 400 &&
          response.headers.location &&
          hops > 0
        ) {
          response.resume();
          try {
            resolve(
              fetchBytes(new URL(response.headers.location, target), {
                maxBytes,
                hops: hops - 1,
                signal,
              }),
            );
          } catch (error) {
            reject(error);
          }
          return;
        }
        if (status !== 200) {
          response.destroy();
          reject(Error("HTTP " + status));
          return;
        }
        if (
          response.headers["content-encoding"] &&
          response.headers["content-encoding"] !== "identity"
        ) {
          response.destroy();
          reject(Error("Unexpected content encoding"));
          return;
        }
        const chunks = [];
        let bytes = 0;
        response.on("data", (chunk) => {
          bytes += chunk.length;
          if (bytes > maxBytes) response.destroy(Error("Response too large"));
          else chunks.push(chunk);
        });
        response.on("error", reject);
        response.on("end", () => {
          if (!response.complete) reject(Error("Truncated response"));
          else resolve(Buffer.concat(chunks));
        });
      },
    );
    request.on("error", reject);
  });
}

export async function discover({
  load = fetchBytes,
  videoId = "",
  samples = 3,
} = {}) {
  if (!Number.isInteger(samples) || samples < 1 || samples > 6)
    throw Error("Invalid sample count");
  if (videoId && !/^[A-Za-z0-9_-]{11}$/.test(videoId))
    throw Error("Invalid discovery video ID");
  const surfaces = {
    iframe: "https://www.youtube.com/iframe_api",
    music: "https://music.youtube.com/",
    tv: "https://www.youtube.com/tv",
    ...(videoId
      ? {
          embed: "https://www.youtube.com/embed/" + videoId,
          watch: "https://www.youtube.com/watch?v=" + videoId,
          mobile: "https://m.youtube.com/watch?v=" + videoId,
        }
      : {}),
  };
  const observations = {};
  for (const [name, url] of Object.entries(surfaces)) {
    const hashes = new Set();
    const errors = [];
    let successes = 0;
    for (let i = 0; i < samples; i++) {
      try {
        const found = extractHashes((await load(url)).toString("utf8"));
        if (!found.length) errors.push("No player reference");
        else {
          successes++;
          found.forEach((h) => hashes.add(h));
        }
      } catch (error) {
        const known = /^HTTP \d{3}$/.test(error.message);
        errors.push(known ? error.message : "Fetch failed");
        if (error.message === "HTTP 429" || error.message === "HTTP 403") break;
      }
    }
    observations[name] = { successes, hashes: [...hashes].sort(), errors };
  }
  return observations;
}
