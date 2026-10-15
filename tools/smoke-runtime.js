// [WF] Headless smoke run of src/game/runtime.js with NO recording:
// default environment (defaults.js), scripted clicks, idle audio (status 3),
// rendering on. Reports how far the game gets.
//   node tools/smoke.mjs [--image game/CD/Syndicate.bin] [--exe game/exe/MAIN.EXE]
//        [--passes 120] [--abort] [--png out-dir]
// --game DATADISK --abort --min-passes 200 (npm run test:runtime): the American Revolt build
// from the CD (DATADISK/MAIN.EXE, DefaultEnv's DD set from defaults-dd.js), 200 passes, ESC,
// debrief, map; exits 1 on any Unported, render error, unfired action or a shorter run.
// --game DATADISK --win --min-passes 50: the same with the objective poke, a won mission, SPACE,
// the won campaign (sound-1 reload, outcome FLIC) and the debrief.
// Script: title click -> BEGIN MISSION -> BRIEF -> ACCEPT (brief) -> ACCEPT
// (team) -> mission passes with one ground click; --abort then presses ESC,
// and ENTER on the debrief (ACCEPT -> world map).
// --tour (drafts/integrate2): a scripted visit of every front-end screen
// through Game.step() only: main menu, RESTART, CONFIGURE (cheat names typed
// into the text fields), LOAD/SAVE (save to slot 2, load it back; in-memory
// saves), world map with the tax arrows, brief, team in all modes (EQUIP buy,
// MODS buy, TEAM/cryo via F2), RESEARCH (state 11) and back, ACCEPT, the
// mission, ESC abort, the debrief (rendered), ENTER -> world map. PNG after
// every screen change and after the actions marked shot. Not a conformance
// check: none of these screens has a recording yet ([WF]).
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { Disc } from "../src/disc.js";
import { encodePng } from "./lib/png.js";
import { Game, loadGameData, asUnported } from "../src/game/runtime.js";
import { DefaultEnv, ScriptedInput, QueueInput, click, move, rightDown, rightUp } from "../src/game/providers.js";
import { typeKeys, memorySaves } from "../src/engine/frontend/menus.js";

const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : f; };
const imagePath = opt("--image", "game/CD/Syndicate.bin");
// --game DATADISK: the American Revolt game directory of the CD (DATADISK/MAIN.EXE, DATADISK/DATA),
// as the browser's game choice; default SYNDICAT with game/exe/MAIN.EXE.
const gameDir = opt("--game", null);
const exePath = opt("--exe", gameDir ? null : "game/exe/MAIN.EXE");
const maxPasses = Number(opt("--passes", "120"));
const minPasses = Number(opt("--min-passes", "0")); // --abort: passes played before the ESC tap, and a pass/fail check (exit code)
const pngDir = opt("--png", null);
// --win: test-input poke (as game/traces/dd-win1/poke.json): after --min-passes passes the dword at
// objective record 0 (g.x233e6a) is set to 1 (done), so the objective check reaches the mission-won
// routine; then SPACE ends the mission, the won campaign and debrief run, ENTER -> world map.
const win = args.includes("--win");
const abort = args.includes("--abort") || win;
const tour = args.includes("--tour");
const recover = args.includes("--recover"); // browser mode: roll back an iteration that hits an unported path
const quitTry = args.includes("--quit"); // tour: F5 (QUIT) on the main menu first; the run ends in phase "quit"

// --tour input: like ScriptedInput, but an action fires only once the queue of
// the previous one is drained and `after` segments passed in its phase/screen
// (counted from entering it or from the previous action), so key taps and
// clicks never share an iteration by accident. Optional poke(game) runs right
// before the events are queued (labelled POKE in the report).
class TourInput extends QueueInput {
  constructor(actions) { super(); this.actions = [...actions]; this.where = null; this.since = 0; this.fired = []; this.pokes = []; }
  segment(kind, game, info) {
    const where = `${game.phase}/${game.screen ?? ""}`;
    if (where !== this.where) { this.where = where; this.since = 0; }
    this.since = this.queue.length ? 0 : this.since + 1; // `after` counts from the moment the previous events were all handed out
    const a = this.actions[0];
    if (a && this.queue.length === 0 && a.phase === game.phase && (a.screen === undefined || a.screen === game.screen) && this.since > Math.max(a.after ?? 0, this.hold ?? 0)) {
      this.actions.shift();
      this.since = 0;
      this.fired.push({ where, segment: this.since, label: a.label, shot: a.shot });
      if (a.poke) this.pokes.push(`${a.label}: ${a.poke(game)}`);
      for (const e of a.events) this.push(e);
      this.hold = a.shot ? 6 : 0; // leave room for the PNG of this action before the next one fires
    }
    return super.segment(kind, game, info);
  }
}
const tap = (sc) => [{ key: sc }, { key: sc | 0x80 }];
const u32m = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const TOUR = [
  { label: "title click", phase: "title", after: 3, events: click(320, 100) },
  { label: "main menu hover BEGIN MISSION", phase: "mainMenu", after: 3, events: [move(300, 0xae)], shot: true },
  ...(quitTry ? [{ label: "F5 QUIT (ends the run in phase quit)", phase: "mainMenu", after: 1, events: tap(0x3f) }] : []),
  { label: "F4 RESTART", phase: "mainMenu", after: 1, events: tap(0x3e) },
  { label: "F1 CONFIGURE", phase: "mainMenu", after: 3, events: tap(0x3b) },
  { label: "configure: COMPANY NAME", phase: "configure", after: 3, events: click(400, 0x62) },
  { label: "configure: type ROB A BANK", phase: "configure", after: 1, events: typeKeys("ROB A BANK"), shot: true },
  { label: "configure: ENTER (company)", phase: "configure", after: 1, events: tap(0x1c) },
  { label: "configure: YOUR NAME", phase: "configure", after: 1, events: click(400, 0x7a) },
  { label: "configure: type NUK THEM", phase: "configure", after: 1, events: typeKeys("NUK THEM"), shot: true },
  { label: "configure: ENTER (name)", phase: "configure", after: 1, events: tap(0x1c), shot: true },
  { label: "configure: ACCEPT", phase: "configure", after: 2, events: click(0x50, 0x166) },
  { label: "F3 LOAD/SAVE", phase: "mainMenu", after: 3, events: tap(0x3d) },
  { label: "load/save: slot 2", phase: "loadSave", after: 3, events: click(300, 160), shot: true },
  { label: "load/save: DEL x5", phase: "loadSave", after: 1, events: [...tap(0x53), ...tap(0x53), ...tap(0x53), ...tap(0x53), ...tap(0x53)] },
  { label: "load/save: type MY GAME", phase: "loadSave", after: 1, events: typeKeys("MY GAME"), shot: true },
  { label: "load/save: SAVE", phase: "loadSave", after: 1, events: click(200, 360) },
  { label: "F3 LOAD/SAVE again", phase: "mainMenu", after: 3, events: tap(0x3d) },
  { label: "load/save: slot 2 (saved name)", phase: "loadSave", after: 3, events: click(300, 160), shot: true },
  { label: "load/save: LOAD", phase: "loadSave", after: 1, events: click(90, 360) },
  { label: "BEGIN MISSION", phase: "mainMenu", after: 3, events: click(260, 176) },
  { label: "map: POKE owner of the selected country = player (tax gate)", phase: "frame", screen: "map", after: 5, events: [move(400, 351)],
    poke: (g) => { const m = g.m, a = 0x2093cc + 10 * m.u8(0x209060) + 2; g.tourOwner = [a, m.u8(a)]; m.setU8(a, m.u16(0x214b46)); return `0x${a.toString(16)} ${g.tourOwner[1]} -> ${m.u8(a)}`; } },
  { label: "map: tax -1 (left click)", phase: "frame", screen: "map", after: 1, events: click(379, 351), shot: true },
  { label: "map: tax +10 (right click)", phase: "frame", screen: "map", after: 1, events: [move(441, 351), rightDown(441, 351), rightUp(441, 351)], shot: true },
  { label: "map: POKE owner restored", phase: "frame", screen: "map", after: 1, events: [move(60, 360)],
    poke: (g) => { const [a, v] = g.tourOwner; g.tourTax = g.m.u8(a + 2); g.m.setU8(a, v); return `0x${a.toString(16)} -> ${v}; pending tax +4 = ${g.tourTax}`; } },
  { label: "map: BRIEF", phase: "frame", screen: "map", after: 1, events: click(60, 360) },
  { label: "brief: ACCEPT", phase: "frame", screen: "brief", after: 5, events: click(80, 360) },
  { label: "team: EQUIP list row 0", phase: "frame", screen: "team", after: 5, events: click(560, 0x76), shot: true },
  { label: "team: BUY", phase: "frame", screen: "team", after: 1, events: click(560, 330), shot: true },
  { label: "team: MODS", phase: "frame", screen: "team", after: 1, events: click(80, 303), shot: true },
  { label: "team: mods row 0", phase: "frame", screen: "team", after: 1, events: click(560, 0x76) },
  { label: "team: BUY mod", phase: "frame", screen: "team", after: 1, events: click(560, 330), shot: true },
  { label: "team: F2 TEAM (cryo)", phase: "frame", screen: "team", after: 1, events: tap(0x3c), shot: true },
  { label: "team: EQUIP", phase: "frame", screen: "team", after: 2, events: click(80, 331) },
  { label: "team: RESEARCH", phase: "frame", screen: "team", after: 2, events: click(80, 247) },
  { label: "research: equip row 1", phase: "frame", screen: "research", after: 5, events: click(60, 104), shot: true },
  { label: "research: RESEARCH", phase: "frame", screen: "research", after: 1, events: click(60, 0xa8), shot: true },
  { label: "research: FUNDING+", phase: "frame", screen: "research", after: 1, events: click(60, 0xdf), shot: true },
  { label: "research: ACCEPT", phase: "frame", screen: "research", after: 20, events: click(60, 0x167) },
  { label: "team: ACCEPT", phase: "frame", screen: "team", after: 5, events: click(70, 360) },
  { label: "mission: ground click", phase: "pass", after: 10, events: click(400, 220) },
  { label: "mission: ESC tap", phase: "pass", after: 20, events: tap(0x01) },
  { label: "debrief: hover ACCEPT", phase: "debrief", after: 3, events: [move(80, 360)], shot: true },
  { label: "debrief: ENTER", phase: "debrief", after: 2, events: tap(0x1c) },
];

const disc = new Disc(new Uint8Array(await readFile(imagePath)));
const exeBytes = exePath ? new Uint8Array(await readFile(exePath)) : await disc.raw(`${gameDir}/MAIN.EXE`);
const data = await loadGameData({ exe: exeBytes, disc, ...(gameDir ? { root: `${gameDir}/DATA` } : {}) });
const actions = [
  { label: "title click", phase: "title", after: 3, events: click(320, 100) },
  { label: "BEGIN MISSION", phase: "mainMenu", after: 2, events: click(260, 176) },
  { label: "map BRIEF", phase: "frame", screen: "map", after: 5, events: click(60, 360) },
  { label: "brief ACCEPT", phase: "frame", screen: "brief", after: 5, events: click(80, 360) },
  { label: "team ACCEPT", phase: "frame", screen: "team", after: 5, events: click(70, 360) },
  { label: "ground click", phase: "pass", after: 10, events: click(400, 220) },
];
if (win) actions.push(
  { label: "SPACE tap", phase: "pass", after: minPasses + 20, events: [{ key: 0x39 }, { key: 0xb9 }] },
  { label: "debrief ENTER", phase: "debrief", after: 3, events: [{ key: 0x1c }, { key: 0x9c }] },
);
else if (abort) actions.push(
  { label: "ESC tap", phase: "pass", after: Math.max(60, minPasses), events: [{ key: 0x01 }, { key: 0x81 }] }, // QueueInput holds it for one pass
  { label: "debrief ENTER", phase: "debrief", after: 3, events: [{ key: 0x1c }, { key: 0x9c }] },
);
const input = tour ? new TourInput(TOUR) : new ScriptedInput(actions);
const saves = memorySaves();
const game = new Game({ ...data, env: new DefaultEnv(), input, render: true, saves, recover });
const facts = []; // tour: values read at chosen points (consistency, not conformance)

const seen = [];
let last = null, needShot = null, end = null, steps = 0, waits = { ticks72: 0, hundredths: 0, free: 0 };
let firedSeen = 0, actionShot = null;
const shots = [];
const shot = async (tag) => {
  if (!pngDir) return;
  const d = game.display();
  const rgb = new Uint8Array(d.width * d.height * 3);
  const pal = d.rgb ?? Uint8Array.from(d.dac6, (v) => Math.trunc(((v & 63) * 255 + 31) / 63));
  for (let i = 0; i < d.pixels.length; i++) rgb.set(pal.subarray(3 * d.pixels[i], 3 * d.pixels[i] + 3), 3 * i);
  await mkdir(pngDir, { recursive: true });
  await writeFile(`${pngDir}/${String(shots.length).padStart(2, "0")}-${tag}.png`, encodePng(d.width, d.height, rgb));
  shots.push(tag);
};
for (; steps < 20000; steps++) {
  let r;
  try { r = game.step(); if (r?.quit) { end = "quit (phase quit)"; break; } } catch (e) { end = (asUnported(e) ? "UNPORTED: " : "ERROR: ") + e.message + (asUnported(e) ? "" : `\n${e.stack}`); break; }
  if (r.ticks72 !== undefined) waits.ticks72++; else if (r.hundredths !== undefined) waits.hundredths++; else waits.free++;
  const where = `${game.phase}${game.screen ? "/" + game.screen : ""}${game.phase === "enter" ? "(" + game.state + ")" : ""}`;
  if (where !== last) { seen.push(where); last = where; needShot = where; }
  if (needShot && !game.flicQueue.length && r.hundredths === undefined && game.syncLog.length > 2) { await shot(needShot.replace(/[/()]/g, "_")); needShot = null; }
  if (tour) {
    if (input.fired.length > firedSeen) {
      const f = input.fired[firedSeen++];
      if (f.shot) actionShot = { label: f.label, wait: 3 };
      onFired(f.label);
    }
    if (actionShot && !input.queue.length && !game.flicQueue.length && r.hundredths === undefined && --actionShot.wait <= 0) {
      await shot(actionShot.label.replace(/[^A-Za-z0-9+-]+/g, "_"));
      actionShot = null;
    }
    if (game.phase === "frame" && game.screen === "map" && game.missionStarts > 0 && !game.flicQueue.length && game.frameNo > 3) {
      await shot("map-after-debrief");
      end = "back on the world map after the debrief";
      break;
    }
  }
  if (game.phase === "pass" && game.passes === 30) await shot("pass30");
  if (win && game.phase === "pass" && game.passes === minPasses && !game.winPoked) { // test input, not engine logic
    game.winPoked = true;
    const m = game.m;
    m.setU16(m.g.x233e6a, 1); m.setU16(m.g.x233e6a + 2, 0);
  }
  if (win && game.m && game.phase === "pass" && (game.m.u8(game.m.g.x214b2c) & 2)) game.wonSeen = true;
  if (game.passes >= maxPasses && !abort) { end = `stopped after ${game.passes} passes (limit)`; break; }
  if (abort && game.phase === "frame" && game.screen === "map" && game.missionStarts > 0) { end = "back on the world map after the debrief"; break; }
}
function onFired(label) { // tour: consistency facts at a few points (read before the action's events are consumed)
  const m = game.m, rec = 0x2124cc + 0x417 * m.i16(0x214b46);
  const str = (a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0 && s.length < 24; a++) s += String.fromCharCode(c); return s; };
  if (label === "F3 LOAD/SAVE") facts.push(`after CONFIGURE: company "${str(rec + 0x23)}", name "${str(rec + 0x11)}", money ${u32m(m, rec)}, cheat flags NUK THEM ${m.u8(0x2093ca)} ROB A BANK ${m.u8(0x214b73)}`);
  if (label === "F3 LOAD/SAVE again") { const f = saves.map.get(2); facts.push(`after SAVE: slot 2 file ${f ? f.length : "missing"} bytes, name "${f ? String.fromCharCode(...f.subarray(0, 7)) : ""}", money now ${u32m(m, rec)}`); }
  if (label === "BEGIN MISSION") facts.push(`after LOAD: money ${u32m(m, rec)}, company "${str(rec + 0x23)}"`);
  if (label === "map: BRIEF") facts.push(`map tax arrows: pending tax ${game.tourTax}`);
  if (label === "team: RESEARCH") { const a = 0x2125e9 + 0x417 * m.i16(0x214b46) + 40 * m.u8(0x214ad4); facts.push(`team: box-0 agent slots ${Array.from({ length: 4 }, (_, k) => m.u16(a + 0xa + 4 * k)).join(",")}, mods 0x${m.u16(a + 3).toString(16)}, money ${u32m(m, rec)}`); }
  if (label === "team: ACCEPT") facts.push(`research: 0x2095C4 ${m.u8(0x2095c4)} kind ${m.u8(0x2095c5)} item ${m.u8(0x2095c6)} funding ${m.view.getInt32(m.offset(0x2095c7, 4), true)}`);
}
const syncs = [];
for (const s of game.syncLog) if (syncs.at(-1)?.name === s) syncs.at(-1).n++; else syncs.push({ name: s, n: 1 });
console.log(`steps ${steps}; mission passes ${game.passes}; mission starts ${game.missionStarts}`);
console.log(`phases: ${seen.join(" -> ")}`);
console.log(`syncs: ${syncs.map((s) => (s.n > 1 ? `${s.name}x${s.n}` : s.name)).join(" ")}`);
console.log(`scripted actions fired: ${input.fired.map((f) => tour ? f.label : `${f.label}@${f.where}#${f.segment}`).join(", ")}; left: ${input.actions.map((a) => a.label).join(", ") || "none"}`);
if (tour) {
  for (const p of input.pokes) console.log(`POKE ${p}`);
  for (const f of facts) console.log(`fact: ${f}`);
  const reached = new Set(seen.map((w) => w.replace(/\(.*\)/, "")));
  const want = ["mainMenu", "configure", "loadSave", "frame/map", "frame/brief", "frame/team", "frame/research", "pass", "debrief"];
  console.log(`screens reached: ${want.map((w) => `${w} ${reached.has(w) ? "yes" : "NO"}`).join(", ")}`);
}
console.log(`Unported: ${end && /^UNPORTED/.test(end) ? end : "none"}${game.unported.length ? ` (+${game.unported.length} recovered: ${game.unported.map((u) => u.error.message).join("; ")})` : ""}`);
console.log(`waits: ${JSON.stringify(waits)}; render error: ${game.renderError ?? "none"}`);
console.log(`end: ${end ?? "step limit"}`);
if (pngDir) console.log(`screenshots in ${pngDir}: ${shots.join(", ")}`);
// Pass/fail (with --min-passes): no Unported, at least that many passes, every scripted action fired,
// and with --abort back on the world map after the debrief.
if (minPasses) {
  const ok = !(end && /^(UNPORTED|ERROR)/.test(end)) && game.passes >= minPasses && input.actions.length === 0 && !game.renderError
    && (!abort || end === "back on the world map after the debrief") && (!win || game.wonSeen === true);
  console.log(ok ? "SMOKE OK" : "SMOKE FAILED");
  process.exit(ok ? 0 : 1);
}
