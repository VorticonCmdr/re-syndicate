// Probe: arm only 0x1CA246 (AI tail, stale EDI read) and log, at each hit,
// EDI and the bytes 0x234DD0..0x234DDF (outside MAIN's objects).
//   node tools/probes/watch-1ca246.mjs [hits=20]
const api = "http://127.0.0.1:8386/api/v1";
const j = async (m, p, b) => (await fetch(api + p, { method: m, headers: b ? { "Content-Type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json();
const want = Number(process.argv[2] ?? 20);
await j("POST", "/debug/pause");
await fetch(api + "/debug/breakpoints", { method: "DELETE" });
await j("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: 0x1ca246 });
for (let hit = 0; hit < want; ) {
  const r = await j("POST", "/debug/continue");
  const w = await j("GET", `/debug/wait?since_stop_id=${r.resumed_from_stop_id}&timeout_ms=15000`);
  if (!w.satisfied) continue;
  hit++;
  const bytes = new Uint8Array(await (await fetch(`${api}/memory/${0x234dd0}/16`)).arrayBuffer());
  const mission = new DataView((await (await fetch(`${api}/memory/${0x214b5e}/2`)).arrayBuffer())).getUint16(0, true);
  console.log(JSON.stringify({ hit, stop: w.stop_id, eip: w.linear_eip.toString(16), cs: w.registers.cs.toString(16), edi: w.registers.edi.toString(16), mission, bytes234DD0: [...bytes].map((b) => b.toString(16)).join(" ") }));
}
await fetch(api + "/debug/breakpoints", { method: "DELETE" });
await j("POST", "/debug/continue");
