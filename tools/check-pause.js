// Headless check of the P pause in the mission loop (objectives.js pause1C4624,
// MAIN 0x1C461B..0x1C4675 / DD 0x1C5EA7..0x1C5F0E) through the runtime's
// transactional pass retry (needs the CD image): after a P tap the passes stop,
// after a second P tap they go on. Base and American Revolt. [WF]: no recording
// covers the pause; this checks the control flow only.
//   node tools/check-pause.js [--image game/CD/Syndicate.bin]
import { readFile } from "node:fs/promises";
import { Disc } from "../src/disc.js";
import { Game, loadGameData } from "../src/game/runtime.js";
import { DefaultEnv, ScriptedInput, click } from "../src/game/providers.js";

const args = process.argv.slice(2);
const i = args.indexOf("--image");
const disc = new Disc(new Uint8Array(await readFile(i >= 0 ? args[i + 1] : "game/CD/Syndicate.bin")));
const builds = {
  base: await loadGameData({ exe: new Uint8Array(await readFile("game/exe/MAIN.EXE")), disc }),
  dd: await loadGameData({ exe: await disc.raw("DATADISK/MAIN.EXE"), disc, root: "DATADISK/DATA" }),
};
const tapP = [{ key: 0x19 }, { key: 0x99 }];
const actions = [
  { label: "title click", phase: "title", after: 3, events: click(320, 100) },
  { label: "BEGIN MISSION", phase: "mainMenu", after: 2, events: click(260, 176) },
  { label: "map BRIEF", phase: "frame", screen: "map", after: 5, events: click(60, 360) },
  { label: "brief ACCEPT", phase: "frame", screen: "brief", after: 5, events: click(80, 360) },
  { label: "team ACCEPT", phase: "frame", screen: "team", after: 5, events: click(70, 360) },
];
let failures = 0;
for (const [id, data] of Object.entries(builds)) {
  const input = new ScriptedInput(actions);
  const game = new Game({ ...data, env: new DefaultEnv(), input });
  const run = (n) => { for (let k = 0; k < n; k++) game.step(); };
  let steps = 0;
  while (!(game.phase === "pass" && game.passes >= 10) && steps++ < 20000) game.step();
  for (const e of tapP) input.push(e); // first tap: P down -> the pass waits for release, press, release
  run(40);
  const paused = game.passes;
  run(40);
  const stillPaused = game.passes === paused && game.phase === "pass";
  for (const e of tapP) input.push(e); // second tap ends the wait
  run(40);
  const resumed = game.passes > paused + 20;
  const ok = stillPaused && resumed;
  if (!ok) failures++;
  console.log(`${ok ? "ok  " : "FAIL"} ${id}: passes ${paused} while paused (${stillPaused ? "held" : "NOT held"}), ${game.passes} after the second tap; phase ${game.phase}`);
}
if (failures) process.exit(1);
console.log("pause holds the mission loop until the second P tap");
