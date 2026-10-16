// Whole-region conformance of the world update 0x1DD280: for every pass with
// world dumps (tools/oracle-trace.js --world), run the JS worldUpdate on the
// real state at the call (pre) and diff ALL of MAIN's data objects
// (0x204030..0x234662) against the real state at the return (post). There is
// no ownership filter and no overlay: every differing byte is reported, except
// dead stack below the caller's ESP and interrupt-owned timer state.
//   node tools/replay-world.js <trace-dir>... [--exe <MAIN.EXE>] [--image <cd>] [--root SYNDICAT/DATA]
import "./lib/memgz.js"; // gzipped trace snapshots (*.mem.gz)
import { readFile, readdir } from "node:fs/promises";
import { mainImage } from "../src/engine/exe.js";
import { Machine, DATA_ADDRESS } from "../src/engine/sim/machine.js";
import { LEVEL_ADDRESS } from "../src/engine/sim/level.js";
import { worldUpdate, context } from "../src/engine/sim/step.js";
import { Disc } from "../src/disc.js";
import { loadAssets } from "../src/engine/assets.js";
import { isExcluded } from "./lib/exclusions.js";
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : fallback;
};
const exePath = option("--exe", "game/exe/MAIN.EXE");
const imagePath = option("--image", "game/CD/Syndicate.bin");
const root = option("--root", "SYNDICAT/DATA");
const disc = new Disc(new Uint8Array(await readFile(imagePath)));
const ctx = await (async () => { const exe = mainImage(new Uint8Array(await readFile(exePath))); return context(exe, await loadAssets(disc, root, exe)); })();
const SECTIONS = [
  [0, "header"], [6, "grid"], [32774, "refbase"], [32776, "ped", 92], [56328, "vehicle", 42],
  [59016, "object", 30], [71016, "weapon", 36], [89448, "effect", 30], [97128, "scenario", 8],
  [113512, "tail448"], [113960, "mapmeta"], [113974, "objectives"],
];
const label = (address) => {
  const o = address - LEVEL_ADDRESS;
  if (o < 0 || o >= 116010) return `global 0x${address.toString(16)}`;
  const [start, name, size] = SECTIONS.findLast(([s]) => s <= o);
  return size ? `${name}[${Math.floor((o - start) / size)}]+${(o - start) % size}` : `${name}+${o - start}`;
};
const isStack = isExcluded; // shared exclusion list (tools/lib/exclusions.js)
let bad = 0;
for (const dir of args) {
  const files = (await readdir(dir)).filter((f) => f.endsWith(".pre.mem")).sort();
  let steps = 0, mismatched = 0, stopped = 0;
  const regions = new Map();
  const first = [];
  for (const f of files) {
    const name = f.slice(0, -".pre.mem".length);
    const machine = new Machine(new Uint8Array(await readFile(`${dir}/${f}`)));
    const post = new Uint8Array(await readFile(`${dir}/${name}.post.mem`));
    steps++;
    try {
      worldUpdate(machine, ctx);
    } catch (error) {
      stopped++;
      if (first.length < 12) first.push(`${name}: ${error.message}`);
      continue;
    }
    let diff = 0;
    for (let i = 0; i < post.length; i++) {
      if (machine.bytes[i] === post[i] || isStack(DATA_ADDRESS + i)) continue;
      diff++;
      const where = label(DATA_ADDRESS + i);
      const key = where.replace(/\[\d+\]/, "[]").replace(/^global 0x.*/, "globals");
      regions.set(key, (regions.get(key) ?? 0) + 1);
      if (first.length < 12) first.push(`${name}: ${where} js ${machine.bytes[i]} oracle ${post[i]}`);
    }
    if (diff) mismatched++;
  }
  bad += mismatched + stopped;
  console.log(`${dir}: ${steps} world updates, ${steps - mismatched - stopped} exact over all ${0x234662 - DATA_ADDRESS} bytes, ${mismatched} with differences, ${stopped} stopped on unported paths`);
  if (regions.size) console.log("  differing bytes by field:", Object.fromEntries([...regions].sort((a, b) => b[1] - a[1]).slice(0, 15)));
  for (const line of first) console.log("  " + line);
}
process.exit(bad ? 1 : 0);
