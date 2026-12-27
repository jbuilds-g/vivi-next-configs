import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { discover, fetchBytes, fingerprint, playerUrl } from "./discovery.mjs";
import { analyze } from "./analyze.mjs";
import { parseStrict, validatePlayers } from "./schema.mjs";
import { evaluateCandidate } from "./evaluator.mjs";

const current = validatePlayers(
  parseStrict(readFileSync("player_configs.json", "utf8")),
);
const output = {
  mode: "shadow",
  generatedAt: new Date().toISOString(),
  observations: {},
  players: [],
};
mkdirSync("output", { recursive: true });
const temp = mkdtempSync(join(tmpdir(), "vivi-player-"));
const probes = ["abcdefghijklmnopqrstuvwxyz012345", "Qp7SxA3m9lZJH"];
try {
  output.observations = await discover({
    videoId: process.env.DISCOVERY_VIDEO_ID ?? "",
  });
  const hashes = [
    ...new Set(Object.values(output.observations).flatMap((s) => s.hashes)),
  ];
  const ordered = hashes.sort(
    (a, b) =>
      Number(Object.hasOwn(current.players, a)) -
      Number(Object.hasOwn(current.players, b)),
  );
  output.deferred = ordered.slice(8);
  for (const hash of ordered.slice(0, 8)) {
    const present = Object.hasOwn(current.players, hash);
    const report = {
      hash,
      known: present,
      status: "unverified",
      candidates: [],
    };
    output.players.push(report);
    try {
      const bytes = await fetchBytes(playerUrl(hash));
      const identity = fingerprint(bytes);
      report.sha256 = identity.sha256;
      report.alias = identity.alias;
      report.url = playerUrl(hash);
      const result = analyze(identity.source, hash, identity.alias);
      Object.assign(report, result);
      if (present) {
        const expected = current.players[hash];
        report.matchesExisting = result.candidates.some(
          (c) =>
            c.sig === expected.sig &&
            c.nClass === expected.nClass &&
            c.sts === expected.sts,
        );
      }
      if (
        process.env.EVALUATE_CANDIDATES === "true" &&
        result.candidates.length > 0
      ) {
        const file = join(temp, hash + ".js");
        writeFileSync(file, bytes, { mode: 0o644 });
        // Directory is not mounted, only this read-only file.
        report.smoke = [];
        for (const entry of result.candidates.slice(0, 4)) {
          try {
            const transformed = await evaluateCandidate({
              hash,
              entry,
              sourcePath: file,
              sig: probes,
              n: probes,
            });
            report.smoke.push({
              sig: entry.sig,
              nClass: entry.nClass,
              changedN: transformed.n.every((n, i) => n !== probes[i]),
            });
          } catch {
            report.smoke.push({
              sig: entry.sig,
              nClass: entry.nClass,
              error: "Evaluator failed",
            });
          }
        }
      }
    } catch {
      report.status = "fetch-or-parse-failed";
    }
    console.log(hash, report.status, report.candidates.length, "candidate(s)");
  }
  if (!output.observations.iframe?.successes) {
    console.error(
      "Primary discovery surface unavailable; coverage is inconclusive.",
    );
    process.exitCode = 1;
  }
  if (output.players.some((p) => !p.known))
    console.warn("Unknown player observed; review shadow report.");
} finally {
  rmSync(temp, { recursive: true, force: true });
  writeFileSync("output/monitor.json", JSON.stringify(output, null, 2) + "\n");
}
