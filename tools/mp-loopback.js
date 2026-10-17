// End-to-end American Revolt multiplayer without the oracle: n port games in one process, connected
// by the in-memory transport (src/game/net/hub.js), driven by scripted input through the multiplayer
// front end (title -> F4 -> team ACCEPT -> MULTI PLAYER level -> ACCEPT) into a network mission, then
// `passes` mission passes in lockstep (scripted walk orders on player 0). The original's own desync
// check (0x1DBA09..0x1DBA6B: a peer slot's +0x13 differs from mine) stops the run as Unported; at the
// end the level blocks of all games are compared.
//   node tools/mp-loopback.js [passes] [--players n] [--level k] [--session]
// --session: the live transport (src/game/net/session.js, star through the host) over in-memory
// links with asynchronous delivery, instead of the synchronous hub.
import { readFileSync } from "node:fs";
import { Disc } from "../src/disc.js";
import { Game, loadGameData } from "../src/game/runtime.js";
import { DefaultEnv, ScriptedInput, click } from "../src/game/providers.js";
import { Hub } from "../src/game/net/hub.js";
import { NetSession, linkPair } from "../src/game/net/session.js";
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? Number(args.splice(i, 2)[1]) : d; };
const n = opt("--players", 2), level = opt("--level", 1);
// --level2 k: the other players pick level k on their MULTI PLAYER screen (the mission comes from the
// host's record +0xB7 after the record exchange, DD 0x1DBDCE: every machine loads the host's level)
const level2 = opt("--level2", level);
const passes = Number(args[0] ?? 200);
const disc = new Disc(new Uint8Array(readFileSync("game/CD/Syndicate.bin")));
const data = await loadGameData({ exe: new Uint8Array(readFileSync("game/exe/builds/DATADISK_MAIN.EXE")), disc, root: "DATADISK/DATA" });
const useSession = args.includes("--session");
if (useSession) args.splice(args.indexOf("--session"), 1);
let endpoints;
if (useSession) {
  const host = new NetSession({ host: true });
  endpoints = [host];
  for (let i = 1; i < n; i++) { const [a, b] = linkPair(); const j = new NetSession({ host: false }); host.addJoiner(a); j.connect(b); endpoints.push(j); }
  await new Promise((r) => setTimeout(r, 10));
  host.start();
} else endpoints = new Hub(n).endpoints;
const key = (k) => [{ key: k }, { key: k | 0x80 }];
const games = endpoints.map((net, i) => {
  const input = new ScriptedInput([
    { phase: "title", after: 3, events: click(320, 100) },
    { phase: "mainMenu", after: 30, events: key(0x3e) }, // F4
    { phase: "frame", screen: "team", after: 10, events: click(70, 360) }, // ACCEPT
    { phase: "multi", after: 10, events: click(300, 111 + 24 * ((i === 0 ? level : level2) - 1)) }, // MULTI PLAYER LEVEL k
    { phase: "multi", after: 20, events: click(70, 360) }, // ACCEPT
    ...(i === 0 && !process.env.NO_ORDERS ? [20, 60, 100].map((after) => ({ phase: "pass", after, events: click(400 + after, 250) })) : []),
  ]);
  return new Game({ ...data, env: new DefaultEnv(undefined, undefined, { network: true }), input, render: false, net });
});
const t0 = Date.now();
for (let guard = 0; guard < 2_000_000; guard++) {
  if (games.every((g) => g.passes >= passes)) break;
  for (const g of games) if (g.passes < passes) g.step();
  if (useSession && guard % 8 === 0) await new Promise((r) => setImmediate(r)); // let the links deliver
}
for (const [i, g] of games.entries()) console.log(`game ${i}: ${g.stopped ? "STOPPED " + (g.stopped.message ?? g.stopped) + ", " : ""}phase ${g.phase}, me ${g.m.i16(g.m.g.x214b46)}, mission ${g.m.u16(g.m.g.x214b5e)}, picked level ${g.m.u8(g.m.dg.d20c8a4)}, passes ${g.passes}, counter ${g.m.u16(g.m.g.x21813c)}`);
// The world (level block) must be identical on every machine; global differences are local state
// (my player index, cursor, view, panel texts) and are listed for inspection.
const lv = (g) => g.m.bytes.subarray(g.m.offset(g.m.g.x218138, 1), g.m.offset(g.m.g.x218138, 1) + 0x1c52a);
let diff = 0;
for (let i = 1; i < games.length; i++) { const a = lv(games[0]), b = lv(games[i]); for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) diff++; }
console.log(`level block hash ${(await import("node:crypto")).createHash("sha1").update(lv(games[0])).digest("hex").slice(0, 12)}; level blocks: ${diff} differing bytes across ${games.length} games; ${((Date.now() - t0) / 1000).toFixed(1)} s`);
process.exitCode = diff || games.some((g) => g.passes < passes) ? 1 : 0;
if (process.env.DEBUG) for (const g of games) console.log(JSON.stringify(g.input.fired));
