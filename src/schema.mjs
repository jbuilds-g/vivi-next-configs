import { visit } from "jsonc-parser";

export const HASH = /^[a-f0-9]{8}$/;
export const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]{0,7}$/;
export const SIG =
  /^([A-Za-z_$][A-Za-z0-9_$]{0,7})\((\d{1,10}),(\d{1,10}),INPUT\)$/;
export const MAX_CONFIG_BYTES = 2 * 1024 * 1024;
const object = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const int = (x) => Number.isInteger(x) && x >= 0 && x <= 2147483647;
const exact = (o, fields) => Object.keys(o).every((k) => fields.includes(k));

export function parseStrict(text, limit = MAX_CONFIG_BYTES) {
  if (
    typeof text !== "string" ||
    new TextEncoder().encode(text).length > limit
  ) {
    throw Error("Invalid or oversized JSON");
  }
  const stack = [];
  let count = 0;
  visit(
    text,
    {
      onObjectBegin() {
        if (++count > 100000 || stack.length >= 32)
          throw Error("JSON complexity limit");
        stack.push(new Set());
      },
      onArrayBegin() {
        if (++count > 100000 || stack.length >= 32)
          throw Error("JSON complexity limit");
        stack.push(null);
      },
      onObjectProperty(name) {
        const seen = stack.at(-1);
        if (seen.has(name)) throw Error("Duplicate JSON property");
        seen.add(name);
      },
      onObjectEnd() {
        stack.pop();
      },
      onArrayEnd() {
        stack.pop();
      },
      onError() {
        throw Error("Malformed JSON");
      },
    },
    { disallowComments: true, allowTrailingComma: false },
  );
  return JSON.parse(text);
}

export function validateEntry(hash, entry, { newEntry = false } = {}) {
  const sig = typeof entry?.sig === "string" && SIG.exec(entry.sig);
  if (
    !HASH.test(hash) ||
    !object(entry) ||
    !exact(entry, ["sig", "nClass", "sts", "aliases"]) ||
    !sig ||
    !int(Number(sig[2])) ||
    !int(Number(sig[3])) ||
    typeof entry.nClass !== "string" ||
    !IDENTIFIER.test(entry.nClass) ||
    !int(entry.sts) ||
    entry.sts === 0 ||
    (newEntry && !Array.isArray(entry.aliases))
  )
    throw Error("Invalid player entry: " + hash);
  const aliases = Object.hasOwn(entry, "aliases") ? entry.aliases : [];
  if (
    !Array.isArray(aliases) ||
    aliases.length > 64 ||
    aliases.some((a) => typeof a !== "string" || !HASH.test(a))
  )
    throw Error("Invalid aliases: " + hash);
  return [hash, ...aliases];
}

export function validatePlayers(root) {
  if (
    !object(root) ||
    !exact(root, ["schemaVersion", "players"]) ||
    root.schemaVersion !== 1 ||
    !object(root.players)
  )
    throw Error("Invalid player config");
  const entries = Object.entries(root.players);
  if (!entries.length || entries.length > 20000)
    throw Error("Invalid player count");
  const seen = new Set();
  for (const [hash, entry] of entries) {
    for (const key of validateEntry(hash, entry)) {
      if (seen.has(key)) throw Error("Duplicate hash/alias: " + key);
      seen.add(key);
    }
  }
  return root;
}

export function appendPlayers(root, entries) {
  validatePlayers(root);
  if (!object(entries)) throw Error("Invalid additions");
  const next = structuredClone(root);
  for (const [hash, entry] of Object.entries(entries)) {
    validateEntry(hash, entry, { newEntry: true });
    if (Object.hasOwn(next.players, hash)) {
      const old = next.players[hash];
      if (
        old.sig === entry.sig &&
        old.nClass === entry.nClass &&
        old.sts === entry.sts &&
        JSON.stringify(old.aliases ?? []) === JSON.stringify(entry.aliases)
      )
        continue;
      throw Error("Refusing to replace existing player: " + hash);
    }
    next.players[hash] = entry;
  }
  return validatePlayers(next);
}

export function validateClients(root) {
  if (
    !object(root) ||
    !exact(root, ["schemaVersion", "disabledClients"]) ||
    root.schemaVersion !== 1 ||
    !Array.isArray(root.disabledClients) ||
    root.disabledClients.length > 64 ||
    root.disabledClients.some(
      (x) => typeof x !== "string" || !/^[A-Z][A-Z0-9_]{0,39}$/.test(x),
    ) ||
    new Set(root.disabledClients).size !== root.disabledClients.length
  )
    throw Error("Invalid client config");
  return root;
}

const MMDD = /^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/;
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
const SEASONAL_PRESETS = new Set(["FIREWORKS", "CONFETTI", "SNOW", "SPARKLES"]);

export function validateSeasonal(root) {
  if (
    !object(root) ||
    !exact(root, ["schemaVersion", "events"]) ||
    root.schemaVersion !== 1 ||
    !Array.isArray(root.events) ||
    root.events.length > 32
  )
    throw Error("Invalid seasonal config");
  const seen = new Set();
  for (const event of root.events) {
    if (
      !object(event) ||
      !exact(event, [
        "id",
        "preset",
        "start",
        "end",
        "colors",
        "intensity",
        "enabled",
      ]) ||
      typeof event.id !== "string" ||
      !/^[a-z0-9_-]{1,40}$/.test(event.id) ||
      seen.has(event.id) ||
      typeof event.preset !== "string" ||
      !SEASONAL_PRESETS.has(event.preset) ||
      typeof event.start !== "string" ||
      !MMDD.test(event.start) ||
      typeof event.end !== "string" ||
      !MMDD.test(event.end) ||
      (event.colors !== undefined &&
        (!Array.isArray(event.colors) ||
          event.colors.length > 8 ||
          event.colors.some(
            (c) => typeof c !== "string" || !HEX_COLOR.test(c),
          ))) ||
      (event.intensity !== undefined &&
        (typeof event.intensity !== "number" ||
          !Number.isFinite(event.intensity) ||
          event.intensity < 0 ||
          event.intensity > 1)) ||
      (event.enabled !== undefined && typeof event.enabled !== "boolean")
    )
      throw Error("Invalid seasonal event");
    seen.add(event.id);
  }
  return root;
}

export function validateDocument(path, root) {
  if (path === "/player_configs.json") return validatePlayers(root);
  if (path === "/client_config.json") return validateClients(root);
  if (path === "/seasonal_config.json") return validateSeasonal(root);
  throw Error("Unknown document");
}
