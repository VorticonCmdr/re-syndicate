// oracle-trace --poke module: test-coverage aid for the vehicle burn/burnt states (tail 0x1ED8C3 switch,
// burn 0x1ED760) no recorded mission reached. At the first pass every vehicle record (0x225D40, stride
// 0x2A, below dword [0x214B0C], +0x18 != 0) gets, in turn, a burn state from VEH_STATE (default all
// eight: 3, 7, 11, 15, 19, 30, 38, 42), burn counter +0x14 = VEH_HP (default 3) and, with VEH_KILLER=1,
// killer +0x16 = the first ped handle (2, an agent of player 0) so the reward path 0x1ED786 runs too.
// Declared test input (trace.json `poke`), like the object-state pokes; the transition to the burnt
// state and the burnt animation then run organically.
import { BUILDS } from "../../src/engine/builds.js";
const to = (process.env.VEH_STATE ?? "3,7,11,15,19,30,38,42").split(",").map(Number);
const hp = Number(process.env.VEH_HP ?? 3), killer = process.env.VEH_KILLER === "1";
let done = false;
export default function (pass, d, { base, build } = {}) {
  if (done) return null;
  done = true;
  const g = BUILDS[build?.id ?? "base"].g, DATA = base ?? 0x204030;
  const u8 = (a) => d[a - DATA], u32 = (a) => (d[a - DATA] | (d[a + 1 - DATA] << 8) | (d[a + 2 - DATA] << 16) | (d[a + 3 - DATA] << 24)) >>> 0;
  const end = u32(g.x214b0c), out = [];
  for (let v = g.x225d40; v < end; v += 0x2a) {
    if (u8(v + 0x18) === 0) continue;
    const s = to[out.length / (killer ? 3 : 2) % to.length];
    out.push({ address: v + 0x19, bytes: [s], why: `test input: vehicle 0x${v.toString(16)} state ${u8(v + 0x19)} -> ${s} (burn 0x1ED760)` });
    out.push({ address: v + 0x14, bytes: [hp & 0xff, (hp >> 8) & 0xff], why: "test input: burn counter" });
    if (killer) out.push({ address: v + 0x16, bytes: [2, 0], why: "test input: killer = ped handle 2 (reward 0x1ED786)" });
  }
  return out;
}
