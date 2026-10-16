// Whole-region conformance for one mission-loop call: for every pass that has
// dumps at <from> and <to> (tools/oracle-trace.js --points), run a JS function
// on the <from> state and diff MAIN's whole data region against <to>. Dead
// stack and interrupt-owned timer state are excluded (ledger "World update
// conformance"); nothing else is filtered.
//   node tools/replay-segment.js <trace-dir> <from-hex> <to-hex> <module.js> <export> [--image <cd>] [--root SYNDICAT/DATA]
// The export is called as fn(machine, ctx), ctx from src/engine/sim/step.js context().
import "./lib/memgz.js"; // gzipped trace snapshots (*.mem.gz)
import { readFile, readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mainImage } from "../src/engine/exe.js";
import { Machine, DATA_ADDRESS } from "../src/engine/sim/machine.js";
import { LEVEL_ADDRESS } from "../src/engine/sim/level.js";
import { context } from "../src/engine/sim/step.js";
import { Disc } from "../src/disc.js";
import { loadAssets } from "../src/engine/assets.js";
import { isExcluded } from "./lib/exclusions.js";
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : fallback;
};
const imagePath = option("--image", "game/CD/Syndicate.bin");
const root = option("--root", "SYNDICAT/DATA");
const [dir, fromHex, toHex, modulePath, exportName] = args;
if (!exportName) {
  console.error("Usage: node tools/replay-segment.js <trace-dir> <from-hex> <to-hex> <module.js> <export>");
  process.exit(2);
}
const fn = (await import(pathToFileURL(resolve(modulePath)).href))[exportName];
if (typeof fn !== "function") throw new Error(`${modulePath} has no function export ${exportName}`);
const disc = new Disc(new Uint8Array(await readFile(imagePath)));
const ctx = await (async () => { const exe = mainImage(new Uint8Array(await readFile("game/exe/MAIN.EXE"))); return context(exe, await loadAssets(disc, root, exe)); })();
const ignore = isExcluded;
const from = Number(fromHex).toString(16);
const to = Number(toHex).toString(16);
const files = (await readdir(dir)).filter((f) => f.endsWith(`.${from}.mem`)).sort();
let exact = 0, differing = 0, stopped = 0, compared = 0;
const lines = [];
for (const f of files) {
  const tag = f.slice(0, -`.${from}.mem`.length);
  let post;
  try {
    post = new Uint8Array(await readFile(`${dir}/${tag}.${to}.mem`));
  } catch {
    continue;
  }
  compared++;
  const machine = new Machine(new Uint8Array(await readFile(`${dir}/${f}`)));
  try {
    fn(machine, ctx);
  } catch (error) {
    stopped++;
    if (lines.length < 15) lines.push(`${tag}: ${error.message}`);
    continue;
  }
  let n = 0;
  for (let i = 0; i < post.length; i++) {
    const a = DATA_ADDRESS + i;
    if (machine.bytes[i] === post[i] || ignore(a)) continue;
    n++;
    if (lines.length < 15)
      lines.push(`${tag}: ${a >= LEVEL_ADDRESS ? `level+${a - LEVEL_ADDRESS}` : "global"} 0x${a.toString(16)} js ${machine.bytes[i]} oracle ${post[i]}`);
  }
  if (n) differing++;
  else exact++;
}
console.log(`${dir} ${from}->${to} ${exportName}: ${compared} segments, ${exact} exact, ${differing} differing, ${stopped} stopped`);
for (const line of lines) console.log("  " + line);
process.exit(differing || stopped || !compared ? 1 : 0);
