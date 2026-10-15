// Probe (one-off evidence script, see docs/evidence/ledger.md). Needs a canonical boot parked in a mission.
const api = "http://127.0.0.1:8386/api/v1";
const j = async (m, p, b) => (await fetch(api + p, { method: m, headers: b ? { "Content-Type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json();
const mem = async (a, n) => new Uint8Array(await (await fetch(`${api}/memory/${a}/${n}`)).arrayBuffer());
let st = await j("GET", "/debug/status");
if (!st.debugging) { await j("POST", "/debug/pause"); }
const bp = await j("POST", "/debug/breakpoints", { type: "interrupt", int: 0x33 });
const log = [];
for (let i = 0; i < Number(process.argv[2] ?? 40); i++) {
  const r = await j("POST", "/debug/continue");
  const w = await j("GET", `/debug/wait?since_stop_id=${r.resumed_from_stop_id}&timeout_ms=15000`);
  if (!w.satisfied) { log.push("timeout"); break; }
  const g = w.registers;
  if (w.linear_eip === 0x1c428e) { log.push(`--- pass (ebx=${g.ebx})`); continue; }
  const s = await mem(g.esp, 16); const dv = new DataView(s.buffer);
  log.push(`int33 ax=${(g.eax & 0xffff).toString(16)} bx=${(g.ebx&0xffff).toString(16)} cx=${(g.ecx&0xffff).toString(16)} dx=${(g.edx&0xffff).toString(16)} eip=${w.linear_eip.toString(16)} pm=${w.protected_mode} stack=${[0,4,8,12].map(o=>dv.getUint32(o,true).toString(16)).join(",")}`);
}
await j("DELETE", `/debug/breakpoints?id=${bp.id}`);
console.log(log.join("\n"));
console.log((await j("GET", "/debug/breakpoints")).breakpoints.map(b=>b.id+":"+b.type+":"+(b.offset||b.int)).join(" "));
