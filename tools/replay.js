// One-step conformance replay against oracle traces (tools/oracle-trace.js):
// for every recorded pass k, load the real state, run the JS step once, and
// compare the ported (OWNED) level fields with recorded pass k+1. Unported
// functions get the oracle's result for the regions they are known to write
// (hybrid check); bytes outside OWNED are reported as coverage, not failures.
// Traces with .mem dumps provide all MAIN globals; .bin-only traces provide
// the level block, and any read of a global then throws.
//   node tools/replay.js <trace-dir>... [--exe game/exe/MAIN.EXE] [--image <cd>] [--root SYNDICAT/DATA]
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { mainImage } from "../src/engine/exe.js";
import { Machine, machineFromLevel, DATA_ADDRESS } from "../src/engine/sim/machine.js";
import { LEVEL_ADDRESS, LEVEL_SIZE } from "../src/engine/sim/level.js";
import { step, context, OWNED } from "../src/engine/sim/step.js";
import { PEDS, PED_SIZE } from "../src/engine/sim/objects.js";
import { Disc } from "../src/disc.js";
import { loadAssets } from "../src/engine/assets.js";
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : fallback;
};
const exePath = option("--exe", "game/exe/MAIN.EXE");
const imagePath = option("--image", "game/CD/Syndicate.bin");
const root = option("--root", "SYNDICAT/DATA");
if (!args.length) {
  console.error("Usage: node tools/replay.js <trace-dir>... [--exe <MAIN.EXE>] [--image <cd>] [--root SYNDICAT/DATA]");
  process.exit(2);
}
const disc = new Disc(new Uint8Array(await readFile(imagePath)));
const portPeds = !args.includes("--overlay-peds");
if (!portPeds) args.splice(args.indexOf("--overlay-peds"), 1);
const ctx = await (async () => { const exe = mainImage(new Uint8Array(await readFile(exePath))); return context(exe, await loadAssets(disc, root, exe)); })();
// Regions (level offsets) each unported function is known to write.
// 0x1E8140 moves pedestrians ([PROVEN] ledger).
const overlays = portPeds ? {} : { "0x1E8140": [[PEDS, PEDS + 256 * PED_SIZE]] };
const owned = new Set(OWNED.flatMap((f) => Array.from({ length: f.length }, (_, i) => f.offset + i)));
const fieldAt = (offset) => OWNED.find((f) => offset >= f.offset && offset < f.offset + f.length)?.name;
const overlaid = new Set(Object.values(overlays).flat().flatMap(([a, b]) => Array.from({ length: b - a }, (_, i) => a + i)));
const load = async (dir, name) => {
  const mem = `${dir}/${name}.mem`;
  if (existsSync(mem)) return new Machine(new Uint8Array(await readFile(mem)));
  return machineFromLevel(new Uint8Array(await readFile(`${dir}/${name}.bin`)));
};
let total = 0;
for (const dir of args) {
  const passes = (await readdir(dir)).filter((f) => /^pass\d+\.bin$/.test(f)).map((f) => f.slice(0, -4)).sort();
  if (passes.length < 2) continue;
  let failures = 0;
  let unowned = 0;
  let errors = 0;
  for (let k = 0; k + 1 < passes.length; k++) {
    const machine = await load(dir, passes[k]);
    const next = await load(dir, passes[k + 1]);
    const expected = next.level.bytes;
    try {
      step(machine, ctx, {
        portPeds,
        unported(name, state) {
          for (const [from, to] of overlays[name] ?? []) state.level.bytes.set(expected.subarray(from, to), from);
        },
      });
    } catch (error) {
      errors++;
      if (errors <= 3) console.log(`pass ${k}->${k + 1}: ${error.message}`);
      continue;
    }
    const got = machine.level.bytes;
    for (let i = 0; i < LEVEL_SIZE; i++) {
      if (got[i] === expected[i]) continue;
      if (owned.has(i)) {
        failures++;
        if (failures <= 10) console.log(`pass ${k}->${k + 1}: ${fieldAt(i)} @${i}: js ${got[i]} oracle ${expected[i]}`);
      } else if (!overlaid.has(i)) unowned++;
    }
  }
  total += failures + errors;
  console.log(
    `${dir}: ${passes.length - 1} steps, ${OWNED.length} owned fields: ${failures} owned-byte mismatches, ${errors} steps stopped on unmodelled input; ${unowned} unowned bytes still differ; overlays: ${Object.keys(overlays).join(", ")}`,
  );
}
process.exit(total ? 1 : 0);
