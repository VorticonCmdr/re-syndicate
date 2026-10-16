// [WF] 0x1C4610 pause (MAIN 0x1C4624..0x1C4675 / DD 0x1C5EA7..0x1C5F0E) on synthetic state.
import { test } from "node:test";
import assert from "node:assert/strict";
import { Machine } from "../src/engine/sim/machine.js";
import { base, dd } from "../src/engine/builds.js";
import { run1C4610 } from "../src/engine/sim/objectives.js";

const machine = (build = base) => new Machine(new Uint8Array(build.data[1] - build.data[0]), { build });
// A state that leaves 0x1C4610 right after the pause: [0x2122B5] (ESC) set -> 0x1C46BB return.
function ready(m) {
  m.setU8(m.g.x2122cd, 1); // P down
  m.setU8(m.g.x2122b5, 1);
  m.setU8(m.g.x214b79, 1); m.setU8(m.g.x214b7d, 1); m.setU8(m.g.x20fc1c, 2); // music on, sequence 2
  m.setU8(m.g.x214b7a, 1); m.setU8(m.g.x2093af, 1); // samples on
}
const ailLog = (log) => ({
  pauseSequence: (s) => log.push(`ps${s}`), resumeSequence: (s) => log.push(`rs${s}`),
  pauseSamples: () => log.push("pd"), resumeSamples: () => log.push("rd"),
});

test("0x1C4610 pause waits for P released, pressed, released", () => {
  const m = machine();
  ready(m);
  const keys = [0, 1, 1, 0]; // ISR stores into [0x2122CD]
  const log = [];
  let used = 0;
  const ctx = { ail: ailLog(log), isrWait: () => { if (!keys.length) return false; m.setU8(m.g.x2122cd, keys.shift()); used++; return true; } };
  run1C4610(m, ctx);
  assert.equal(used, 4);
  assert.deepEqual(log, ["ps2", "pd", "rs2", "rd"]);
  assert.equal(m.u8(m.g.x214b2c), 8); // [0x2122B5] path ran after the pause
});

test("0x1C4610 pause without key input throws at 0x1C4624", () => {
  const m = machine();
  ready(m);
  assert.throws(() => run1C4610(m, { isrWait: () => false }), (e) => e.address === 0x1c4624);
});

test("DD pause is skipped with the network flag set", () => {
  const m = machine(dd);
  ready(m);
  m.setU8(m.g.x214b75, 1);
  run1C4610(m, { isrWait: () => assert.fail("no pause") }); // network objective check (DD 0x1C5F2E) runs, no pause
  const n = machine(dd);
  ready(n);
  const keys = [0, 1, 0];
  run1C4610(n, { isrWait: () => { if (!keys.length) return false; n.setU8(n.g.x2122cd, keys.shift()); return true; } });
  assert.equal(keys.length, 0);
});
