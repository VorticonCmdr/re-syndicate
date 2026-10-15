// Headless check of the quit / restart / F10 paths of the runtime (needs the CD
// image): every scenario must end in phase "quit" (or, for restart, come back to
// the main menu) without an Unported. Base (SYNDICAT, game/exe/MAIN.EXE) and
// American Revolt (DATADISK/MAIN.EXE on the CD). [WF]: no recording covers these
// paths; this only checks that the transcribed control flow runs through.
//   node tools/check-quit.js [--image game/CD/Syndicate.bin]
import { readFile } from "node:fs/promises";
import { Disc } from "../src/disc.js";
import { Game, loadGameData, asUnported } from "../src/game/runtime.js";
import { DefaultEnv, ScriptedInput, click } from "../src/game/providers.js";

const args = process.argv.slice(2);
const i = args.indexOf("--image");
const disc = new Disc(new Uint8Array(await readFile(i >= 0 ? args[i + 1] : "game/CD/Syndicate.bin")));
const builds = {
  base: await loadGameData({ exe: new Uint8Array(await readFile("game/exe/MAIN.EXE")), disc }),
  dd: await loadGameData({ exe: await disc.raw("DATADISK/MAIN.EXE"), disc, root: "DATADISK/DATA" }),
};
const tap = (sc) => [{ key: sc }, { key: sc | 0x80 }];
const F = { F4: 0x3e, F5: 0x3f, F6: 0x40, F10: 0x44 };
const toMission = [
  { label: "BEGIN MISSION", phase: "mainMenu", after: 2, events: click(260, 176) },
  { label: "map BRIEF", phase: "frame", screen: "map", after: 5, events: click(60, 360) },
  { label: "brief ACCEPT", phase: "frame", screen: "brief", after: 5, events: click(80, 360) },
  { label: "team ACCEPT", phase: "frame", screen: "team", after: 5, events: click(70, 360) },
];
const title = { label: "title click", phase: "title", after: 3, events: click(320, 100) };
const scenarios = [
  { name: "main menu QUIT key", run: (id) => [title, { label: "quit key", phase: "mainMenu", after: 2, events: tap(id === "dd" ? F.F6 : F.F5) }] },
  { name: "main menu RESTART key, then QUIT", restart: true,
    run: (id) => [title, { label: "restart key", phase: "mainMenu", after: 2, events: tap(id === "dd" ? F.F5 : F.F4) },
      { label: "quit key", phase: "mainMenu", after: 3, events: tap(id === "dd" ? F.F6 : F.F5) }] },
  { name: "F10 held in the main menu", run: () => [title, { label: "F10 down", phase: "mainMenu", after: 2, events: [{ key: F.F10 }] }] },
  { name: "F10 held entering the world map", run: () => [title, { label: "BEGIN MISSION + F10 down", phase: "mainMenu", after: 2, events: [...click(260, 176), { key: F.F10 }] }] },
  { name: "F10 held in a mission (first mission: title again)", mission: true,
    run: () => [title, ...toMission, { label: "F10 down", phase: "pass", after: 10, events: [{ key: F.F10 }] }, { ...title, label: "title click again" }] },
  // ESC abort -> debrief ENTER -> world map -> second mission; [0x2095C0] = 1 then, so the F10
  // re-entry goes through mscrenup to the debrief entry, whose loop top quits.
  { name: "F10 held in a later mission (re-entry to the debrief)", mission: true,
    run: () => [title, ...toMission, { label: "ESC tap", phase: "pass", after: 20, events: tap(0x01) },
      { label: "debrief ENTER", phase: "debrief", after: 3, events: tap(0x1c) },
      ...toMission.slice(1), { label: "F10 down", phase: "pass", after: 10, events: [{ key: F.F10 }] }] },
];

let failures = 0;
for (const [id, data] of Object.entries(builds)) {
  for (const sc of scenarios) {
    const input = new ScriptedInput(sc.run(id));
    const game = new Game({ ...data, env: new DefaultEnv(), input });
    let end = null, restartSeen = false, passSeen = false;
    for (let steps = 0; steps < 20000; steps++) {
      let r;
      try { r = game.step(); } catch (e) { end = (asUnported(e) ? "UNPORTED " : "ERROR ") + e.message; break; }
      if (game.phase === "pass") passSeen = true;
      if (sc.restart && input.fired.some((f) => f.label === "restart key") && game.phase === "mainMenu" && game.menuEntered) restartSeen = true;
      if (r?.quit) { end = "quit"; break; }
    }
    const dd20cb94 = id === "dd" && sc.restart ? game.m.view.getUint32(game.m.offset(game.m.dg.d20cb94, 4), true) : null;
    const ok = end === "quit" && game.phase === "quit" && input.actions.length === 0 && (!sc.restart || restartSeen) && (!sc.mission || passSeen)
      && (dd20cb94 === null || dd20cb94 === 2);
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${id} ${sc.name}: end ${end ?? "step limit"}; phase ${game.phase}; syncs ...${game.syncLog.slice(-4).join(" ")}` +
      `${input.actions.length ? `; actions left: ${input.actions.map((a) => a.label).join(", ")}` : ""}${dd20cb94 !== null ? `; [0x20CB94] = ${dd20cb94}` : ""}`);
  }
}
if (failures) { console.log(`${failures} scenario(s) failed`); process.exit(1); }
console.log("all quit/restart/F10 scenarios ended as expected");
