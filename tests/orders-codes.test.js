// Headless check of the order handler 0x1D9A40 (DD 0x1DBD50) over every order code, both builds.
// Needs the user's files (game/CD/Syndicate.bin, game/exe/...) and the recorded sync-point dumps
// game/traces/c0 and dd-c0; skipped without them. Only exercises the [WF] static transcription:
// the codes run without stopping except the paths that are deliberately left unported, and a few
// stores are checked against the disassembly arithmetic.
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

// Codes left throwing on purpose (see orders.js): mission load (1, 33), agent rebuild (23, 55) and,
// in DD, the DD-only placement 0x1DFE00 (27, 59).
const LEFT = { base: [1, 23, 33, 55], dd: [1, 23, 27, 33, 55, 59] };

test("every order code runs or stops only where it is left unported (base and DD)", { skip: !have && "game files or traces absent" }, async () => {
  const { Disc } = await import("../src/disc.js");
  const { loadAssets } = await import("../src/engine/assets.js");
  const { mainImage } = await import("../src/engine/exe.js");
  const { BUILDS } = await import("../src/engine/builds.js");
  const { Machine } = await import("../src/engine/sim/machine.js");
  const { context } = await import("../src/engine/sim/step.js");
  const { order1D9A40 } = await import("../src/engine/sim/orders.js");
  const disc = new Disc(new Uint8Array(await readFile(CD)));
  for (const set of SETS) {
    const build = BUILDS[set.id];
    const ctx = context(mainImage(new Uint8Array(await readFile(set.exe)), build), await loadAssets(disc, set.root));
    const bytes = new Uint8Array(await readFile(set.dump));
    const O = build.order, g = build.g;
    const fresh = () => new Machine(Uint8Array.from(bytes), { build });
    const probe = fresh();
    const slot = probe.i16(g.x214b46);
    const player = g.x2124cc + build.player.stride * slot;
    const rec = g.x214604 + O.stride * slot;
    const b5 = probe.u8(player + 0xb5);
    const sel = g.x220140 + 0x5c * (b5 + ((probe.u8(player + 0xb6) << 24) >> 24));
    const max = set.id === "dd" ? 0x3b : 0x3a;
    const stopped = [];
    for (let code = 0; code <= max; code++) {
      const m = fresh();
      if (code === 25 || code === 57) m.setU16(sel + 0x24, 2); // reach the tile test of the vehicle exit
      // x = the selected agent's first carried thing (a valid handle for the thing/weapon codes).
      // Codes 12..14 / 44..46 take an agent index (0..3) there.
      m.setU16(rec + O.x, [12, 13, 14, 44, 45, 46].includes(code) ? 0 : m.u16(sel + 0x3a));
      m.setU16(rec + O.y, 0x2a40);
      m.setU16(rec + O.z, 0x0100);
      m.setU8(rec + O.code, code);
      try {
        order1D9A40(m, ctx, slot);
        assert.equal(m.u8(rec + O.code), 0, `${set.id} code ${code}: order code cleared`);
      } catch (e) {
        if (!/unported path/.test(e.message)) throw new Error(`${set.id} code ${code}: ${e.stack}`);
        stopped.push(code);
      }
    }
    assert.deepEqual(stopped, LEFT[set.id], `${set.id}: codes that stop`);

    // Code 35 (group walk): agent k to the tile corner of (x, y) + ((k >> 1) * 0x80 + 0x40, (k & 1) * 0x80 + 0x40).
    // Code 58: + ((k >> 1) * 0x80 + ((k >> 1) * 2 - 1) * 0x200 + 0x40, same with k & 1). Words, so mod 0x10000.
    for (const [code, fx, fy] of [
      [35, (k) => ((k >> 1) << 7) + 0x40, (k) => ((k & 1) << 7) + 0x40],
      [58, (k) => ((k >> 1) << 7) + (((k >> 1) * 2 - 1) << 9) + 0x40, (k) => ((k & 1) << 7) + (((k & 1) * 2 - 1) << 9) + 0x40],
    ]) {
      const m = fresh();
      m.setU16(rec + O.x, 0x1234); m.setU16(rec + O.y, 0x2345); m.setU16(rec + O.z, 0x80);
      m.setU8(rec + O.code, code);
      order1D9A40(m, ctx, slot);
      let agents = 0;
      for (let k = 0; k < 4; k++) {
        const p = g.x220140 + 0x5c * (b5 + k);
        if (!(m.u8(p + 0x1d) & 4)) continue;
        agents++;
        assert.equal(m.u16(p + 0x2e), (0x1200 + fx(k)) & 0xffff, `${set.id} code ${code} agent ${k} x`);
        assert.equal(m.u16(p + 0x30), (0x2300 + fy(k)) & 0xffff, `${set.id} code ${code} agent ${k} y`);
        assert.equal(m.u16(p + 0x32), 0x80, `${set.id} code ${code} agent ${k} z`);
        assert.equal(m.u8(p + 0x58), 2, `${set.id} code ${code} agent ${k} +0x58`);
      }
      assert.ok(agents > 0, `${set.id}: the trace has live agents`);
    }

    // Code 15: the selected agent (not firing) enters state 0x1C with +0x42 = -1.
    {
      const m = fresh();
      m.setU8(sel + 0x0a, m.u8(sel + 0x0a) & ~8);
      m.setU8(rec + O.code, 15);
      order1D9A40(m, ctx, slot);
      assert.equal(m.u8(sel + 0x19), 0x1c);
      assert.equal(m.u8(sel + 0x58), 0x1c);
      assert.equal(m.u16(sel + 0x42), 0xffff);
    }
    // Code 2 outside a network game: the local player sets bit 3 and clears bit 0 of [0x214B2C].
    {
      const m = fresh();
      m.setU8(g.x214b75, 0);
      m.setU8(g.x214b2c, 1);
      m.setU8(rec + O.code, 2);
      order1D9A40(m, ctx, slot);
      assert.equal(m.u8(g.x214b2c), 8);
    }
  }
});
