// Probe (one-off evidence script, see docs/evidence/ledger.md). Needs a canonical boot parked in a mission.
// Logs, per mission pass, every hit of the given function with its return address.
//   node tools/probes/callers-per-pass.mjs 0x1C4E50 <passes>
const api = "http://127.0.0.1:8386/api/v1";
const j = async (m, p, b) => (await fetch(api + p, { method: m, headers: b ? { "Content-Type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json();
const target = Number(process.argv[2]);
const passes = Number(process.argv[3] ?? 5);
const st = await j("GET", "/debug/status");
if (!st.debugging) await j("POST", "/debug/pause");
await j("DELETE", "/debug/breakpoints");
await j("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: 0x1c428e });
await j("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: target });
let seen = 0;
const lines = [];
while (seen <= passes) {
  const r = await j("POST", "/debug/continue");
  const w = await j("GET", `/debug/wait?since_stop_id=${r.resumed_from_stop_id}&timeout_ms=15000`);
  if (!w.satisfied) { lines.push("timeout"); break; }
  if (w.linear_eip === 0x1c428e) { seen++; lines.push(`--- pass ${seen}`); continue; }
  const s = new DataView(await (await fetch(`${api}/memory/${w.registers.esp}/8`)).arrayBuffer());
  lines.push(`hit ret=${s.getUint32(0, true).toString(16)} arg=${s.getUint32(4, true)}`);
}
await j("DELETE", "/debug/breakpoints");
await j("POST", "/debug/continue");
console.log(lines.join("\n"));
