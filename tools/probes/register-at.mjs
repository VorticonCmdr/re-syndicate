// Probe (one-off evidence script, see docs/evidence/ledger.md). Needs a canonical boot parked at 0x1C428E.
// Runs N passes with an input schedule and logs registers each time EIP hits <address>.
//   node tools/probes/register-at.mjs 0x1EC953 <passes> [schedule.json]
import { readFile } from "node:fs/promises";
const api = "http://127.0.0.1:8386/api/v1";
const j = async (m, p, b) => (await fetch(api + p, { method: m, headers: b ? { "Content-Type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json();
const target = Number(process.argv[2]);
const passes = Number(process.argv[3] ?? 10);
const schedule = process.argv[4] ? JSON.parse(await readFile(process.argv[4], "utf8")) : {};
const st = await j("GET", "/debug/status");
if (!st.debugging || st.stop?.linear_eip !== 0x1c428e) throw new Error("park at 0x1C428E first");
await j("DELETE", "/debug/breakpoints");
await j("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: 0x1c428e });
await j("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: target });
let pass = 0;
if (schedule[0]) await j("POST", "/input/sequence", { events: schedule[0] });
while (pass < passes) {
  const r = await j("POST", "/debug/continue");
  const w = await j("GET", `/debug/wait?since_stop_id=${r.resumed_from_stop_id}&timeout_ms=15000`);
  if (!w.satisfied) { console.log("timeout"); break; }
  if (w.linear_eip === 0x1c428e) {
    pass++;
    if (schedule[pass]) await j("POST", "/input/sequence", { events: schedule[pass] });
    continue;
  }
  const g = w.registers;
  console.log(`pass ${pass}: eax=0x${g.eax.toString(16)} ebx=0x${g.ebx.toString(16)} ecx=0x${g.ecx.toString(16)} edx=0x${g.edx.toString(16)}`);
}
await j("DELETE", "/debug/breakpoints");
await j("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: 0x1c428e });
