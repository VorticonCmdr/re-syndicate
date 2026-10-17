// Pixel check of the American Revolt multiplayer map screen renderer (src/engine/render/menus.js
// multiFrame) against an oracle-menu recording with --frames --dump-frames on the MULTI PLAYER
// screen (e.g. tools: mpframes in the ledger). A multiFrame stop is the loop head 0x1E02D2 (CALL
// 0x1EED10, before the restore), so the back buffer dumped at stop k is iteration k-1's complete
// drawing incl. the cursor. Iteration k-1 is drawn from dump k (its end state: level, player count,
// mouse position); the background is the entry FLIC's last frame plus the title (0x1EFA40).
//   node tools/render-multi-check.js <trace-dir> [--verbose]
import "./lib/memgz.js";
import { readFileSync, existsSync } from "node:fs";
import { Disc } from "../src/disc.js";
import { Flic } from "../src/decoders/flic.js";
import { Machine } from "../src/engine/sim/machine.js";
import { BUILDS } from "../src/engine/builds.js";
import * as R from "../src/engine/render/menu.js";
import * as V from "../src/engine/render/menus.js";
const args = process.argv.slice(2);
const verbose = args.includes("--verbose");
const dir = args.find((a) => !a.startsWith("--")).replace(/\/$/, "");
const build = BUILDS.dd;
const disc = new Disc(new Uint8Array(readFileSync("game/CD/Syndicate.bin")));
const file = (name) => disc.get(`DATADISK/${name.toUpperCase()}`);
const log = JSON.parse(readFileSync(`${dir}/menu.json`, "utf8"));
const rows = log.rows ?? log;
const machineOf = (r) => new Machine(new Uint8Array(readFileSync(`${dir}/${r.file}`)), { build });
const cstring = (m, a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; };
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const frames = rows.filter((r) => r.name === "multiFrame" && r.file && existsSync(`${dir}/${r.frame}.back`));
if (!frames.length) throw new Error(`${dir}: no multiFrame stops with .back and .mem (record with --frames --dump-frames)`);
const m0 = machineOf(frames[0]);
const assetFiles = {};
for (const n of ["mmapblk.dat", "mminlogo.dat", "mselect.pal", "mlogos.dat", "col01.dat"]) assetFiles[n] = await file(`data/${n}`);
assetFiles["mspr-0.dat"] = await file(cstring(m0, m0.g.x20f9b4));
assetFiles["mspr-0.tab"] = await file(cstring(m0, m0.g.x20f9b4 + 0x2c));
const A = R.menuAssets(assetFiles);
const entry = cstring(m0, u32(m0, m0.g.x20f4f0 + 4 * 12)); // 0x1EEE10's FLIC name table, state 12
const flic = new Flic(await file(entry));
const last = Uint8Array.from(flic.seek(flic.count - 1).pixels);
const bg = V.stateBackground(last, A, m0, 12, {});
let exact = 0, bad = 0, timing = 0;
for (let k = 1; k < frames.length; k++) {
  const want = new Uint8Array(readFileSync(`${dir}/${frames[k].frame}.back`));
  const S = R.screen();
  V.multiFrame(S, bg, A, machineOf(frames[k]));
  let d = 0, first = -1;
  for (let i = 0; i < 64000; i++) if (S.px[i] !== want[i]) { d++; if (first < 0) first = i; }
  if (!d) { exact++; continue; }
  // A mouse event inside the iteration (logged between the two stops) may have arrived after the
  // draws: environment timing. Then the drawing used the state of dump k-1, the cursor (drawn
  // last, 0x1E02AC) possibly already the new position.
  const between = rows.slice(rows.indexOf(frames[k - 1]) + 1, rows.indexOf(frames[k])).some((r) => r.name === "mouse");
  const diff = (S2) => { let n = 0; for (let i = 0; i < 64000; i++) if (S2.px[i] !== want[i]) n++; return n; };
  let how = null;
  if (between) {
    const before = machineOf(frames[k - 1]), after = machineOf(frames[k]);
    const S1 = R.screen(); V.multiFrame(S1, bg, A, before);
    if (diff(S1) === 0) how = "event after the cursor";
    else {
      const S2 = R.screen(); const mm = machineOf(frames[k - 1]);
      for (const a of [mm.g.x2093c0, mm.g.x2093c2]) mm.setU16(a, after.u16(a)); // cursor position only
      // draw with the old state, then the cursor at the new position
      const save = mm.u16(mm.g.x2093c0), saveY = mm.u16(mm.g.x2093c2);
      mm.setU16(mm.g.x2093c0, before.u16(before.g.x2093c0)); mm.setU16(mm.g.x2093c2, before.u16(before.g.x2093c2));
      V.multiFrame(S2, bg, A, mm, { cursorAt: [save, saveY] });
      if (diff(S2) === 0) how = "event between the draws and the cursor";
      else { // the event (a press) arrived before the draws, its effect (0x1E021A..0x1E0286) comes after them
        const m3 = machineOf(frames[k]);
        m3.setU8(m3.dg.d20c8a4, before.u8(before.dg.d20c8a4)); m3.setU16(m3.dg.d20c8a6, before.u16(before.dg.d20c8a6));
        const S3 = R.screen(); V.multiFrame(S3, bg, A, m3);
        if (diff(S3) === 0) how = "press before the draws, its effect after them";
      }
    }
  }
  if (how) { timing++; if (verbose) console.log(`  ${frames[k].frame}: exact with ${how}`); continue; }
  bad++; if (verbose || bad <= 5) console.log(`  ${frames[k].frame}: ${d} pixels differ (first at x ${first % 320}, y ${Math.trunc(first / 320)})${between ? " (a mouse event in the iteration)" : ""}`);
}
console.log(`${dir}: multiplayer screen (entry FLIC ${entry}) ${exact + timing}/${exact + bad + timing} back buffers pixel-exact (${timing} of them with a mid-iteration mouse event)`);
process.exitCode = bad ? 1 : 0;
