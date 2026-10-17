// Headless dry run of an oracle-trace --input-module (e.g. tools/inputs/aim-fire.js) against the port:
// boots to a country's mission like record-mission.mjs (roster file restored on the map screen, the
// country selected by poke, BRIEF/ACCEPT/ACCEPT), then at every pass calls the module with the port's
// data region and feeds its DOSBox events back as mouse input. Used to choose missions/seeds before
// spending live recording time; with COVERAGE=<file> it records which jump-table cases ran.
//   node tools/aim-headless.js <country> <passes> <module.js|-> [--roster file] [--seed n] [--poke poke.js] [--build dd]
import { readFileSync, writeFileSync } from "node:fs";
import { Disc } from "../src/disc.js";
import { Game, loadGameData } from "../src/game/runtime.js";
import { DefaultEnv, ScriptedInput, click } from "../src/game/providers.js";
const args = process.argv.slice(2);
const opt = (k) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : null; };
const rosterFile = opt("--roster"), seed = opt("--seed"), pokePath = opt("--poke"), buildId = opt("--build") ?? "base";
if (seed) process.env.AIM_SEED = seed;
const [country, passes, modPath] = args;
if (process.env.COVERAGE) {
  globalThis.__exeCoverage = new Map([["base", new Set()], ["dd", new Set()]]);
  process.on("exit", () => writeFileSync(process.env.COVERAGE, JSON.stringify(Object.fromEntries([...globalThis.__exeCoverage].map(([k, v]) => [k, [...v]])))));
}
const pokeMod = pokePath ? (await import(new URL(pokePath, `file://${process.cwd()}/`).href)).default : null;
const mod = modPath === "-" ? () => null : (await import(new URL(modPath, `file://${process.cwd()}/`).href)).default;
const disc = new Disc(new Uint8Array(readFileSync("game/CD/Syndicate.bin")));
const data = buildId === "dd" // American Revolt: the DATADISK MAIN.EXE (as check-runtime) and its data root
  ? await loadGameData({ exe: new Uint8Array(readFileSync("game/exe/builds/DATADISK_MAIN.EXE")), disc, root: "DATADISK/DATA" })
  : await loadGameData({ exe: await disc.raw("SYNDICAT/MAIN.EXE"), disc, root: "SYNDICAT/DATA" });
const input = new ScriptedInput([
  { phase: "title", after: 3, events: click(320, 100) }, { phase: "mainMenu", after: 2, events: click(260, 176) },
  { phase: "frame", screen: "map", after: 5, events: click(60, 360) }, { phase: "frame", screen: "brief", after: 5, events: click(80, 360) },
  { phase: "frame", screen: "team", after: 5, events: click(70, 360) }]);
const g = new Game({ ...data, env: new DefaultEnv(), input, render: false });
let poked = false;
while (g.phase !== "pass") {
  if (!poked && g.phase === "frame" && g.screen === "map") {
    const m = g.m;
    if (rosterFile) {
      const r = JSON.parse(readFileSync(rosterFile, "utf8"));
      m.bytes.set(Buffer.from(r.record, "base64"), m.g.x2124cc + r.player * m.build.player.stride - m.g.x204030);
      m.bytes.set(r.boxes, m.g.x214ad4 - m.g.x204030);
    }
    m.setU8(m.g.x2093ca, 1); m.setU8(m.g.x209060, Number(country)); poked = true;
  }
  g.step();
}
const m = g.m;
let x = 0, y = 0, buttons = 0, later = [];
const BIT = { left: [1, 2, 4], right: [2, 8, 16] };
let actions = 0;
let p = 0;
for (; p < Number(passes) && g.phase === "pass"; p++) {
  for (const e of later) input.push(e);
  later = [];
  const ev = mod(p, m.bytes, { base: m.g.x204030, build: m.build }) ?? [];
  if (ev.length) actions++;
  for (const e of ev) {
    if (e.key) continue; // keys are not fed in the dry run (live runs record them)
    if (e.type === "mouse_move") { x = e.x_abs; y = e.y_abs; input.push({ mask: 1, buttons, x, y }); continue; }
    const [bit, down, up] = BIT[e.button];
    buttons = e.pressed ? buttons | bit : buttons & ~bit;
    const q = { mask: e.pressed ? down : up, buttons, x, y };
    if (e.delay_ms) later.push(q); else input.push(q); // a release delayed within the batch: next pass
  }
  for (const w of (pokeMod && pokeMod(p, m.bytes, { base: m.g.x204030, build: m.build })) ?? []) m.bytes.set(w.bytes, w.address - m.g.x204030); // oracle-trace --poke
  g.step();
}
console.log(`country ${country}: mission ${m.u16(m.g.x214b5e)}, ${actions} actions over ${p} passes, phase ${g.phase}`);
