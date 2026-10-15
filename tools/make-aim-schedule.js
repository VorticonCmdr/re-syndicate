// Aimed input schedule for live recordings: plays a country's mission headless in the port (NUK
// THEM, selection poke, BRIEF/ACCEPT/ACCEPT as record-mission.mjs does) and, every few passes, picks
// a live non-agent pedestrian on screen, selects a weapon slot now and then, and right-clicks on the
// pedestrian's screen position (inverse of the cursor mapping of 0x1C5ED0). The same events are fed
// to the port as it goes, so targets follow the simulated (= original, where the port is exact)
// positions. Output: an oracle-trace --input schedule keyed by mission pass.
//   node tools/make-aim-schedule.js <country> <seed> <passes> [--game SYNDICAT] > schedule.json
import { readFileSync } from "node:fs";
import { Disc } from "../src/disc.js";
import { Game, loadGameData } from "../src/game/runtime.js";
import { DefaultEnv, ScriptedInput, click } from "../src/game/providers.js";
const args = process.argv.slice(2);
const gi = args.indexOf("--game"); const gameDir = gi >= 0 ? args.splice(gi, 2)[1] : "SYNDICAT";
const [country = "19", seed = "1", passes = "300"] = args;
let s = Number(seed) >>> 0 || 1;
const rnd = (k) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % k; };
import { writeFileSync } from "node:fs";
if (process.env.COVERAGE) {
  globalThis.__exeCoverage = new Map([["base", new Set()], ["dd", new Set()]]);
  process.on("exit", () => writeFileSync(process.env.COVERAGE, JSON.stringify(Object.fromEntries([...globalThis.__exeCoverage].map(([k, v]) => [k, [...v]])))));
}
const disc = new Disc(new Uint8Array(readFileSync("game/CD/Syndicate.bin")));
const data = await loadGameData({ exe: await disc.raw(`${gameDir}/MAIN.EXE`), disc, root: `${gameDir}/DATA` });
const c = Number(country);
const input = new ScriptedInput([
  { phase: "title", after: 3, events: click(320, 100) }, { phase: "mainMenu", after: 2, events: click(260, 176) },
  { phase: "frame", screen: "map", after: 5, events: click(60, 360) }, { phase: "frame", screen: "brief", after: 5, events: click(80, 360) },
  { phase: "frame", screen: "team", after: 5, events: click(70, 360) }]);
const g = new Game({ ...data, env: new DefaultEnv(), input, render: false });
// selection as record-mission.mjs: poke before BRIEF
let poked = false;
while (g.phase !== "pass") { if (!poked && g.phase === "frame" && g.screen === "map") { g.m.setU8(g.m.g.x2093ca, 1); g.m.setU8(g.m.g.x209060, c); poked = true; } g.step(); }
const m = g.m, PED = 0x5c;
const out = {};
let pending = null;
for (let p = 0; p < Number(passes); p++) {
  const ev = [];
  if (pending && pending.at === p) { ev.push(pending.dos); input.push(pending.port); pending = null; }
  if (!pending && p >= 3 && p % 4 === 0 && p < Number(passes) - 4) {
    if (p === 4 || rnd(10) === 0) { // arm the first gun at the start, now and then the persuadertron; select a weapon slot of the selected agent (panel, two rows of four)
      const k = p === 4 ? 1 : rnd(2), x = 6 + k * 30, y = 212; // slot 0 persuadertron or slot 1 (first gun) of the start kit
      ev.push({ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "left", pressed: true }, { type: "mouse_button", button: "left", pressed: false, delay_ms: 60 });
      input.push({ mask: 1, buttons: 0, x, y }); input.push({ mask: 2, buttons: 1, x, y }); input.push({ mask: 4, buttons: 0, x, y });
    } else {
      const vx = m.i16(m.g.x218030), vy = m.i16(m.g.x218032);
      const end = m.view.getUint32(m.offset(m.g.x214b10, 4), true);
      const cands = [];
      for (let a = m.g.x220140 + 8 * PED; a < end; a += PED) { // skip the 8 agent records of player 0..1
        if (m.u8(a + 0x18) !== 1 || (m.u8(a + 0x0b) & 1)) continue;
        const A = (m.i16(a + 4) >> 3) - (vx << 4), B = (m.i16(a + 6) >> 3) - (vy << 4);
        const mx = 0x80 + A - B, my = ((A + B) >> 1) - (m.i16(a + 8) >> 4);
        if (mx >= 0x90 && mx < 0x270 && my >= 16 && my < 0x180) cands.push([mx, my]);
      }
      if (cands.length) {
        const [x, y] = cands[rnd(cands.length)];
        ev.push({ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "right", pressed: true });
        input.push({ mask: 1, buttons: 0, x, y }); input.push({ mask: 8, buttons: 2, x, y });
        const hold = 1 + rnd(3);
        pending = { at: p + hold, dos: { type: "mouse_button", button: "right", pressed: false }, port: { mask: 16, buttons: 0, x, y } };
      }
    }
  }
  if (ev.length) out[p] = ev;
  g.step(); // one mission pass (the port consumes the pushed events)
  if (g.phase !== "pass") break;
}
console.log(JSON.stringify(out));
