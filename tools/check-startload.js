// Whole-region checks of run1D92EB (MAIN 0x1D92EB -> 0x1D9362) on game/traces/boot2:
//   1. 1d92eb.mem -> run1D92EB -> compare with 1d9362.mem (exclusions applied)
//   2. same with the level block and the written globals poisoned first
//   3. chained: 1d92eb.mem -> run1D92EB -> missionStart -> compare with 1c428e.mem
//      (missionStart with the start1 fixture and DOS selector 0x1E0, as
//      `tools/replay-start.js game/traces/start3 --dos-selector 0x1e0`)
//   node tools/check-startload.js [trace-dir] [--image game/CD/Syndicate.bin]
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
import { run1D92EB } from "../src/engine/frontend/startload.js";
import { BOOT2_STARTLOAD } from "./fixtures/boot2-startload-inputs.js";

const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : f; };
const image = opt("--image", "game/CD/Syndicate.bin");
const dir = args.find((a) => !a.startsWith("--")) ?? "game/traces/boot2";
const disc = new Disc(new Uint8Array(await readFile(image)));
const assets = await loadAssets(disc);
const ctx = context(mainImage(new Uint8Array(await readFile("game/exe/MAIN.EXE"))), assets);
ctx.files = new Map();
for (const path of disc.files.keys()) {
  const m = path.match(/^SYNDICAT\/(DATA\/[^/]+)$/);
  if (m) ctx.files.set(m[1].toLowerCase(), await disc.raw(path));
}
const regs = JSON.parse(await readFile(`${dir}/1d92eb.regs.json`, "utf8"));
ctx.regs = { esi: regs.esi, ebx: regs.ebx }; // ESI, BX loaded by 0x1D92E2/0x1D92E6 from the stack args
ctx.startLoad = BOOT2_STARTLOAD;
ctx.missionStart = { ...START1_INPUTS, dosAlloc: [{ ...START1_INPUTS.dosAlloc[0], selector: 0x1e0 }] };
const pre = new Uint8Array(await readFile(`${dir}/1d92eb.mem`));
const mid = new Uint8Array(await readFile(`${dir}/1d9362.mem`));
const post = new Uint8Array(await readFile(`${dir}/1c428e.mem`));

function diff(machine, want, label) {
  let n = 0;
  const lines = [];
  for (let i = 0; i < want.length; i++) {
    const a = DATA_ADDRESS + i;
    if (machine.bytes[i] === want[i] || isExcluded(a)) continue;
    n++;
    if (lines.length < 40) lines.push(`${a >= LEVEL_ADDRESS ? `level+${a - LEVEL_ADDRESS}` : "global"} 0x${a.toString(16)} js ${machine.bytes[i]} oracle ${want[i]}`);
  }
  console.log(`${dir} ${label}: ${n} differing bytes (whole region, ${want.length} bytes, exclusions applied)`);
  for (const l of lines) console.log("  " + l);
  return n;
}
let fail = 0;
{
  const m = new Machine(pre);
  run1D92EB(m, ctx);
  fail += diff(m, mid, "1d92eb->1d9362 run1D92EB");
}
{
  const m = new Machine(pre);
  // Poison everything the segment writes before it reads it, so values that
  // were already in dump 1 are still tested. Not the RNC tables (stale
  // entries past a block's count are state that is read later).
  for (let a = LEVEL_ADDRESS; a < DATA_ADDRESS + pre.length; a++) m.setU8(a, 0xa5);
  for (const a of [0x214b5e, 0x214b5f, 0x2042a5, 0x2042a6]) m.setU8(a, 0xa5);
  for (let a = 0x20939c; a < 0x2093a8; a++) m.setU8(a, 0xa5);
  for (const a of [0x20ffe0, 0x20ffe1, 0x20ffe2, 0x20ffe3, 0x20ffe4, 0x20ffe5, 0x20ffe6, 0x20ffe7, 0x20ffea, 0x20ffeb, 0x20ffec, 0x20ffed, 0x20ffee, 0x20ffef, 0x20fff0, 0x20fff1]) m.setU8(a, 0xa5);
  run1D92EB(m, ctx);
  fail += diff(m, mid, "1d92eb->1d9362 run1D92EB --poison");
}
{
  const m = new Machine(pre);
  run1D92EB(m, ctx);
  missionStart(m, ctx);
  fail += diff(m, post, "1d92eb->1c428e run1D92EB+missionStart");
}
process.exit(fail ? 1 : 0);
