// Static coverage of the jump tables the simulation dispatches on: every entry's target (base build,
// and American Revolt through src/engine/exe.js's label translation) must appear as a literal in
// src/engine/sim/ (a case label or comparison). A target that appears nowhere has no handler: the
// sim's default throws Unported if that entry is ever taken.
//   node tools/jump-coverage.js            (needs game/exe/MAIN.EXE and game/exe/builds/DATADISK_MAIN.EXE)
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { mainImage } from "../src/engine/exe.js";
import { BUILDS } from "../src/engine/builds.js";
const src = [];
const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".js")) src.push(readFileSync(p, "utf8")); } };
walk("src/engine/sim");
const lits = new Set();
for (const s of src.map((t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, ""))) for (const x of s.matchAll(/0x([0-9a-f]+)/gi)) lits.add(parseInt(x[1], 16) >>> 0);
const exes = { base: mainImage(new Uint8Array(readFileSync("game/exe/MAIN.EXE")), BUILDS.base), dd: mainImage(new Uint8Array(readFileSync("game/exe/builds/DATADISK_MAIN.EXE")), BUILDS.dd) };
// Entry counts where the base build's bound check is smaller than American Revolt's (builds.js counts are DD's):
// [STATIC] MAIN 0x1D9A89 CMP AH,0x3A (DD 0x1DBD88 CMP 0x3B); MAIN 0x1E6026 CMP AL,0xA (DD 0x1E8E96 CMP AL,0xB).
const BASE_COUNT = { 0x1d9950: 59, 0x1e5fbc: 11 };
// The blitter table is dispatched generically (src/engine/render/blit.js) and all 32 routines are checked
// against the x86 test oracle by `npm run test:blitters`.
const SKIP = new Set([0x201986]);
// Tables the port dispatches by index: their entries must be exactly these targets, in this order.
const INDEXED = { 0x1e39b0: [0x1e3a00, 0x1e3a0c, 0x1e3a19, 0x1e3a29] }; // peds.js regulate1E39C0 (period pairs per level)
// DD-only targets read as 0xDD000000 | target (exe.js); the sim writes them as (0xdd000000 | 0x...) >>> 0.
const handled = (v) => lits.has(v) || ((v & 0xff000000) >>> 0 === 0xdd000000 && lits.has(v & 0xffffff));
let missing = 0, total = 0;
for (const t of BUILDS.dd.code.filter((c) => c.kind === "jump" && !SKIP.has(c.base))) {
  for (const [id, exe] of Object.entries(exes)) {
    const miss = [];
    for (let i = 0; i < (id === "base" ? BASE_COUNT[t.base] ?? t.count : t.count); i++) {
      const v = (exe.u16(t.base + 4 * i) | (exe.u16(t.base + 4 * i + 2) << 16)) >>> 0;
      total++;
      if (INDEXED[t.base] ? INDEXED[t.base][i] !== v : !handled(v)) miss.push(`[${i}] 0x${v.toString(16)}`);
    }
    if (miss.length) { missing += miss.length; console.log(`${id} table 0x${t.base.toString(16)} (${t.count}): ${miss.length} unhandled: ${miss.join(" ")}`); }
  }
}
console.log(`${total} table entries over both builds, ${missing} with a target that appears nowhere in src/engine/sim`);
process.exitCode = missing ? 1 : 0;
