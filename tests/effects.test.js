// Synthetic checks of the world-tail effect handlers (src/engine/sim/tail/effects.js) that no
// recorded trace reaches yet. Everything here is [WF]: these tests check the transcription's
// internal consistency (RNG call order, register flow), not conformance with the original.
import test from "node:test";
import assert from "node:assert/strict";
import { Machine } from "../src/engine/sim/machine.js";
import { base, dd } from "../src/engine/builds.js";
import { RNG } from "../src/engine/sim/level.js";
import { Mem } from "../src/engine/sim/tail/mem.js";
import { tailCtx } from "../src/engine/sim/tail/index.js";
import { updateEffects } from "../src/engine/sim/tail/effects.js";
import { placeObject } from "../src/engine/sim/objects.js";

const STRIDE = 0x1e;
function setup(build, { loop = 3, solid = false } = {}) {
  const [lo, hi] = build.data;
  const machine = new Machine(new Uint8Array(hi - lo), { build });
  if (solid) machine.setU8(build.g.x20e540, 1); // every tile class solid ([0x20E540 + COL[tile]])
  const exe = { // synthetic sine tables: any integers do for these checks
    g: build.g,
    i16: (a) => {
      for (const [t, k] of [[build.g.x20eb90, 3], [build.g.x20ed90, 5]]) {
        const i = (a - t) >> 1;
        if (i >= 0 && i < 256) return ((i * k) % 512) - 256;
      }
      throw new Error(`exe read 0x${a.toString(16)}`);
    },
  };
  const tail = { exe, frames: { next: (f) => f, flags5: () => 0 }, animStart: (si) => si, sqrtGuess: [] };
  const sounds = new Uint8Array(32 * 0x40).fill(1);
  const ctx = tailCtx(machine, tail, { map: { columnPointer: () => 0, byte: () => 0 }, col: new Uint8Array(256), sounds, loop });
  return { machine, ctx, m: new Mem(machine.level) };
}
// A type-3 effect record in effect slot i (linear address), linked into the grid.
function effect(t, i, state, x, y, z, extra = {}) {
  const e = t.m.g.x22dea0 + STRIDE * i;
  t.m.w8(e + 0x18, 3);
  t.m.w16(e + 0x12, 0xffff);
  placeObject(t.machine.level, e - t.m.base, x, y, z);
  t.m.w8(e + 0x19, state);
  for (const [k, v] of Object.entries(extra)) t.m.w16(e + Number(k), v);
  return e;
}
const lcg = (s) => (Math.imul(s, 0x24a1) + 0x24df) & 0xffff;
const effectStates = (t) => {
  const out = [];
  for (let e = t.m.g.x22dea0; e < t.m.g.x22fca0; e += STRIDE) if (t.m.u8(e + 0x18)) out.push(t.m.u8(e + 0x19));
  return out;
};

for (const [name, build] of [["base", base], ["dd", dd]]) {
  test(`${name} effect state 52 spawns four rings and removes itself (RNG order)`, () => {
    const t = setup(build);
    t.m.w16(t.m.base + RNG, 1234);
    const e = effect(t, 200, 52, 0x2000, 0x2000, 0x200);
    updateEffects(t.m, t.ctx);
    assert.equal(t.m.u8(e + 0x18), 0); // removed (0x1DD2A0)
    // expected RNG sequence: ring 2 (8 x 2), ring 3 (16 x 2), ring 4 (32 gates, 2 more per zero gate)
    let s = 1234, extra = 0;
    for (let i = 0; i < 48; i++) s = lcg(s);
    for (let i = 0; i < 32; i++) { s = lcg(s); if (s % 7 === 0) { extra++; s = lcg(lcg(s)); } }
    assert.equal(t.m.u16(t.m.base + RNG), s);
    const st = effectStates(t);
    assert.equal(st.filter((v) => v === 0xd).length, 4);
    assert.equal(st.filter((v) => v === 0x10).length, 24 + extra);
  });
}

test("dd effect state 71 gates each ring spawn by the RNG, counts +0x14 down", () => {
  const t = setup(dd);
  t.m.w16(t.m.base + RNG, 999);
  const e = effect(t, 200, 71, 0x2000, 0x2000, 0x200, { 0x14: 1 });
  updateEffects(t.m, t.ctx);
  let s = 999;
  const want = { 0x10: 0, 0xd: 0, 0xa: 0 };
  for (const [n, gate, st, rnd] of [[4, 4, 0x10, false], [8, 8, 0x10, true], [16, 16, 0xd, true], [32, 32, 0xa, true]])
    for (let i = 0; i < n; i++) { s = lcg(s); if (s % gate === 0) { want[st]++; if (rnd) s = lcg(lcg(s)); } }
  assert.equal(t.m.u16(t.m.base + RNG), s);
  const got = effectStates(t);
  for (const st of [0x10, 0xd, 0xa]) assert.equal(got.filter((v) => v === st).length - (st === 71 ? 1 : 0), want[st]);
  assert.equal(t.m.u8(e + 0x18), 3); // +0x14 1 -> 0: kept
  updateEffects(t.m, t.ctx);
  assert.equal(t.m.u8(e + 0x18), 0); // 0 -> -1: removed
});

test("dd effect state 17 hits at the EDI/EBX left by an earlier record's handler (state 50)", () => {
  const t = setup(dd);
  effect(t, 0, 50, 0x2000, 0x2000, 0x200); // owner +0x3C = 0: r = 0; leaves EDI = EBX = 0x2100
  const e17 = effect(t, 1, 17, 0x4000, 0x4000, 0x200);
  const v = t.m.g.x225d40; // a vehicle record (type 2) at (0x2180, 0x2180), out of state 50's own reach
  t.m.w8(v + 0x18, 2);
  placeObject(t.machine.level, v - t.m.base, 0x2180, 0x2180, 0x200);
  updateEffects(t.m, t.ctx);
  assert.equal(t.m.u16(v + 0xc), 0x80); // from state 17 only (state 50 would set 0x400)
  assert.equal(t.m.u8(e17 + 0x19), 17); // frame flag 0: no state change
  // without the earlier record, EDI is the entry value 0x3F0 and EBX the loop counter: no hit
  const u = setup(dd);
  effect(u, 1, 17, 0x4000, 0x4000, 0x200);
  const w = u.m.g.x225d40;
  u.m.w8(w + 0x18, 2);
  placeObject(u.machine.level, w - u.m.base, 0x2180, 0x2180, 0x200);
  updateEffects(u.m, u.ctx);
  assert.equal(u.m.u16(w + 0xc), 0);
});

test("dd effect states 11, 14 and 17 refuse to run without the mission-loop EBX", () => {
  const t = setup(dd);
  t.ctx.loop = undefined;
  effect(t, 0, 17, 0x2000, 0x2000, 0x200);
  assert.throws(() => updateEffects(t.m, t.ctx), /DD 0x1D4B00/);
});

const NEW = { base: [50, 52], dd: [16, 17, 41, 42, 50, 52, 53, 54, 55, 57, 58, 63, 64, 65, 66, 67, 69, 70, 71] };
for (const [name, build] of [["base", base], ["dd", dd]]) {
  for (const solid of [false, true]) {
    test(`${name} newly ported effect states run (${solid ? "solid" : "open"} map)`, () => {
      for (const state of NEW[name]) {
        const t = setup(build, { solid });
        t.m.w16(t.m.base + RNG, 77 + state);
        effect(t, 10, state, 0x2000, 0x2400, 0x300, { 0x14: 9 });
        for (let pass = 0; pass < 4; pass++) updateEffects(t.m, t.ctx);
      }
    });
  }
}

test("dd effect state 65 frees the record and clears the current sample priority", () => {
  const t = setup(dd);
  const released = [];
  t.ctx.ail = { releaseSamples: (h) => released.push(h) };
  t.machine.view.setUint32(t.machine.offset(dd.g.x215e1c, 4), 0x1234, true);
  t.machine.setU8(dd.g.x20fc18, 5);
  t.machine.setU8(dd.g.x20fc19, 6);
  const e = effect(t, 3, 65, 0x2000, 0x2000, 0x200);
  updateEffects(t.m, t.ctx);
  assert.equal(t.m.u8(e + 0x18), 0);
  assert.deepEqual(released, [0x1234]);
  assert.equal(t.machine.u8(dd.g.x20fc18), 0);
  assert.equal(t.machine.u8(dd.g.x20fc19), 0);
});
