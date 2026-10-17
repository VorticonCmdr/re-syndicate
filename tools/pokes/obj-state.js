// oracle-trace --poke module: test-coverage aid for the object-shot cases no mission reaches live
// (0x1C77EC states 11 and 28-30). At the first pass every map object (thing type 5) whose state
// (+0x19) is in OBJ_FROM (default 1) gets state OBJ_STATE (a list: assigned in turn, grid order), a declared test input like the roster
// pokes; aim-fire.js with AIM_OBJ=1 AIM_OBJ_STATES=<OBJ_STATE> then shoots only at them. Only the
// state byte changes: the things stay where they are in the 128x128 grid (heads 0x21813E, things
// 0x22013E + handle).
import { BUILDS } from "../../src/engine/builds.js";
const to = (process.env.OBJ_STATE ?? "11").split(",").map(Number);
const from = new Set((process.env.OBJ_FROM ?? "1").split(",").map(Number));
let done = false;
export default function (pass, d, { base, build } = {}) {
  if (done) return null;
  done = true;
  const g = BUILDS[build?.id ?? "base"].g, A = (a) => g[`x${a.toString(16)}`] ?? a, DATA = base ?? 0x204030;
  const u8 = (a) => d[a - DATA], u16 = (a) => d[a - DATA] | (d[a + 1 - DATA] << 8);
  const out = [];
  for (let cell = 0; cell < 0x4000; cell++)
    for (let h = u16(A(0x21813e) + 2 * cell), guard = 0; h && guard < 64; h = u16(A(0x22013e) + h), guard++) {
      const t = A(0x22013e) + h;
      if (u8(t + 0x18) === 5 && from.has(u8(t + 0x19))) {
        const s = to[out.length % to.length];
        out.push({ address: t + 0x19, bytes: [s], why: `test input: map object 0x${t.toString(16)} state ${u8(t + 0x19)} -> ${s} (object-shot 0x1C77EC / hit-area 0x1C6800 case)` });
      }
    }
  return out;
}
