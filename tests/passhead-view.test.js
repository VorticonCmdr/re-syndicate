// Headless check of the two view jumps of the command decoder 0x1E1640 (DD 0x1E4500) through
// 0x1D2330 (DD 0x1D3B20): right click on an agent selector, right click on the scanner.
// Needs game/exe and the dumps game/traces/c0, dd-c0; skipped without them. [WF] transcription only.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";

const CD = "game/CD/Syndicate.bin";
const SETS = [
  { id: "base", exe: "game/exe/MAIN.EXE", root: "SYNDICAT/DATA", dump: "game/traces/c0/pass0005.mem" },
  { id: "dd", exe: "game/exe/builds/DATADISK_MAIN.EXE", root: "DATADISK/DATA", dump: "game/traces/dd-c0/pass0005.mem" },
];
const have = existsSync(CD) && SETS.every((s) => existsSync(s.exe) && existsSync(s.dump));
const s16 = (v) => (v << 16) >> 16;

test("view jumps to the selected agent and to the scanner target (base and DD)", { skip: !have && "game files or traces absent" }, async () => {
  const { Disc } = await import("../src/disc.js");
  const { loadAssets } = await import("../src/engine/assets.js");
  const { mainImage } = await import("../src/engine/exe.js");
  const { BUILDS } = await import("../src/engine/builds.js");
  const { Machine } = await import("../src/engine/sim/machine.js");
  const { context } = await import("../src/engine/sim/step.js");
  const { run1E08B0 } = await import("../src/engine/sim/passhead.js");
  const disc = new Disc(new Uint8Array(await readFile(CD)));
  for (const set of SETS) {
    const build = BUILDS[set.id];
    const ctx = context(mainImage(new Uint8Array(await readFile(set.exe)), build), await loadAssets(disc, set.root));
    const bytes = new Uint8Array(await readFile(set.dump));
    const g = build.g, O = build.order;
    const fresh = () => new Machine(Uint8Array.from(bytes), { build });
    const clamp = (m, v, lo, hi) => { v = s16(v); if (v > m.i16(hi)) v = m.i16(hi); if (s16(v) < m.i16(lo)) v = m.i16(lo); return v & 0xfe; };
    const viewOf = (m, x, y) => [clamp(m, x, g.x233e62, g.x233e66), clamp(m, y, g.x233e64, g.x233e68)];
    const slot = fresh().i16(g.x214b46);
    const player = g.x2124cc + build.player.stride * slot;
    const rec = g.x214604 + O.stride * slot;

    // Agent selection with the right button ([0x212144] = 1): order 6 and a view jump to that agent.
    {
      const m = fresh();
      const b5 = m.u8(player + 0xb5);
      let k = 0;
      while (k < 4 && !(m.u8(g.x220140 + 0x5c * (b5 + k) + 0x1d) & 4)) k++;
      assert.ok(k < 4, `${set.id}: a live agent`);
      const ped = g.x220140 + 0x5c * (b5 + k);
      m.setU8(rec + O.code, 0);
      m.setU8(g.x214b6f, 0); m.setU8(g.x214b6e, 0);
      m.setU16(g.x212142, 1); m.setU16(g.x212154, k + 1); m.setU16(g.x212144, 1);
      m.setU16(g.x218030, 0x7777); m.setU8(g.x214b7f, 0);
      run1E08B0(m, ctx);
      assert.equal(m.u8(rec + O.code), 6, `${set.id}: order 6`);
      const z = m.i16(ped + 8);
      const [vx, vy] = viewOf(m, s16((m.i16(ped + 4) - 0xa00 - z) >> 7), s16((m.i16(ped + 6) - 0x200 - z) >> 7));
      assert.equal(m.u16(g.x218030), vx, `${set.id}: view x`);
      assert.equal(m.u16(g.x218032), vy, `${set.id}: view y`);
      assert.equal(m.u8(g.x214b7f), 1, `${set.id}: redraw flag`);
      assert.equal(m.u16(g.x212144), 0);
    }
    // Right click on the scanner: the view moves to the scanner target, no order.
    {
      const m = fresh();
      m.setU8(rec + O.code, 0);
      m.setU16(g.x212142, 0); m.setU16(g.x212144, 0); m.setU16(g.x212150, 1);
      m.setU16(g.x2093c0, 0x30); m.setU16(g.x2093c2, 0x140); // cursor inside the scanner
      m.setU16(g.x214b52, 0x30); m.setU16(g.x214b54, 0x140);
      m.setU8(g.x214b6f, 0); m.setU8(g.x214b6e, 1); m.setU8(g.x214b70, 0); m.setU8(g.x214b71, 0);
      m.setU16(g.x214b44, 0); m.setU16(g.x214b42, 0); m.setU16(g.x214b4a, 0);
      m.setU8(g.x214b7f, 0);
      run1E08B0(m, ctx);
      assert.equal(m.u8(g.x214b69), 1, `${set.id}: cursor over the scanner`);
      const z = m.u16(g.x214b4c);
      const [vx, vy] = viewOf(m, s16((m.u16(g.x214b50) - 0xa00 - z) >> 7), s16((m.u16(g.x214b4e) - 0x200 - z) >> 7));
      assert.equal(m.u16(g.x218030), vx, `${set.id}: view x`);
      assert.equal(m.u16(g.x218032), vy, `${set.id}: view y`);
      assert.equal(m.u8(g.x214b6e), 0, `${set.id}: right click consumed`);
      assert.equal(m.u8(g.x214b7f), 1, `${set.id}: redraw flag`);
      assert.equal(m.u8(rec + O.code), 0, `${set.id}: no order`);
    }
  }
});
