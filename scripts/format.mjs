// Run from any directory: node path/to/scripts/format.mjs
import path from "node:path";
import { spawnSync } from "node:child_process";

const prettierArgs = [
  "--yes",
  "prettier@3.6.2",
  "--write",
  ".",
  "--ignore-unknown",
  "--ignore-path",
  ".prettierignore",
];

const isWindows = process.platform === "win32";
const result = spawnSync(
  isWindows ? "cmd.exe" : "npx",
  isWindows ? ["/d", "/s", "/c", "npx.cmd", ...prettierArgs] : prettierArgs,
  {
    cwd: path.resolve(import.meta.dirname, ".."),
    stdio: "inherit",
  },
);

if (result.error) console.error(result.error.message);
process.exitCode = result.status ?? 1;
