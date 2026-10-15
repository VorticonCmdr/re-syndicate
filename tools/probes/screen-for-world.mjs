// Probe: find the mouse position whose cursor pick (ported 0x1C5ED0) lands
// closest to a world target, using the LIVE data region of a parked canonical
// boot. Prints driver coordinates to use with input events.
//   node tools/probes/screen-for-world.mjs <worldX> <worldY> [state.mem]
import { readFile } from "node:fs/promises";
import { mainImage } from "../../src/engine/exe.js";
import { Machine, DATA_ADDRESS, DATA_END } from "../../src/engine/sim/machine.js";
import { context } from "../../src/engine/sim/step.js";
import { cursorPick } from "../../src/engine/sim/cursor.js";
import { loadAssets } from "../../src/engine/assets.js";
import { Disc } from "../../src/disc.js";
const [tx, ty] = process.argv.slice(2, 4).map(Number);
const memFile = process.argv[4];
const disc = new Disc(new Uint8Array(await readFile("game/CD/Syndicate.bin")));
const ctx = context(mainImage(new Uint8Array(await readFile("game/exe/MAIN.EXE"))), await loadAssets(disc));
const live = memFile ? new Uint8Array(await readFile(memFile)) : new Uint8Array(await (await fetch(`http://127.0.0.1:8386/api/v1/memory/${DATA_ADDRESS}/${DATA_END - DATA_ADDRESS}`)).arrayBuffer());
let best = null;
for (let my = 0; my <= 0x18e; my += 4)
  for (let mx = 0x80; mx <= 0x27e; mx += 4) {
    const m = new Machine(live);
    m.setU16(0x2093c0, mx);
    m.setU16(0x2093c2, my);
    try { cursorPick(m, { ...ctx, outside: {} }); } catch { continue; }
    const wy = m.u16(0x214b4e), wx = m.u16(0x214b50);
    const d = Math.abs(wx - tx) + Math.abs(wy - ty);
    if (!best || d < best.d) best = { d, mx, my, wx, wy };
  }
console.log(JSON.stringify(best));
