// Only execute this program inside the network-disabled evaluator container.
// vm limits execution time but is not an isolation boundary.
import { readFileSync } from "node:fs";
import vm from "node:vm";

const input = JSON.parse(readFileSync(0, "utf8"));
const source = readFileSync("/input/player.js", "utf8");
if (
  !/^[A-Za-z_$][A-Za-z0-9_$]{0,7}\(\d{1,10},\d{1,10},INPUT\)$/.test(
    input.entry.sig,
  ) ||
  !/^[A-Za-z_$][A-Za-z0-9_$]{0,7}$/.test(input.entry.nClass) ||
  !Array.isArray(input.sig) ||
  !Array.isArray(input.n) ||
  [...input.sig, ...input.n].some(
    (v) => typeof v !== "string" || v.length > 2048,
  ) ||
  input.sig.length + input.n.length > 16
)
  throw Error("Invalid evaluator input");
const marker = "})(_yt_player);";
if (source.split(marker).length !== 2) throw Error("Unsupported wrapper");
const { sig, nClass } = input.entry;
const exports =
  ";window.__sig=function(input){return " +
  sig.replace("INPUT", "input") +
  ";};window.__n=function(n){var u=new g." +
  nClass +
  "('https://x.googlevideo.com/videoplayback?n='+n,true);return u.get('n');};";
const context = vm.createContext(Object.create(null), {
  codeGeneration: { strings: false, wasm: false },
  microtaskMode: "afterEvaluate",
});
vm.runInContext(
  `var window=globalThis,self=globalThis;
var location={origin:"https://www.youtube.com",href:"https://www.youtube.com/"};
var navigator={},document={},XMLHttpRequest={prototype:{}};`,
  context,
  { timeout: 1000 },
);
vm.runInContext(source.replace(marker, exports + marker), context, {
  timeout: 4000,
});
const expression =
  "JSON.stringify({sig:" +
  JSON.stringify(input.sig) +
  ".map(x=>__sig(x)),n:" +
  JSON.stringify(input.n) +
  ".map(x=>__n(x))})";
const output = vm.runInContext(expression, context, { timeout: 2000 });
if (typeof output !== "string" || output.length > 40000)
  throw Error("Invalid evaluator output");
process.stdout.write(output);
