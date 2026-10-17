// Walk schedule for live recordings: plays a country's mission headless in the port (NUK THEM, selection
// poke, BRIEF/ACCEPT/ACCEPT as record-mission.mjs does) and every few passes left-clicks (walk order for
// the selected agent) on pedestrian <ped>'s screen position, or, while it is off screen, on the screen
// point nearest to it. The same events are fed to the port as it goes, so the clicks follow the simulated
// (= original, where the port is exact) positions. Stops after <passes> or a few passes after the mission
// status [0x214B2C] gets the won/lost bits. Output: an oracle-trace --input schedule keyed by mission pass;
// progress (ped state, status) goes to stderr.
//   node tools/make-walk-schedule.js <country> <ped> <passes> [--game SYNDICAT|DATADISK] [--every n] [--at x,y,z] > schedule.json
// --at: walk to these world coordinates instead of the ped (e.g. into a state-40 watch window); <ped> is still reported.
import { readFileSync } from "node:fs";
import { Disc } from "../src/disc.js";
import { Game, loadGameData } from "../src/game/runtime.js";
import { DefaultEnv, ScriptedInput, click } from "../src/game/providers.js";
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const gameDir = opt("--game", "SYNDICAT"), every = Number(opt("--every", 6)), at = opt("--at", null)?.split(",").map(Number);
const [country, pedIndex, passes] = args.map(Number);
const disc = new Disc(new Uint8Array(readFileSync("game/CD/Syndicate.bin")));
const data = await loadGameData({ exe: await disc.raw(`${gameDir}/MAIN.EXE`), disc, root: `${gameDir}/DATA` });
const input = new ScriptedInput([
  { phase: "title", after: 3, events: click(320, 100) }, { phase: "mainMenu", after: 2, events: click(260, 176) },
  { phase: "frame", screen: "map", after: 5, events: click(60, 360) }, { phase: "frame", screen: "brief", after: 5, events: click(80, 360) },
  { phase: "frame", screen: "team", after: 5, events: click(70, 360) }]);
const g = new Game({ ...data, env: new DefaultEnv(), input, render: false });
let poked = false;
while (g.phase !== "pass") { if (!poked && g.phase === "frame" && g.screen === "map") { g.m.setU8(g.m.g.x2093ca, 1); g.m.setU8(g.m.g.x209060, country); poked = true; } g.step(); }
const m = g.m, target = m.g.x220140 + 0x5c * pedIndex;
// WINDOW=x,y: dry-run counterpart of tools/pokes/watch-window.js (ped <ped>'s state-40 window moved to cell x,y)
// WINDOW=follow: every pass while the ped is in state 40, its window and height follow agent 0 (WATCH_FOLLOW in the poke)
const follow = () => { const a = m.g.x220140; if (m.u8(target + 0x19) !== 0x28) return; m.setU16(target + 0x2e, (m.i16(a + 4) >> 8) - 2); m.setU16(target + 0x30, (m.i16(a + 6) >> 8) - 3); m.setU16(target + 0x32, m.u16(a + 8)); };
if (process.env.WINDOW && process.env.WINDOW !== "follow") { const [wx, wy] = process.env.WINDOW.split(",").map(Number); m.setU16(target + 0x2e, wx); m.setU16(target + 0x30, wy); }
const out = {};
let endAt = Infinity;
for (let p = 0; p < passes && p < endAt; p++) {
  if (p >= 3 && p % every === 0 && endAt === Infinity) {
    const vx = m.i16(m.g.x218030), vy = m.i16(m.g.x218032);
    const [tx, ty, tz] = at ?? [m.i16(target + 4), m.i16(target + 6), m.i16(target + 8)];
    const A = (tx >> 3) - (vx << 4), B = (ty >> 3) - (vy << 4); // inverse of 0x1C5ED0 (make-aim-schedule.js)
    let x = 0x80 + A - B, y = ((A + B) >> 1) - (tz >> 4);
    x = Math.max(0x90, Math.min(0x26f, x)); y = Math.max(16, Math.min(0x17f, y)); // keep the click on the map view
    out[p] = [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "left", pressed: true }, { type: "mouse_button", button: "left", pressed: false, delay_ms: 60 }];
    input.push({ mask: 1, buttons: 0, x, y }); input.push({ mask: 2, buttons: 1, x, y }); input.push({ mask: 4, buttons: 0, x, y });
  }
  if (process.env.WINDOW === "follow") follow();
  g.step();
  if (g.phase !== "pass") { console.error(`pass ${p}: left the mission loop (${g.phase})`); break; }
  const st = m.u8(m.g.x214b2c);
  if (p % 25 === 0 || (st & 6 && endAt === Infinity)) console.error(`pass ${p}: ped ${pedIndex} state ${m.u8(target + 0x19)} at ${m.i16(target + 4) >> 8},${m.i16(target + 6) >> 8}; status ${st}; agents ${[0, 1, 2, 3].map((a) => `${m.i16(m.g.x220140 + 0x5c * a + 4) >> 8},${m.i16(m.g.x220140 + 0x5c * a + 6) >> 8}`).join(" ")}`);
  if (st & 6 && endAt === Infinity) endAt = p + 30;
}
console.log(JSON.stringify(out));
