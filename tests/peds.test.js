import test from "node:test";
import assert from "node:assert/strict";
import { base } from "../src/engine/builds.js";
import { Machine } from "../src/engine/sim/machine.js";
import { Mem, persuade1E42D0, order1E4630, pickup1E6750, drop1EE160, probe1C93D0, PED_STRIDE } from "../src/engine/sim/peds.js";

// Synthetic level blocks only (no game files). Everything exercised here is the [WF]
// static transcription of MAIN 0x1E42D0 / 0x1E4630 / 0x1E6750 / 0x1EE160 / 0x1C93D0.
const g = base.g;
const ped = (i) => g.x220140 + i * PED_STRIDE;
const link = (a) => (a - g.x22013e) & 0xffff;
function setup() {
  const m = new Machine(new Uint8Array(base.data[1] - base.data[0]));
  const mem = new Mem(m.level);
  const queue = new Uint8Array(0x100);
  const ctx = {
    g: { pedEnd: ped(64) },
    data: { g, build: base, u8: (a) => m.u8(a), setU8: (a, v) => m.setU8(a, v & 0xff) },
    outside: { player: () => 0, viewX: () => 0, viewY: () => 0, soundEnabled: () => 1, soundQueue: queue },
    // frame table: frame 0 -> next 0, flag bit 0 set (the animation has ended)
    frames: new DataView(Uint8Array.from([0, 0, 0, 0, 0, 1, 0, 0]).buffer),
  };
  const live = (i, cls, lead = 0) => {
    const p = ped(i);
    mem.w8(p + 0x18, 1);
    mem.w8(p + 0x1c, cls);
    mem.w16(p + 0x20, lead);
    return p;
  };
  return { m, mem, ctx, queue, live };
}

test("0x1E42D0: a civilian falls to any persuader, a policeman needs three followers", () => {
  const { mem, ctx, live } = setup();
  const agent = live(0, 2); // group 0 (peds 0..7)
  const civ = live(20, 1);
  const cop = live(21, 8);
  assert.equal(persuade1E42D0(mem, ctx, agent, civ), 1); // strength 0 * 1 + 1 >= 1
  assert.equal(persuade1E42D0(mem, ctx, agent, cop), 0); // 1 < 4
  // Unled peds (+0x20 == 0) wrap to group 0x590B21 in the unsigned DIV and never count.
  for (let i = 30; i < 40; i++) live(i, 1);
  assert.equal(persuade1E42D0(mem, ctx, agent, cop), 0);
  // Three civilian followers led by the agent (1 each): 3 * 1 + 1 = 4.
  for (let i = 40; i < 43; i++) live(i, 1, link(agent));
  assert.equal(persuade1E42D0(mem, ctx, agent, cop), 1);
  // A dead follower does not count.
  mem.w8(ped(42) + 0xb, 1);
  assert.equal(persuade1E42D0(mem, ctx, agent, cop), 0);
  // +0x3C bits 9..10 multiply the strength: (2 * 2) + 1 = 5.
  mem.w16(agent + 0x3c, 0x200);
  assert.equal(persuade1E42D0(mem, ctx, agent, cop), 1);
});

test("0x1E42D0: same group or a victim led by the persuader's group is refused", () => {
  const { mem, ctx, live } = setup();
  const agent = live(0, 2);
  assert.equal(persuade1E42D0(mem, ctx, agent, live(3, 1)), 0); // ped 3 is in group 0
  assert.equal(persuade1E42D0(mem, ctx, agent, live(20, 1, link(ped(1)))), 0); // led by ped 1 (group 0)
});

test("0x1E42D0: an agent victim needs strength >= 0x20 and above its own group's", () => {
  const { mem, ctx, live } = setup();
  const agent = live(0, 2), enemy = live(8, 2); // groups 0 and 1
  for (let i = 16; i < 22; i++) live(i, 2, link(agent)); // 6 agents led: 6 * 5 + 1 = 31 < 0x20
  assert.equal(persuade1E42D0(mem, ctx, agent, enemy), 0);
  live(22, 1, link(agent)); // + civilian (1): 32
  assert.equal(persuade1E42D0(mem, ctx, agent, enemy), 1);
  for (let i = 24; i < 30; i++) live(i, 2, link(enemy)); // the enemy group's own 6 * 5 + 1 = 31 < 32
  assert.equal(persuade1E42D0(mem, ctx, agent, enemy), 1);
  live(30, 1, link(enemy)); // 32: not strictly below
  assert.equal(persuade1E42D0(mem, ctx, agent, enemy), 0);
});

test("0x1E4630: a persuadertron hit makes the ped a follower (state 44, sound 0xE)", () => {
  const { mem, ctx, queue, live } = setup();
  const agent = live(0, 2), civ = live(20, 1);
  mem.w16(civ + 0x16, link(agent));
  mem.w16(civ + 0xc, 0x400);
  assert.equal(order1E4630(mem, ctx, civ), 0x2c);
  assert.equal(mem.u16(civ + 0xc), 0);
  assert.equal(mem.u16(civ + 0x20), link(agent));
  assert.equal(mem.u8(civ + 0x58), 0x1e);
  assert.equal(mem.u8(civ + 0xa) & 8, 8);
  assert.deepEqual([queue[0xe * 2], queue[0xe * 2 + 1]], [1, 0x7f]); // visible at the view origin
  // Refused: the state is kept and nothing is linked.
  const cop = live(21, 8);
  mem.w8(cop + 0x19, 3);
  mem.w16(cop + 0x16, link(agent));
  mem.w16(cop + 0xc, 0x400);
  assert.equal(order1E4630(mem, ctx, cop), 3);
  assert.equal(mem.u16(cop + 0x20), 0);
});

test("0x1E6750 / 0x1EE160: picking up appends to the carried chain, dropping unlinks", () => {
  const { m, mem, ctx, live } = setup();
  const p = live(0, 2);
  const w = (i, type, ammo) => {
    const t = g.x2296a0 + i * 0x24;
    mem.w8(t + 0x18, 4); mem.w8(t + 0x19, type); mem.w16(t + 0x14, ammo);
    return t;
  };
  m.setU8(g.x20e76a + 2 * 3, 50); // type 3: at most 50
  const a = w(0, 3, 100), b = w(1, 3, 10);
  for (const t of [a, b]) {
    mem.w16(p + 0x2c, link(t));
    pickup1E6750(mem, ctx, p);
    assert.equal(mem.u8(t + 0xa) & 1, 1);
    assert.equal(mem.u16(t + 0x20), link(p));
  }
  assert.equal(mem.u16(a + 0x14), 50, "clamped to the type maximum");
  assert.equal(mem.u16(b + 0x14), 10);
  assert.equal(mem.u16(p + 0x3a), link(a));
  assert.equal(mem.u16(a + 0x1e), link(p));
  assert.equal(mem.u16(a + 0x1c), link(b));
  assert.equal(mem.u16(b + 0x1e), link(a));
  assert.equal(mem.u8(p + 0x1a), 0x20);
  // Not on the item's spot: walk there first (state 5, resume 9).
  const c = w(2, 3, 5);
  mem.w16(c + 4, 0x300);
  mem.w16(p + 0x2c, link(c));
  pickup1E6750(mem, ctx, p);
  assert.deepEqual([mem.u8(p + 0x19), mem.u8(p + 0x58)], [5, 9]);
  // Drop the head: the next item becomes the head, its back link the ped.
  mem.w16(p + 0x44, link(a));
  drop1EE160(mem, p);
  assert.equal(mem.u16(p + 0x3a), link(b));
  assert.equal(mem.u16(b + 0x1e), link(p));
  assert.deepEqual([mem.u16(a + 0x1c), mem.u16(a + 0x1e), mem.u16(a + 0x20), mem.u8(a + 0xa) & 1], [0, 0, 0, 0]);
  assert.equal(mem.u16(p + 0x44), 0);
});

test("0x1C93D0: only team-mates (same leader, led by, or leading the prober) are found", () => {
  const { mem, live } = setup();
  const place = (p, x, y) => { mem.w16(p + 4, x); mem.w16(p + 6, y); mem.w16(p, 0); };
  const lead = live(0, 2);
  const f = live(20, 1, link(lead)), mate = live(21, 1, link(lead)), other = live(22, 1);
  for (const p of [f, mate, other, lead]) place(p, 0x1000, 0x1000);
  // grid cell of (0x1000, 0x1000): one chain other -> mate
  const cell = g.x21813e + 2 * (((0x1000 & 0x7f00) >> 1) | 0x10);
  mem.w16(cell, link(other));
  mem.w16(other, link(mate));
  assert.equal(probe1C93D0(mem, f, 0x1000, 0x1000, 0, 0x40, 0x40, 0x80), mate);
  mem.w16(mate + 0x20, 0);
  assert.equal(probe1C93D0(mem, f, 0x1000, 0x1000, 0, 0x40, 0x40, 0x80), 0);
  mem.w16(other, link(lead));
  assert.equal(probe1C93D0(mem, f, 0x1000, 0x1000, 0, 0x40, 0x40, 0x80), lead, "the prober's leader");
  assert.equal(probe1C93D0(mem, f, 0x1000, 0x40, 0, 0x40, 0x40, 0x80), 0, "y - h/2 - 0x80 <= 0");
});
