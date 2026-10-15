// Probe (one-off evidence script, see docs/evidence/ledger.md). Needs a canonical boot parked at 0x1C428E.
// Finds which call in the mission pass changes a value: execute breakpoints at
// every return point of the mission loop and the world update, reading the
// watched word at each stop over one pass.
//   node tools/probes/bisect-writer.mjs 0x220144 [width]
const api = "http://127.0.0.1:8386/api/v1";
const j = async (m, p, b) => (await fetch(api + p, { method: m, headers: b ? { "Content-Type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json();
const address = Number(process.argv[2]);
const width = Number(process.argv[3] ?? 2);
// Return addresses after each call ([STATIC] ledger "Mission loop" / "Engine conformance").
const points = {
  0x1c425a: "after 0x1E08B0", 0x1c426f: "after 0x1D9590", 0x1c4274: "after 0x1C9B40",
  0x1dd285: "after wind 0x1DD300", 0x1dd28a: "after 0x1E8140", 0x1dd28f: "after 0x1EE9A0",
  0x1dd294: "after 0x1D2BB0", 0x1dd299: "after 0x1DF970", 0x1c4279: "after world 0x1DD280 (+0x1ED8C0)",
  0x1c427e: "after 0x1DBDE0", 0x1c428d: "after 0x1C4040", 0x1c429b: "after 0x1C4610",
  0x1c42a0: "after 0x203D1C", 0x1c42a5: "after 0x1CF310", 0x1c42aa: "after 0x1D12F0",
  0x1c42f7: "after 0x1D1F40", 0x1c42fc: "after 0x1D1480", 0x1c4301: "after 0x1E1110", 0x1c4306: "after 0x1C5ED0",
  0x1c428e: "sync",
};
const read = async () => {
  const v = new DataView(await (await fetch(`${api}/memory/${address}/${width}`)).arrayBuffer());
  return width === 1 ? v.getUint8(0) : width === 2 ? v.getUint16(0, true) : v.getUint32(0, true);
};
const st = await j("GET", "/debug/status");
if (!st.debugging) await j("POST", "/debug/pause");
await j("DELETE", "/debug/breakpoints");
for (const p of Object.keys(points)) await j("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: Number(p) });
let last = await read();
let syncs = 0;
console.log("start", last);
while (syncs < 2) {
  const r = await j("POST", "/debug/continue");
  const w = await j("GET", `/debug/wait?since_stop_id=${r.resumed_from_stop_id}&timeout_ms=15000`);
  if (!w.satisfied) { console.log("timeout"); break; }
  const value = await read();
  const label = points[w.linear_eip] ?? w.linear_eip.toString(16);
  if (value !== last) console.log(`${label}: ${last} -> ${value}`);
  last = value;
  if (w.linear_eip === 0x1c428e) syncs++;
}
await j("DELETE", "/debug/breakpoints");
await j("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: 0x1c428e });
