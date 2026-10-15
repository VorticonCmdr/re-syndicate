// Whole-region check of missionStart: at-1d9362-0.mem (right after the
// mission-start level load returns, MAIN 0x1D9362) -> at-1c428e-1.mem (first
// mission pass sync point, MAIN 0x1C428E, EBX = 0).
//   node drafts/missionstart/check.mjs [trace-dir] [--image game/CD/Syndicate.bin]
import { readFile } from "node:fs/promises";
import { mainImage } from "../src/engine/exe.js";
import { Machine, DATA_ADDRESS } from "../src/engine/sim/machine.js";
import { LEVEL_ADDRESS } from "../src/engine/sim/level.js";
import { context } from "../src/engine/sim/step.js";
import { Disc } from "../src/disc.js";
import { loadAssets } from "../src/engine/assets.js";
import { isExcluded } from "./lib/exclusions.js";
import { missionStart } from "../src/engine/sim/missionstart.js";
import { START1_INPUTS } from "./fixtures/start1-inputs.js";
const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : f; };
const image = opt("--image", "game/CD/Syndicate.bin");
const dir = args.find((a) => !a.startsWith("--")) ?? "game/traces/start1";
const disc = new Disc(new Uint8Array(await readFile(image)));
const assets = await loadAssets(disc);
const ctx = context(mainImage(new Uint8Array(await readFile("game/exe/MAIN.EXE"))), assets);
// Raw (packed) bytes of every file in the data root, keyed by the DOS name
// the game opens ("data/hfnt01.dat"), for the loaders 0x1CEDA0 / 0x1CF1D0.
ctx.files = new Map();
for (const path of disc.files.keys()) {
  const m = path.match(/^SYNDICAT\/(DATA\/[^/]+)$/);
  if (m) ctx.files.set(m[1].toLowerCase(), await disc.raw(path));
}
const machine = new Machine(new Uint8Array(await readFile(`${dir}/at-1d9362-0.mem`)));
const post = new Uint8Array(await readFile(`${dir}/at-1c428e-1.mem`));
// --dos-selector 0x1e0: the DPMI DOS-memory selector of this boot (environment input).
const selector = opt("--dos-selector", null);
ctx.missionStart = selector ? { ...START1_INPUTS, dosAlloc: [{ ...START1_INPUTS.dosAlloc[0], selector: Number(selector) }] } : START1_INPUTS;
// --poison: fill bytes the path writes before reading them with 0xA5, so a
// write whose value was already in dump 1 is still tested.
if (args.includes("--poison")) {
  const poison = [[0x214b0c, 4], [0x214b10, 4], [0x214b1c, 4], [0x2123cc, 256], [0x211fb0, 400], [0x207ee4, 4],
    [0x233ca4, 8], [0x209388, 4], [0x209354, 4], [0x211cec, 0x80], [0x211f78, 0x38], [0x214af8, 4],
    [0x2093b0, 16]]; // not 0x20FE60..: RNC table entries past a block's count are stale state, read later
  for (let i = 0; i < 0x40; i++) poison.push([0x21039b + 0x14 * i, 1]);
  for (let i = 0x215c1c; i < 0x215e1c; i += 2) poison.push([i, 1]);
  for (const [a, n] of poison) for (let i = 0; i < n; i++) machine.setU8(a + i, 0xa5);
}
missionStart(machine, ctx);
let n = 0;
const lines = [];
for (let i = 0; i < post.length; i++) {
  const a = DATA_ADDRESS + i;
  if (machine.bytes[i] === post[i] || isExcluded(a)) continue;
  n++;
  if (lines.length < 60) lines.push(`${a >= LEVEL_ADDRESS ? `level+${a - LEVEL_ADDRESS}` : "global"} 0x${a.toString(16)} js ${machine.bytes[i]} oracle ${post[i]}`);
}
console.log(`${dir} 1d9362->1c428e missionStart: ${n} differing bytes (whole region, ${post.length} bytes, exclusions applied)`);
for (const l of lines) console.log("  " + l);
process.exit(n ? 1 : 0);
