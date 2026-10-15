// Probe: from the canonical boot with INTRO running, walk into mission 1 and
// park at its first pass (sync point 0x1C428E, EBX = 0). Driver coordinates
// and screens as measured earlier (ledger); waits are wall-clock and generous.
//   node tools/probes/boot-to-mission.mjs
const api = "http://127.0.0.1:8386/api/v1";
const j = async (m, p, b) => (await fetch(api + p, { method: m, headers: b ? { "Content-Type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const key = (k) => j("POST", "/input/sequence", { events: [{ key: k, pressed: true }, { key: k, pressed: false, delay_ms: 200 }] });
const click = (x, y) => j("POST", "/input/sequence", { events: [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "left", pressed: true, delay_ms: 400 }, { type: "mouse_button", button: "left", pressed: false, delay_ms: 400 }] });
const program = async () => (await j("GET", "/status")).program ?? (await j("GET", "/program/state")).name;
await j("DELETE", "/debug/breakpoints");
await key("KBD_esc"); // skip the intro (INTRO.EXE)
for (let i = 0; i < 60 && !/MAIN/.test(JSON.stringify(await j("GET", "/status"))); i++) await sleep(1000);
await sleep(15000);
await key("KBD_space"); // title -> main menu
await sleep(20000);
await click(260, 176); // BEGIN MISSION
await sleep(30000);
await click(60, 360); // world map: BRIEF
await sleep(35000);
await click(80, 360); // brief: ACCEPT
await sleep(25000);
await j("POST", "/debug/pause");
await j("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: 0x1c428e });
const r = await j("POST", "/debug/continue");
await click(70, 360); // team selection: ACCEPT
const w = await j("GET", `/debug/wait?since_stop_id=${r.resumed_from_stop_id}&timeout_ms=15000`);
let stop = w;
for (let i = 0; i < 6 && !stop.satisfied; i++) stop = await j("GET", `/debug/wait?since_stop_id=${r.resumed_from_stop_id}&timeout_ms=15000`);
console.log(stop.satisfied ? `parked at 0x${stop.linear_eip.toString(16)} ebx=${stop.registers.ebx}` : "did not reach the first pass");
