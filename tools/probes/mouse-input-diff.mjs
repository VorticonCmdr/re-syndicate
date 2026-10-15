// Probe (one-off evidence script, see docs/evidence/ledger.md). Needs a canonical boot parked in a mission.
const api = "http://127.0.0.1:8386/api/v1";
const j = async (m, p, b) => (await fetch(api + p, { method: m, headers: b ? { "Content-Type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined })).json();
const LO = 0x204030, HI = 0x234662;
const snap = async () => new Uint8Array(await (await fetch(`${api}/memory/${LO}/${HI - LO}`)).arrayBuffer());
const nextPass = async () => {
  const r = await j("POST", "/debug/continue");
  const w = await j("GET", `/debug/wait?since_stop_id=${r.resumed_from_stop_id}&timeout_ms=15000`);
  if (!w.satisfied || w.linear_eip !== 0x1c428e) throw new Error("no pass stop " + JSON.stringify(w).slice(0, 200));
};
let st = await j("GET", "/debug/status");
if (!st.debugging) await j("POST", "/debug/pause");
await j("DELETE", "/debug/breakpoints");
await j("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: 0x1c428e });
await nextPass();
const a = await snap(); await nextPass(); const b = await snap();
const r = await (await fetch(api + "/input/sequence", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ events: [{ type: "mouse_move", x_rel: 40, y_rel: 20 }] }) })).text();
await nextPass(); const c = await snap();
await nextPass(); const d = await snap();
const changed = (x, y) => { const s = new Set(); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) s.add(i); return s; };
const control = changed(a, b), withInput = changed(b, c), after = changed(c, d);
const only = [...withInput].filter((i) => !control.has(i) && !after.has(i));
console.log("inject:", r.slice(0, 80));
console.log("control", control.size, "input", withInput.size, "next", after.size);
console.log("changed only on the input pass:", only.slice(0, 60).map((i) => `${(LO + i).toString(16)}:${b[i]}>${c[i]}`).join(" "));
const stuck = [...withInput].filter((i) => !control.has(i) && c[i] === d[i]);
console.log("changed by input and stayed:", stuck.slice(0, 60).map((i) => `${(LO + i).toString(16)}:${b[i]}>${c[i]}`).join(" "));
