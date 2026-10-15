import test from "node:test";
import assert from "node:assert/strict";
import { base } from "../src/engine/builds.js";
import { Machine } from "../src/engine/sim/machine.js";
import { netOrders, run1D95B0, NetPending, playerName, overlayLines, RECORD_SIZE } from "../src/engine/sim/net.js";
import { order1D9A40 } from "../src/engine/sim/orders.js";
import { passHead } from "../src/engine/sim/step.js";
import { createLoopback, runLockstep } from "../src/game/net/loopback.js";

// Synthetic machines only (no game files). Everything exercised here is the
// [WF] static transcription of MAIN 0x1D95B0 / 0x1DDA40 / 0x1DE370.
const g = base.g;
const CODE = base.order.code;
// Fake exe: the order jump table 0x1D9950 (code 0 -> 0x1DAED4 clear, code 2 -> 0x1D9B75 leave).
const fakeExe = {
  u16(a) {
    const code = (a - 0x1d9950) >> 2, hi = (a - 0x1d9950) & 2;
    const t = code === 2 ? 0x1d9b75 : 0x1daed4;
    return hi ? t >>> 16 : t & 0xffff;
  },
};
function machine(me, n, seed) {
  const m = new Machine(new Uint8Array(base.data[1] - base.data[0]));
  m.setU8(g.x214b75, 1); // network game
  m.setU16(g.x214b3c, n);
  m.setU16(g.x214b46, me);
  m.setU16(g.x211f68, RECORD_SIZE); // receive buffer size (set by the unreferenced init 0x1DE500 in base)
  for (const [i, c] of [..."SYND"].entries()) m.setU8(g.x209074 + i, c.charCodeAt(0));
  m.level.setU16(0, seed);
  m.level.setU16(2, 0x1234 + me);
  return m;
}
const rec = (m, p) => g.x214604 + 14 * p;
function peers(n, options) {
  const hub = createLoopback(n, options);
  const list = [];
  for (let me = 0; me < n; me++) list.push({ machine: machine(me, n, 1000 + me), ctx: { net: hub.endpoint(me), exe: fakeExe } });
  return { hub, list };
}

test("player names are \"%s%d\" of [0x209074]", () => {
  assert.equal(playerName(machine(0, 2, 0), 3), "SYND3");
});

test("two peers exchange their 14-byte order records in lockstep", () => {
  const { list } = peers(2);
  // Local orders (what the input handler leaves in the own record): x, y, z, code 0.
  list[0].machine.setU16(rec(list[0].machine, 0), 0x0101);
  list[0].machine.setU16(rec(list[0].machine, 0) + 2, 0x0202);
  list[1].machine.setU16(rec(list[1].machine, 1) + 4, 0x0303);
  list[1].machine.setU8(rec(list[1].machine, 1) + 0xc, 0x44);
  runLockstep(list, netOrders);
  for (const [me, other] of [[0, 1], [1, 0]]) {
    const m = list[me].machine, o = list[other].machine;
    assert.equal(m.u8(g.x211f60 + other), 1, "peer flagged connected by 0x1DE2E0");
    assert.equal(m.u8(g.x211f60 + me), 0, "own flag stays clear");
    // Own record stamped: +6 RNG word, +8 level word 2, +0xA turn 1.
    assert.equal(m.u16(rec(m, me) + 6), 1000 + me);
    assert.equal(m.u16(rec(m, me) + 8), 0x1234 + me);
    assert.equal(m.u16(rec(m, me) + 0xa), 1);
    // The peer's record arrived byte for byte (order code then cleared by 0x1D9A40).
    const got = Array.from(m.slice(rec(m, other), RECORD_SIZE));
    const sent = Array.from(o.slice(rec(o, other), RECORD_SIZE));
    assert.deepEqual(got, sent);
  }
  assert.equal(list[0].machine.u16(rec(list[0].machine, 1) + 4), 0x0303);
  assert.equal(list[1].machine.u16(rec(list[1].machine, 0)), 0x0101);
  assert.equal(list[0].machine.u8(rec(list[0].machine, 1) + 0xc), 0x44);
  assert.deepEqual(overlayLines(list[0].machine, list[0].ctx.net), [
    "0(player) -- 01000(seed) -- 00001(game turn).",
    "1(player) -- 01001(seed) -- 00001(game turn).",
  ]);
});

test("turn counter advances once per pass and records keep flowing", () => {
  const { list } = peers(3);
  for (let pass = 1; pass <= 5; pass++) {
    list[2].machine.setU16(rec(list[2].machine, 2), pass * 7);
    runLockstep(list, netOrders);
    for (const { machine: m } of list) {
      assert.equal(m.u16(rec(m, 2)), pass * 7);
      for (let p = 0; p < 3; p++) assert.equal(m.u16(rec(m, p) + 0xa), pass);
    }
  }
});

test("order code 2 from a peer drops its session (0x1DE370); the leaver ends its mission loop", () => {
  const { list } = peers(3);
  list[2].machine.setU8(g.x214b2c, 1);
  list[2].machine.setU8(rec(list[2].machine, 2) + CODE, 2);
  runLockstep(list, netOrders);
  for (const me of [0, 1]) {
    const m = list[me].machine;
    assert.equal(m.u8(g.x211f60 + 2), 0, "flag cleared");
    assert.equal(list[me].ctx.net.established(2), false, "session hung up");
    assert.equal(m.u8(rec(m, 2) + CODE), 0, "order consumed");
  }
  assert.equal(list[2].machine.u8(g.x214b2c), 8, "[0x214B2C] |= 8, bit 0 cleared");
  // The remaining two keep exchanging without waiting on player 2.
  runLockstep(list.slice(0, 2), netOrders);
  assert.equal(list[0].machine.u16(rec(list[0].machine, 1) + 0xa), 2);
});

// Faithful-reading case: CALL is issued on NCB[me], so a player whose sessions
// all came from LISTEN has no session on NCB[me]; in a base 2-player game
// 0x1D9540 then counts 1 and that player quits on the first pass
// (UNKNOWN_NET_SELF_NCB). The other tests assume established(me) = true.
test("a player whose own NCB has no session counts 1 and quits (0x1D95FA; likely the real base 2-player outcome)", () => {
  const { list } = peers(2, { selfEstablished: false });
  list[0].machine.setU8(g.x214b2c, 1);
  runLockstep(list, netOrders);
  // established() counts only the peer -> 1 -> code 2 -> leave
  assert.equal(list[0].machine.u8(g.x214b2c), 8);
});

test("the synchronous driver reports a pending RECEIVE instead of spinning", () => {
  const { list } = peers(2);
  // Player 1 receives from player 0 first; nothing was sent yet.
  assert.throws(() => run1D95B0(list[1].machine, list[1].ctx), NetPending);
  // With a block hook that lets player 0 run its pass, the driver completes.
  const { list: l2 } = peers(2);
  const other = netOrders(l2[0].machine, l2[0].ctx);
  l2[1].ctx.net.block = () => (other.next(), true);
  run1D95B0(l2[1].machine, l2[1].ctx);
  assert.equal(l2[1].machine.u16(rec(l2[1].machine, 0) + 6), 1000);
  // A block hook that makes no progress also ends in NetPending (no endless spin).
  const { list: l3 } = peers(2);
  l3[1].ctx.net.block = () => false;
  assert.throws(() => run1D95B0(l3[1].machine, l3[1].ctx), NetPending);
});

test("step.js passHead: network flag without ctx.net still calls options.unported(\"0x1D95B0\")", () => {
  const m = machine(0, 2, 0);
  const seen = [];
  const sentinel = new Error("sentinel");
  assert.throws(() => passHead(m, { exe: fakeExe }, { loop: 0, unported: (name) => { seen.push(name); throw sentinel; } }), (e) => e === sentinel);
  assert.deepEqual(seen, ["0x1D95B0"]);
});

test("step.js passHead: network flag with ctx.net takes the network branch (0x1D95B0, no 0x1C9B40)", () => {
  const { list } = peers(2);
  // Player 1 first waits for player 0's record: the branch is entered and stops there.
  assert.throws(() => passHead(list[1].machine, list[1].ctx, { loop: 0, unported: () => { throw new Error("unported called"); } }), NetPending);
  assert.equal(list[1].machine.u16(rec(list[1].machine, 1) + 0xa), 1, "own record stamped by 0x1D95B0");
});

test("without ctx.net order code 2 still throws Unported", () => {
  const m = machine(0, 1, 0);
  m.setU8(rec(m, 0) + CODE, 2);
  assert.throws(() => order1D9A40(m, { exe: fakeExe }, 0), /unported path at MAIN 0x1D9B75/);
});
