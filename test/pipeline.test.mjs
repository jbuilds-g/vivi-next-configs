import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import {
  parseStrict,
  validatePlayers,
  appendPlayers,
  validateClients,
} from "../src/schema.mjs";
import {
  extractHashes,
  fingerprint,
  playerUrl,
  discover,
} from "../src/discovery.mjs";
import { analyze } from "../src/analyze.mjs";
import { probeMedia } from "../src/probe.mjs";

const entry = {
  sig: "X(4,149,INPUT)",
  nClass: "Yx",
  sts: 20802,
  aliases: ["d62bd338"],
};
const config = { schemaVersion: 1, players: { "1234abcd": entry } };
test("production seed is valid without requiring legacy aliases", () => {
  assert.ok(
    Object.keys(
      validatePlayers(parseStrict(readFileSync("player_configs.json", "utf8")))
        .players,
    ).length,
  );
  assert.doesNotThrow(() =>
    validatePlayers({
      schemaVersion: 1,
      players: {
        "1234abcd": { sig: entry.sig, nClass: entry.nClass, sts: entry.sts },
      },
    }),
  );
});
test("reject malformed, duplicates, collisions and injected expressions", () => {
  for (const source of [
    '{"a":1,"a":2}',
    '{"a":1,"\\u0061":2}',
    '{"a":1,}',
    '{"a":1',
    '{"a":/* x */1}',
  ])
    assert.throws(() => parseStrict(source));
  assert.throws(() =>
    validatePlayers({ schemaVersion: 2, players: config.players }),
  );
  assert.throws(() => validatePlayers({ schemaVersion: 1, players: {} }));
  assert.throws(() =>
    appendPlayers(config, { d62bd338: { ...entry, aliases: [] } }),
  );
  assert.throws(() =>
    appendPlayers(config, { "1234abcd": { ...entry, sts: 5 } }),
  );
  assert.throws(() =>
    appendPlayers(config, {
      aaaaaaaa: { ...entry, sig: "X(1,2,INPUT);evil()" },
    }),
  );
  assert.throws(() =>
    appendPlayers(config, { aaaaaaaa: { ...entry, aliases: null } }),
  );
  assert.equal(
    Object.keys(
      appendPlayers(config, { aaaaaaaa: { ...entry, aliases: [] } }).players,
    ).length,
    2,
  );
  assert.equal(Object.keys(config.players).length, 1);
  assert.throws(() =>
    validateClients({ schemaVersion: 1, disabledClients: ["WEB", "WEB"] }),
  );
  assert.throws(() =>
    validateClients({
      schemaVersion: 1,
      disabledClients: [],
      endpoint: "https://bad.example",
    }),
  );
});
test("discovery handles escaped URLs, exact hashes, and blind surfaces", async () => {
  assert.deepEqual(
    extractHashes(
      "/s/player/abcdef12/base.js \\/s\\/player\\/abcdef12\\/x /s/player/1234abcd/x /s/player/nope/",
    ),
    ["abcdef12", "1234abcd"],
  );
  assert.throws(() => playerUrl("../bad"));
  const report = await discover({
    samples: 2,
    load: async (url) => {
      if (url.includes("iframe")) return Buffer.from("/s/player/abcdef12/x");
      throw Error("HTTP 429");
    },
  });
  assert.equal(report.iframe.successes, 2);
  assert.deepEqual(report.music.errors, ["HTTP 429"]);
});
test("fingerprint matches Kotlin character slicing", () => {
  const source = "é".repeat(10000) + "tail";
  assert.equal(
    fingerprint(Buffer.from(source)).alias,
    createHash("md5").update(source.slice(0, 10000)).digest("hex").slice(0, 8),
  );
});
test("AST identifies literal and computed table anchors, not unrelated functions", () => {
  const js = `var _yt_player={};(function(g){
      var Q="set;alr;yes".split(";");
      var cfg={signatureTimestamp:20802};
      function unrelated(x){return R(1,2,decodeURIComponent(x))}
      function assembler(input) {
        var k=1^1;
        var obj=new g.Yx(input,!0);
        obj[Q[k]](Q[k^1],Q[k^2]);
        return X(4,149,decodeURIComponent(input));
      }
    })(_yt_player);`;
  const result = analyze(js, "1234abcd", "d62bd338");
  assert.equal(result.status, "unverified");
  assert.deepEqual(result.candidates, [entry]);
  assert.equal(
    analyze("var cfg={signatureTimestamp:20802};", "1234abcd", "d62bd338")
      .status,
    "unsupported-structure",
  );
  assert.equal(
    analyze(
      "var cfg={signatureTimestamp:20802},other={signatureTimestamp:20803};",
      "1234abcd",
      "d62bd338",
    ).status,
    "unsupported-timestamp",
  );
});
test("ambiguous candidates stay unverified", () => {
  const js =
    'var cfg={signatureTimestamp:20802};function f(x){var u=new g.Yx(x,true);u.set("alr","yes");X(4,149,F(x));Y(5,149,F(x));}';
  const result = analyze(js, "1234abcd", "d62bd338");
  assert.equal(result.status, "unverified");
  assert.equal(result.candidates.length, 2);
});
test("206 probe verifies exact range, media type and body", async () => {
  const url = "https://r1.googlevideo.com/videoplayback";
  const headers = {
    "content-type": "audio/mp4",
    "content-range": "bytes 0-0/123",
  };
  assert.equal(
    await probeMedia(
      url,
      async () => new Response(new Uint8Array([42]), { status: 206, headers }),
    ),
    true,
  );
  assert.equal(
    await probeMedia(
      url,
      async () =>
        new Response(new Uint8Array([42, 1]), { status: 206, headers }),
    ),
    false,
  );
  assert.equal(
    await probeMedia(
      url,
      async () => new Response(new Uint8Array([42]), { status: 200, headers }),
    ),
    false,
  );
  await assert.rejects(() =>
    probeMedia("https://googlevideo.com.evil.example/videoplayback"),
  );
});
