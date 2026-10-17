// oracle-trace --poke module (network game, American Revolt): test input for the network win
// (0x1C5DE0 / DD 0x1E30E0) and the lose-by-elimination path, which hunting did not reach in about
// 9500 live passes (ledger). When the mission pass counter [0x21813C] (DD 0x2219BC) first reaches
// KILL_AT (default 20), the four agents of network player KILL_PLAYER (default 1) get the dead flag
// +0x0B bit 0 (as in the single-player game-over poke, game/traces/go-lose). Keyed to the game's own
// counter, not to the recorder's pass index, so both instances poke the same bytes at the same pass
// (a one-sided poke breaks lockstep).
import { BUILDS } from "../../src/engine/builds.js";
const at = Number(process.env.KILL_AT ?? 20), who = Number(process.env.KILL_PLAYER ?? 1);
let done = false;
export default function (pass, d, { base, build } = {}) {
  if (done) return null;
  const id = build?.id ?? "base", B = BUILDS[id], A = (a) => B.g[`x${a.toString(16)}`] ?? a, DATA = base ?? 0x204030;
  const u8 = (a) => d[a - DATA], u16 = (a) => d[a - DATA] | (d[a + 1 - DATA] << 8);
  if (u16(A(0x21813c)) < at) return null;
  done = true;
  const first = u8(A(0x2124cc) + B.player.stride * who + 0xb5);
  const out = [];
  for (let k = 0; k < 4; k++) {
    const p = A(0x220140) + 0x5c * (first + k);
    out.push({ address: p + 0x0b, bytes: [u8(p + 0x0b) | 1], why: `test input: network player ${who}'s agent ${k} (ped 0x${p.toString(16)}) flagged dead (+0x0B bit 0) at mission pass ${at}` });
  }
  return out;
}
