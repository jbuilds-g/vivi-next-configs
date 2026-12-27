import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { validateEntry, parseStrict } from "./schema.mjs";

export async function evaluateCandidate({ hash, entry, sourcePath, sig, n }) {
  validateEntry(hash, entry, { newEntry: true });
  if (
    !Array.isArray(sig) ||
    !Array.isArray(n) ||
    sig.length + n.length > 16 ||
    [...sig, ...n].some((x) => typeof x !== "string" || x.length > 2048)
  )
    throw Error("Invalid challenge input");
  const image = "node:24-bookworm-slim";
  const code = resolve("sandbox/evaluate.mjs");
  const input = resolve(sourcePath);
  const args = [
    "run",
    "--rm",
    "-i",
    "--network=none",
    "--read-only",
    "--cap-drop=ALL",
    "--security-opt=no-new-privileges",
    "--memory=512m",
    "--cpus=1",
    "--pids-limit=64",
    "--user=65532:65532",
    "--mount",
    "type=bind,src=" + code + ",dst=/evaluate.mjs,readonly",
    "--mount",
    "type=bind,src=" + input + ",dst=/input/player.js,readonly",
    image,
    "node",
    "/evaluate.mjs",
  ];
  return await new Promise((resolve, reject) => {
    const child = spawn("docker", args, {
      stdio: ["pipe", "pipe", "ignore"],
      timeout: 30000,
    });
    let stdout = "",
      overflow = false;
    child.on("error", reject);
    child.stdin.on("error", reject);
    child.stdout.on("data", (chunk) => {
      if (stdout.length + chunk.length > 65536) {
        overflow = true;
        child.kill("SIGKILL");
      } else stdout += chunk;
    });
    child.on("close", (status) => {
      try {
        if (status !== 0 || overflow)
          throw Error("Evaluator failed or exceeded resource limits");
        const result = parseStrict(stdout, 65536);
        if (
          !Array.isArray(result.sig) ||
          !Array.isArray(result.n) ||
          result.sig.length !== sig.length ||
          result.n.length !== n.length ||
          [...result.sig, ...result.n].some(
            (x) => typeof x !== "string" || !x || x.length > 2048,
          )
        )
          throw Error("Invalid evaluator result");
        resolve(result);
      } catch (error) {
        reject(error);
      }
    });
    child.stdin.end(JSON.stringify({ entry, sig, n }));
  });
}
