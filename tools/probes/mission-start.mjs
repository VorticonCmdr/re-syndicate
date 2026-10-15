// Probe: from a parked mission, abort (ESC) and walk the menus back into the
// same mission, dumping MAIN's data region at the level-load returns
// (0x1C4EF7 brief load, 0x1D9362 / 0x1D93ED mission-start loads) and at the
// first mission pass sync point 0x1C428E. Menu clicks use driver coordinates
// measured earlier (ledger); waits are wall-clock.
//   node tools/probes/mission-start.mjs game/traces/start1
import { mkdir, writeFile } from "node:fs/promises";
const api = "http://127.0.0.1:8386/api/v1";
const out = process.argv[2] ?? "game/traces/start1";
const j = async (m, p, b) => (await fetch(api + p, { method: m, headers: b ? { "Content-Type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json();
const dump = async (name) => {
  const data = new Uint8Array(await (await fetch(`${api}/memory/${0x204030}/${0x234662 - 0x204030}`)).arrayBuffer());
  await writeFile(`${out}/${name}.mem`, data);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const click = async (x, y) => {
  await j("POST", "/input/sequence", { events: [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "left", pressed: true, delay_ms: 400 }, { type: "mouse_button", button: "left", pressed: false, delay_ms: 400 }] });
};
await mkdir(out, { recursive: true });
const st = await j("GET", "/debug/status");
if (!st.debugging) await j("POST", "/debug/pause");
await j("DELETE", "/debug/breakpoints");
await j("POST", "/debug/continue");
// Abort the mission and walk the menus (no breakpoints yet).
await j("POST", "/input/sequence", { events: [{ key: "KBD_esc", pressed: true }, { key: "KBD_esc", pressed: false, delay_ms: 200 }] });
await sleep(45000);
await click(70, 360); // debrief ACCEPT
await sleep(40000);
await click(60, 360); // world map BRIEF (loads the level: 0x1C4EF7)
await sleep(35000);
await click(80, 360); // brief ACCEPT
await sleep(25000);
// Arm dump points, then team ACCEPT starts the mission.
await j("POST", "/debug/pause");
for (const offset of [0x1d9362, 0x1d93ed, 0x1c428e])
  await j("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset });
let r = await j("POST", "/debug/continue");
await click(70, 360); // team ACCEPT
const seen = [];
for (let i = 0; i < 6; i++) {
  const w = await j("GET", `/debug/wait?since_stop_id=${r.resumed_from_stop_id}&timeout_ms=15000`);
  if (!w.satisfied) { seen.push("timeout"); r = await j("POST", "/debug/continue"); continue; }
  const name = `at-${w.linear_eip.toString(16)}-${i}`;
  await dump(name);
  seen.push(`${name} ebx=${w.registers.ebx}`);
  if (w.linear_eip === 0x1c428e) break;
  r = await j("POST", "/debug/continue");
}
await writeFile(`${out}/stops.json`, JSON.stringify(seen, null, 2));
console.log(seen.join("\n"));
