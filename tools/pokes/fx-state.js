// oracle-trace --poke module: test-coverage aid for effect states no recording reached (DD effect
// dispatch 0x1D44E4, base 0x1D2BB0). At pass FX_AT (default 150) every live effect record (0x22DEA0,
// stride 0x1E, +0x18 != 0) whose state is in FX_FROM (default any) gets, in turn, a state from FX_STATE
// (default 41,53,54,57,66). Only the state byte changes; the record stays where it is in the grid. A
// declared test input like the vehicle/object pokes: what each handler then does with the record's
// bytes is compared between the original and the port.
import { BUILDS } from "../../src/engine/builds.js";
const at = Number(process.env.FX_AT ?? 150);
const to = (process.env.FX_STATE ?? "41,53,54,57,66").split(",").map(Number);
const from = process.env.FX_FROM ? new Set(process.env.FX_FROM.split(",").map(Number)) : null;
let pass0 = null, done = false;
export default function (pass, d, { base, build } = {}) {
  pass0 ??= pass;
  if (done || pass - pass0 < at) return null;
  done = true;
  const g = BUILDS[build?.id ?? "base"].g, DATA = base ?? 0x204030, out = [];
  for (let e = g.x22dea0; e < g.x22fca0; e += 0x1e) {
    if (d[e + 0x18 - DATA] === 0 || (from && !from.has(d[e + 0x19 - DATA]))) continue;
    const s = to[out.length % to.length];
    out.push({ address: e + 0x19, bytes: [s], why: `test input: effect 0x${e.toString(16)} state ${d[e + 0x19 - DATA]} -> ${s}` });
  }
  return out;
}
