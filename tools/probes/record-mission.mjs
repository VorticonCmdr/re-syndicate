// Probe: from the world map of a NUK THEM session, record one mission.
//   node tools/probes/record-mission.mjs <country> <passes> <out-dir> [--roster <file>]
// --roster: first restore the player record and team boxes saved by tools/probes/roster.mjs
// (test input, like the selection poke): the ESC abort loses the deployed agents. A whole
// data-region restore at the map frame is NOT valid after a mission (it crashed MAIN; ledger).
// Injects the map selection [0x209060] = country (test input; the mission
// itself then runs organically), clicks BRIEF, brief ACCEPT, team ACCEPT,
// records <passes> mission passes with tools/oracle-trace.js, then ESC and
// the debrief ACCEPT back to the world map. Waits poll the 72 Hz counter so
// a slow emulator only makes them longer.
import { execFileSync } from "node:child_process";
import { BUILDS } from "../../src/engine/builds.js";
const api = "http://127.0.0.1:8386/api/v1";
const argv = process.argv.slice(2);
const rosterAt = argv.indexOf("--roster");
const roster = rosterAt >= 0 ? argv.splice(rosterAt, 2)[1] : null;
// --build base|dd: addresses from src/engine/builds.js, hooks from tools/lib/builds.js (oracle-trace --build).
const buildAt = argv.indexOf("--build");
const buildId = buildAt >= 0 ? argv.splice(buildAt, 2)[1] : "base";
const G = BUILDS[buildId].g;
const rootAt = argv.indexOf("--root"); // recorded into build.json (e.g. SB16/SYNDICAT/DATA)
const rootArgs = rootAt >= 0 ? ["--root", argv.splice(rootAt, 2)[1]] : [];
const inputAt = argv.indexOf("--input"); // oracle-trace input schedule (organic mouse/key events at passes)
const inputArgs = inputAt >= 0 ? ["--input", argv.splice(inputAt, 2)[1]] : [];
const modAt = argv.indexOf("--input-module"); // oracle-trace input computed from the live state
if (modAt >= 0) inputArgs.push("--input-module", argv.splice(modAt, 2)[1]);
// --nuk: also set the NUK THEM byte [0x2093CA] = 1 (test input, the cheat's own effect), so any country
// can be chosen while another company-name cheat (e.g. DD JOLLY WOLLY, [0x21DB59]) is the active name.
const nukAt = argv.indexOf("--nuk");
const nuk = nukAt >= 0 && argv.splice(nukAt, 1).length > 0;
const pokeAt = argv.indexOf("--poke"); // oracle-trace test-input poke module
if (pokeAt >= 0) inputArgs.push("--poke", argv.splice(pokeAt, 2)[1]);
const [country, passes, out] = argv;
if (roster) execFileSync("node", ["tools/probes/roster.mjs", "restore", roster, "--build", buildId], { stdio: "inherit" });
const post = (p, b) => fetch(api + p, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) }).then((r) => r.text());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const read = async (a, n) => new Uint8Array(await (await fetch(`${api}/memory/${a}/${n}`)).arrayBuffer());
// emulated seconds: count changes of the 72 Hz byte counter 0x214B80's source (frames of the PIT) via the status frame counter
const frames = async () => (await (await fetch(api + "/status")).json()).frame;
const waitFrames = async (n) => { const f0 = await frames(); while ((await frames()) - f0 < n) await sleep(500); };
const click = (x, y) => post("/input/sequence", { events: [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "left", pressed: true, delay_ms: 300 }, { type: "mouse_button", button: "left", pressed: false, delay_ms: 300 }] });
const key = (k) => post("/input/sequence", { events: [{ key: k, pressed: true }, { key: k, pressed: false, delay_ms: 300 }] });
await fetch(api + "/debug/breakpoints", { method: "DELETE" });
await post("/debug/continue", {}); // a previous recorder may have left the emulator parked
if (nuk) await fetch(`${api}/memory/${G.x2093ca}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: Buffer.from([1]).toString("base64") }) });
await fetch(`${api}/memory/${G.x209060}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: Buffer.from([Number(country)]).toString("base64") }) });
await waitFrames(20);
await click(60, 360); // BRIEF
await waitFrames(400);
const mission = new DataView((await read(G.x214b5e, 2)).buffer).getUint16(0, true);
console.log(`country ${country}: mission ${mission}`);
await click(80, 360); // brief ACCEPT
await waitFrames(500);
await click(70, 360); // team ACCEPT
execFileSync("node", ["tools/oracle-trace.js", String(passes), out, "--build", buildId, ...rootArgs, ...inputArgs], { stdio: ["ignore", "ignore", "inherit"] });
await fetch(api + "/debug/breakpoints", { method: "DELETE" });
await post("/debug/continue", {});
// An input schedule/module may end with a button still down (aimed fire held across passes); the
// debrief entry waits for every button to be up (0x1CD03E), so release both first.
await post("/input/sequence", { events: [{ type: "mouse_button", button: "right", pressed: false }, { type: "mouse_button", button: "left", pressed: false, delay_ms: 100 }] });
await waitFrames(20);
await key("KBD_esc");
await waitFrames(1500);
await click(60, 360); // debrief ACCEPT
await waitFrames(800);
console.log(`recorded ${out}`);
