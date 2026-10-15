// Interactive coverage explorer (not a conformance check): like explore-missions.js, but during the
// mission it feeds seeded random player input every few passes — mouse moves, left/right clicks over
// the world view and the panel (agent boxes, weapon slots, IPA bars, scanner), number keys and a few
// command keys — and reports the first Unported (or error) per country. Unported paths found here are
// candidates for static porting; nothing here proves conformance.
//   node tools/fuzz-missions.js [--game SYNDICAT|DATADISK] [--passes 400] [--from 0] [--to 49] [--seed 1] [--every 3]
import { readFile } from "node:fs/promises";
import { Disc } from "../src/disc.js";
import { Game, loadGameData, asUnported } from "../src/game/runtime.js";
import { DefaultEnv, ScriptedInput, click } from "../src/game/providers.js";
const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : f; };
const gameDir = opt("--game", "SYNDICAT"), passes = Number(opt("--passes", 400)), from = Number(opt("--from", 0)), to = Number(opt("--to", 49));
const seed0 = Number(opt("--seed", 1)), every = Number(opt("--every", 3));
// COVERAGE=<file>: record the MAIN.EXE bytes read (jump-table cases), as replay-pass.js does.
import { writeFileSync } from "node:fs";
if (process.env.COVERAGE) {
  globalThis.__exeCoverage = new Map([["base", new Set()], ["dd", new Set()]]);
  process.on("exit", () => writeFileSync(process.env.COVERAGE, JSON.stringify(Object.fromEntries([...globalThis.__exeCoverage].map(([k, v]) => [k, [...v]])))));
}
const disc = new Disc(new Uint8Array(await readFile("game/CD/Syndicate.bin")));
const data = await loadGameData({ exe: await disc.raw(`${gameDir}/MAIN.EXE`), disc, root: `${gameDir}/DATA` });

class FuzzInput extends ScriptedInput {
  constructor(actions, seed) { super(actions); this.s = seed >>> 0 || 1; this.n = 0; }
  rnd(k) { this.s = (Math.imul(this.s, 1103515245) + 12345) >>> 0; return (this.s >>> 8) % k; }
  segment(kind, game, info) {
    const a = this.actions[0];
    if (a?.poke && a.phase === game.phase && (a.screen === undefined || a.screen === game.screen) && this.count + 1 > (a.after ?? 0)) a.poke(game);
    if (game.phase === "pass" && this.actions.length === 0 && (++this.n % every) === 0) return { events: this.random() };
    return super.segment(kind, game, info);
  }
  random() {
    const r = this.rnd(100);
    // driver coordinates 0..639 x 0..399; the panel is x < 128
    const x = r < 35 ? this.rnd(128) : 128 + this.rnd(512), y = this.rnd(400);
    if (r < 70) { const right = this.rnd(3) === 0; return [{ mask: 1, buttons: 0, x, y }, { mask: right ? 8 : 2, buttons: right ? 2 : 1, x, y }, { mask: right ? 16 : 4, buttons: 0, x, y }]; }
    if (r < 85) return [{ mask: 1, buttons: 0, x, y }];
    const keys = [0x02, 0x03, 0x04, 0x05, 0x06, 0x0b, 0x1e /*A*/, 0x2e /*C*/, 0x10 /*Q*/, 0x14 /*T*/, 0x39 /*space*/, 0x48, 0x50, 0x4b, 0x4d];
    const k = keys[this.rnd(keys.length)];
    return [{ key: k }, { key: k | 0x80 }];
  }
}
const groups = new Map();
for (let c = from; c <= to; c++) {
  const input = new FuzzInput([
    { label: "title click", phase: "title", after: 3, events: click(320, 100) },
    { label: "BEGIN MISSION", phase: "mainMenu", after: 2, events: click(260, 176) },
    { label: "map BRIEF", phase: "frame", screen: "map", after: 5, events: click(60, 360),
      poke: (g) => { g.m.setU8(g.m.g.x2093ca, 1); g.m.setU8(g.m.g.x209060, c); } },
    { label: "brief ACCEPT", phase: "frame", screen: "brief", after: 5, events: click(80, 360) },
    { label: "team ACCEPT", phase: "frame", screen: "team", after: 5, events: click(70, 360) },
  ], seed0 * 1000 + c);
  const game = new Game({ ...data, env: new DefaultEnv(), input, render: false });
  let end = null;
  for (let steps = 0; steps < 400000; steps++) {
    try { game.step(); } catch (e) { end = asUnported(e) ? `UNPORTED ${e.message}` : `ERROR ${e.message}`; break; }
    if (game.phase === "pass" && game.passes >= passes) { end = `ok ${passes} passes`; break; }
    if (game.missionStarts > 0 && game.phase !== "pass") { end = `left the mission (${game.phase})`; break; }
  }
  const at = game.phase === "pass" ? `pass ${game.passes}` : `${game.phase}/${game.screen ?? ""}`;
  console.log(`country ${c}: ${end ?? "step limit"} (at ${at})`);
  const key = (end ?? "step limit").slice(0, 110);
  groups.set(key, [...(groups.get(key) ?? []), c]);
}
console.log("\nby outcome:");
for (const [k, v] of [...groups].sort((a, b) => b[1].length - a[1].length)) console.log(`${String(v.length).padStart(3)}  ${k}  [${v.join(",")}]`);
