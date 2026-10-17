// oracle-trace --poke module (network game, American Revolt): test input for the network mission won
// (DD 0x1C5FCA: [0x214B28] != 0 -> 0x1C5DE0). [0x214B28] is the local player's ENEMY AGENTS KILLED
// counter (credited by the death code, src/engine/sim/peds.js 0x1E5686..0x1E569C), which the teams of
// MULTI PLAYER LEVEL 1 never reached live (ledger). When the mission pass counter [0x21813C] first
// reaches CREDIT_AT (default 0: the first sync point), the instance whose local player [0x214B46] is
// CREDIT_PLAYER (default 0) gets [0x214B28] = 1. The rule is the same on every instance and the
// counter is per-perspective state (each instance credits its own kills), not part of the exchange.
import { BUILDS } from "../../src/engine/builds.js";
const at = Number(process.env.CREDIT_AT ?? 0), who = Number(process.env.CREDIT_PLAYER ?? 0);
let done = false;
export default function (pass, d, { base, build } = {}) {
  if (done) return null;
  const id = build?.id ?? "base", B = BUILDS[id], A = (a) => B.g[`x${a.toString(16)}`] ?? a, DATA = base ?? 0x204030;
  const u16 = (a) => d[a - DATA] | (d[a + 1 - DATA] << 8);
  if (u16(A(0x21813c)) < at) return null;
  done = true;
  if (((u16(A(0x214b46)) << 16) >> 16) !== who) return null;
  return [{ address: A(0x214b28), bytes: [1], why: `test input: ENEMY AGENTS KILLED [0x214B28] = 1 for local player ${who} (network mission won 0x1C5DE0)` }];
}
