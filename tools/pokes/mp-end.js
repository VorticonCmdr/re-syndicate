// oracle-trace --poke module (network game, American Revolt): mp-kill.js and mp-credit.js together
// (player KILL_PLAYER eliminated, player CREDIT_PLAYER credited with a kill), so one 2-instance
// session records both the network mission won and the lose-by-elimination.
import kill from "./mp-kill.js";
import credit from "./mp-credit.js";
export default function (pass, d, opts) {
  const out = [...(kill(pass, d, opts) ?? []), ...(credit(pass, d, opts) ?? [])];
  return out.length ? out : null;
}
