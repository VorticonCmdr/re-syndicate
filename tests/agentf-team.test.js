// [WF] DD team drag / right click (team.js), DD 0x206B89 swap and the DD map-entry
// backup swap (screens.js), F10 / quit returns of the screen dispatcher pieces.
// Synthetic machines (zeroed data regions), no game files.
import test from "node:test";
import assert from "node:assert/strict";
import { Machine } from "../src/engine/sim/machine.js";
import { base, dd } from "../src/engine/builds.js";
import { teamFrame, teamInitialLocals } from "../src/engine/frontend/team.js";
import { swap206B89, dispatcherNext, dispatcherTail } from "../src/engine/frontend/screens.js";

const blank = (build) => { const m = new Machine(new Uint8Array(build.data[1] - build.data[0]), { build }); m.setU8(m.g.x218135, 1); return m; }; // video mode 1 (cursor 0x1F53B0)
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);

// Player 0, agent index a, slot k: {ammo, id} at REC + 0x11D + 0x28a + 8 + 4k.
const agent = (m, a) => m.g.x2124cc + 0x11d + 0x28 * a;
function setup(build) {
  const m = blank(build);
  for (let b = 0; b < 4; b++) m.setU8(m.g.x214ad4 + b, b); // boxes show agents 0..3
  for (let a = 0; a < 4; a++) { m.setU8(agent(m, a), 1); m.setU16(agent(m, a) + 1, 10); m.setU8(agent(m, a) + 7, a + 1); }
  m.setU8(m.g.x2095c2, 4);
  // agent 0: weapons 3 and 5 in slots 0/1
  m.setU16(agent(m, 0) + 0xa, 3); m.setU16(agent(m, 0) + 8, 7);
  m.setU16(agent(m, 0) + 0xa + 4, 5); m.setU16(agent(m, 0) + 8 + 4, 9);
  // team button table: end marker only (no hit areas, no keys)
  m.setU8(m.g.x20f5e0 + 8, 0x18);
  return m;
}
// One hit area (0..100 square) with button id, then the end marker; click latched at (50, 50).
function area(m, id) {
  const e = m.g.x20f5e0;
  m.setU16(e + 4, 100); m.setU16(e + 6, 100); m.setU8(e + 8, id); m.setU8(e + 9, 0);
  m.setU8(e + 18, 0x18);
  m.setU16(m.g.x214b52, 50); m.setU16(m.g.x214b54, 50);
}
const ctxFor = () => ({ frontend: { env: {}, session: { heap: new Map() } } });
// Interesting bytes of one run: agents 0..3 of player 0, team count.
const snapshot = (m) => ({ agents: Array.from(m.slice(agent(m, 0), 0x28 * 4)), team: m.u8(m.g.x2095c2) });

function rightClickPickUp(build) {
  const m = setup(build), ctx = ctxFor();
  const L = teamInitialLocals(m);
  area(m, 0xb + 1); // right click on weapon slot 1 of the selected agent
  ctx.frontend.session.team = L;
  m.setU8(m.g.x214b6e, 1); // right click latched
  const r = teamFrame(m, ctx, []);
  return { r, L: { drag: L.drag, dragId: L.dragId, dragAmmo: L.dragAmmo, item: L.item, owned: L.owned }, s: snapshot(m) };
}

test("DD right click picks up a weapon like base (DD 0x1D804A..0x1D817F)", () => {
  const b = rightClickPickUp(base), d = rightClickPickUp(dd);
  assert.equal(b.r, null);
  assert.deepEqual(d, b);
  assert.deepEqual(b.L, { drag: 1, dragId: 5, dragAmmo: 9, item: 5, owned: 1 });
});

function dropOnBox(build) {
  const m = setup(build), ctx = ctxFor();
  const L = teamInitialLocals(m);
  Object.assign(L, { drag: 1, dragId: 4, dragAmmo: 2, item: 4, owned: 1 });
  ctx.frontend.session.team = L;
  m.setU16(m.g.x2093c0, 0x60); m.setU16(m.g.x2093c2, 0x60); // over box 1 (agent 1), button released
  const r = teamFrame(m, ctx, []);
  return { r, drag: L.drag, s: snapshot(m) };
}

test("DD drag drop onto a box like base (DD 0x1D7CAB..0x1D7EA2)", () => {
  const b = dropOnBox(base), d = dropOnBox(dd);
  assert.deepEqual(d, b);
  const m = setup(base);
  assert.equal(b.drag, 0);
  assert.equal(b.s.agents[0x28 + 0xa], 4); // agent 1 slot 0 id
  assert.equal(b.s.agents[0x28 + 8], 2); // ammo
  assert.ok(m);
});

test("DD right click toggles a box agent out of the team like base", () => {
  const run = (build) => {
    const m = setup(build), ctx = ctxFor();
    const L = teamInitialLocals(m);
    area(m, 2); // right click on box 2
    ctx.frontend.session.team = L;
    m.setU8(m.g.x214b6e, 1);
    teamFrame(m, ctx, []);
    return snapshot(m);
  };
  const b = run(base);
  assert.deepEqual(run(dd), b);
  assert.equal(b.team, 3);
});

test("0x206B89 swaps n bytes, n - 1 when n & 3 == 1", () => {
  const m = blank(base);
  const a = 0x205000, c = 0x206000;
  for (let i = 0; i < 16; i++) { m.setU8(a + i, i + 1); m.setU8(c + i, 0x80 + i); }
  swap206B89(m, a, c, 5); // 2 words
  assert.deepEqual(Array.from(m.slice(a, 6)), [0x80, 0x81, 0x82, 0x83, 5, 6]);
  assert.deepEqual(Array.from(m.slice(c, 6)), [1, 2, 3, 4, 0x84, 0x85]);
  swap206B89(m, a, c, 6); // bytes: everything back, plus bytes 4, 5 swapped
  assert.deepEqual(Array.from(m.slice(a, 6)), [1, 2, 3, 4, 0x84, 0x85]);
  swap206B89(m, a, c, 8); // dwords
  assert.deepEqual(Array.from(m.slice(a, 8)), [0x80, 0x81, 0x82, 0x83, 5, 6, 0x86, 0x87]);
});

test("dispatcher: a screen return of 6 is a quit, F10 at the loop top returns 6", () => {
  const m = blank(base), ctx = ctxFor();
  assert.equal(dispatcherNext(m, ctx, 7, 6), "quit");
  assert.equal(dispatcherNext(m, ctx, 7, 0), "enter");
  assert.equal(dispatcherNext(m, ctx, 7, 10), "exit");
  assert.equal(dispatcherTail(m, 2), undefined);
  m.setU8(m.g.x2122f8, 1);
  assert.equal(dispatcherTail(m, 2), 6);
  const d = blank(dd);
  setU32(d, d.dg.d20cb94, 1);
  assert.equal(u32(d, d.dg.d20cb94), 1);
});
