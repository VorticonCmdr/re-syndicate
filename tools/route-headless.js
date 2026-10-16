// Test-input aid: a walking route for the team to a map object of given states, computed in the port
// (headless) over the original's own surface probe 0x1C6430 (walkable = a surface within one step,
// 0x80, of the current height, probing at z then z - 0x80). Writes waypoints (tile centres, every
// few tiles) for tools/pokes/hunt-object.js (HUNT_ROUTE=<file>). The route is only test input:
// the walking itself is the original's (orders 3 on each waypoint).
//   node tools/route-headless.js <country> <out.json> [--states 11,28] [--roster file] [--every 3]
import { readFileSync, writeFileSync } from "node:fs";
import { Disc } from "../src/disc.js";
import { Game, loadGameData } from "../src/game/runtime.js";
import { DefaultEnv, ScriptedInput, click } from "../src/game/providers.js";
import { Mem as PedMem, probe1C6430 } from "../src/engine/sim/peds.js";
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const states = new Set(opt("--states", "11,28").split(",").map(Number));
const rosterFile = opt("--roster", null), every = Number(opt("--every", "3"));
const [country, out] = args;
const disc = new Disc(new Uint8Array(readFileSync("game/CD/Syndicate.bin")));
const data = await loadGameData({ exe: await disc.raw("SYNDICAT/MAIN.EXE"), disc, root: "SYNDICAT/DATA" });
const input = new ScriptedInput([{ phase: "title", after: 3, events: click(320, 100) }, { phase: "mainMenu", after: 2, events: click(260, 176) },
  { phase: "frame", screen: "map", after: 5, events: click(60, 360) }, { phase: "frame", screen: "brief", after: 5, events: click(80, 360) },
  { phase: "frame", screen: "team", after: 5, events: click(70, 360) }]);
const g = new Game({ ...data, env: new DefaultEnv(), input, render: false });
let poked = false;
while (g.phase !== "pass") {
  if (!poked && g.phase === "frame" && g.screen === "map") {
    const m = g.m;
    if (rosterFile) { const r = JSON.parse(readFileSync(rosterFile, "utf8")); m.bytes.set(Buffer.from(r.record, "base64"), m.g.x2124cc + r.player * m.build.player.stride - m.g.x204030); m.bytes.set(r.boxes, m.g.x214ad4 - m.g.x204030); }
    m.setU8(m.g.x2093ca, 1); m.setU8(m.g.x209060, Number(country)); poked = true;
  }
  g.step();
}
const m = g.m, mem = new PedMem(m.level);
const ctx = { ...g.ctx.peds, map: g.ctx.mapFor(m.level.u16(113960)), data: { g: m.g, build: m.build, u8: (a) => m.u8(a) } };
const surface = (x, y, z) => { for (const zz of [z, z - 0x80]) { if (zz < 0) continue; const s = probe1C6430(mem, ctx, x, y, zz); if (s) return s; } return 0; };
const agent = m.g.x220140, ax = m.i16(agent + 4), ay = m.i16(agent + 6), az = m.i16(agent + 8);
let target = null, best = Infinity;
for (let cell = 0; cell < 0x4000; cell++)
  for (let h = m.u16(m.g.x21813e + 2 * cell), k = 0; h && k < 64; h = m.u16(m.g.x22013e + h), k++) {
    const t = m.g.x22013e + h;
    if (m.u8(t + 0x18) !== 5 || !states.has(m.u8(t + 0x19))) continue;
    const d = Math.abs(m.i16(t + 4) - ax) + Math.abs(m.i16(t + 6) - ay);
    if (d < best) { best = d; target = { x: m.i16(t + 4), y: m.i16(t + 6), z: m.i16(t + 8), state: m.u8(t + 0x19) }; }
  }
if (!target) throw new Error("no target object of those states");
// BFS over tiles (x 0..127, y 0..95), state = tile + height
const key = (tx, ty) => ty * 128 + tx;
const start = [ax >> 8, ay >> 8], goal = [target.x >> 8, target.y >> 8];
const prev = new Map([[key(...start), null]]), zAt = new Map([[key(...start), az]]);
const q = [start];
let found = null;
while (q.length) {
  const [tx, ty] = q.shift();
  const z = zAt.get(key(tx, ty));
  if (Math.abs(tx - goal[0]) + Math.abs(ty - goal[1]) <= 2) { found = [tx, ty]; break; }
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = tx + dx, ny = ty + dy;
    if (nx < 1 || ny < 1 || nx > 126 || ny > 94 || prev.has(key(nx, ny))) continue;
    let s = 0;
    try { s = surface((nx << 8) + 0x80, (ny << 8) + 0x80, z); } catch { s = 0; }
    if (!s || Math.abs(s - z) > 0x80) continue;
    prev.set(key(nx, ny), [tx, ty]); zAt.set(key(nx, ny), s); q.push([nx, ny]);
  }
}
if (!found) { console.log(JSON.stringify({ country, target, start, reachable: prev.size, route: null })); process.exit(1); }
const path = [];
for (let p = found; p; p = prev.get(key(...p))) path.unshift(p);
const waypoints = path.filter((_, i) => i % every === 0 || i === path.length - 1).map(([tx, ty]) => ({ x: (tx << 8) + 0x80, y: (ty << 8) + 0x80, z: zAt.get(key(tx, ty)) }));
writeFileSync(out, JSON.stringify({ country: Number(country), target, waypoints }));
console.log(`country ${country}: target state ${target.state} at ${target.x},${target.y}; ${path.length} tiles, ${waypoints.length} waypoints (searched ${prev.size} tiles)`);
