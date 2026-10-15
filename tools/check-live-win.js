// Live-input check of the won/lost release wait 0x1C4E28 (src/game/runtime.js passStep retry):
// start from game/traces/m7-combat/pass0299.mem + game/traces/win1/poke.json (mission won on the
// next pass), drive the runtime with QueueInput like the browser, press SPACE in one batch and
// release it several steps later; the mission must leave the loop (phase missionExit), not stop.
//   node tools/check-live-win.js
import { readFileSync } from "node:fs";
import { Disc } from "../src/disc.js";
import { Game, loadGameData } from "../src/game/runtime.js";
import { DefaultEnv, QueueInput } from "../src/game/providers.js";
import { Machine, DATA_ADDRESS } from "../src/engine/sim/machine.js";
const disc = new Disc(new Uint8Array(readFileSync("game/CD/Syndicate.bin")));
const data = await loadGameData({ exe: new Uint8Array(readFileSync("game/exe/MAIN.EXE")), disc });
const bytes = new Uint8Array(readFileSync("game/traces/m7-combat/pass0299.mem"));
for (const p of JSON.parse(readFileSync("game/traces/win1/poke.json", "utf8")).poke) p.bytes.forEach((v, i) => { bytes[Number(p.address) + i - DATA_ADDRESS] = v; });
const input = new QueueInput();
const game = new Game({ ...data, env: new DefaultEnv(), input, start: { phase: "pass", loop: 3, machine: new Machine(bytes) } });
let steps = 0, retries = 0, released = false;
const SPACE = 0x39;
for (; steps < 400 && game.phase === "pass"; steps++) {
  if (steps === 20) input.push({ key: SPACE }); // make
  if (steps === 26) { input.push({ key: SPACE | 0x80 }); released = true; } // release, a few steps later
  const before = game.passes;
  game.step();
  if (steps > 20 && !released && game.passes === before) retries++;
}
console.log(`steps ${steps}, phase ${game.phase}, passes ${game.passes}, held-key retries ${retries}`);
if (game.phase !== "missionExit") { console.log("FAILED: mission did not leave the loop"); process.exit(1); }
console.log("ok: the won mission waited for the SPACE release and left the loop");
