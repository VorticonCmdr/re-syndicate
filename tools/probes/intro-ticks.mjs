// Probe (intro frame timing): stop INTRO.EXE after each frame wait and log frame, delay, ref and the BIOS tick count.
//   node tools/probes/intro-ticks.mjs [frames] > game/traces/intro-ticks/ticks.jsonl
// at each wait exit 0x24C500: frame [0x25170C], delay [0x251720], ref [0x251714], BIOS ticks [0x46C]
const api = "http://127.0.0.1:8386/api/v1", N = Number(process.argv[2] ?? 40);
const call = async (m, p, b) => { const r = await fetch(api + p, { method: m, headers: b ? { "Content-Type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(p + " " + r.status); return r; };
const json = async (m, p, b) => (await call(m, p, b)).json();
const rd = async (a, n) => { const b = new Uint8Array(await (await call("GET", `/memory/${a}/${n}`)).arrayBuffer()); let v = 0; for (let i = n - 1; i >= 0; i--) v = v * 256 + b[i]; return v; };
await call("POST", "/debug/pause"); await call("DELETE", "/debug/breakpoints");
await json("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: 0x24c500 });
for (let k = 0; k < N; k++) {
  const r = await json("POST", "/debug/continue", {});
  let w; for (let t = 0; t < 40; t++) { w = await json("GET", `/debug/wait?since_stop_id=${r.resumed_from_stop_id}&timeout_ms=15000`); if (w.satisfied) break; }
  if (!w.satisfied) break;
  console.log(JSON.stringify({ f: await rd(0x25170c, 2), delay: await rd(0x251720, 4), ref: await rd(0x251714, 2), ticks: await rd(0x46c, 4) }));
}
await call("DELETE", "/debug/breakpoints"); await json("POST", "/debug/continue", {});
