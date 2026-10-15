// Coverage explorer (not a conformance check): for each country 0..49, run the
// game headless with default environment values from boot to that country's
// mission, select it on the world map via POKEs (NUK THEM flag [0x2093CA] = 1,
// selection [0x209060] = country; test input, not organic), BRIEF, ACCEPT,
// ACCEPT, then N mission passes with no input, and report the first Unported.
//   node tools/explore-missions.js [--passes 300] [--from 0] [--to 49] [--game DATADISK]
import { readFile } from "node:fs/promises";
import { Disc } from "../src/disc.js";
import { Game, loadGameData, asUnported } from "../src/game/runtime.js";
import { DefaultEnv, ScriptedInput, click } from "../src/game/providers.js";

const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(n); return i >= 0 ? Number(args.splice(i, 2)[1]) : f; };
const passes = opt("--passes", 300), from = opt("--from", 0), to = opt("--to", 49);
// --game <dir>: SYNDICAT (default), SB16/SYNDICAT, DATADISK or SB16/DATADISK on the CD; MAIN.EXE and
// DATA/ come from that directory (as game.html does).
const gi = args.indexOf("--game");
const gameDir = gi >= 0 ? args.splice(gi, 2)[1] : "SYNDICAT";
const disc = new Disc(new Uint8Array(await readFile("game/CD/Syndicate.bin")));
const data = await loadGameData({ exe: await disc.raw(`${gameDir}/MAIN.EXE`), disc, root: `${gameDir}/DATA` });

class PokeInput extends ScriptedInput {
  segment(kind, game, info) {
    const a = this.actions[0];
    if (a?.poke && a.phase === game.phase && (a.screen === undefined || a.screen === game.screen) && this.count + 1 > (a.after ?? 0)) a.poke(game);
    return super.segment(kind, game, info);
  }
}
const groups = new Map();
for (let c = from; c <= to; c++) {
  const input = new PokeInput([
    { label: "title click", phase: "title", after: 3, events: click(320, 100) },
    { label: "BEGIN MISSION", phase: "mainMenu", after: 2, events: click(260, 176) },
    { label: "map BRIEF", phase: "frame", screen: "map", after: 5, events: click(60, 360),
      poke: (g) => { g.m.setU8(g.m.g.x2093ca, 1); g.m.setU8(g.m.g.x209060, c); } },
    { label: "brief ACCEPT", phase: "frame", screen: "brief", after: 5, events: click(80, 360) },
    { label: "team ACCEPT", phase: "frame", screen: "team", after: 5, events: click(70, 360) },
  ]);
  const game = new Game({ ...data, env: new DefaultEnv(), input, render: false });
  let end = null, mission = null;
  for (let steps = 0; steps < 200000; steps++) {
    try { game.step(); } catch (e) { end = asUnported(e) ? `UNPORTED ${e.message}` : `ERROR ${e.message}`; break; }
    if (game.phase === "pass" && mission === null) mission = game.m.u16(game.m.g.x214b5e);
    if (game.phase === "pass" && game.passes >= passes) { end = `ok ${passes} passes`; break; }
    if (game.phase === "frame" && game.screen === "map" && game.missionStarts > 0) { end = "back on map"; break; }
    if (game.phase === "debrief" && game.missionStarts > 0) { end = "mission ended, debrief reached (no input scripted there)"; break; } // drafts/ai4
  }
  const at = game.phase === "pass" ? `pass ${game.passes}` : `${game.phase}/${game.screen ?? ""}`;
  console.log(`country ${c} mission ${mission ?? game.m?.u16(game.m.g.x214b5e)}: ${end ?? "step limit"} (at ${at})`);
  const key = (end ?? "").replace(/ for player \d+/, "").slice(0, 90);
  groups.set(key, [...(groups.get(key) ?? []), c]);
}
console.log("\nby outcome:");
for (const [k, v] of [...groups].sort((a, b) => b[1].length - a[1].length)) console.log(`${String(v.length).padStart(3)}  ${k}  [${v.join(",")}]`);
