// Probe: park the emulator at one code address (default: world-map frame 0x1DBE8E).
//   node tools/probes/park.mjs [0x1dbe8e]
const api = "http://127.0.0.1:8386/api/v1";
const site = Number(process.argv[2] ?? 0x1dbe8e);
const call = (method, path, body) => fetch(api + path, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
const json = async (...a) => (await call(...a)).json();
await json("POST", "/debug/pause");
await call("DELETE", "/debug/breakpoints");
await json("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: site });
for (let tries = 0; tries < 10; tries++) {
  const resumed = await json("POST", "/debug/continue");
  const waited = await json("GET", `/debug/wait?since_stop_id=${resumed.resumed_from_stop_id}&timeout_ms=15000`);
  if (waited.satisfied && waited.linear_eip === site) { console.log(`parked at 0x${site.toString(16)}`); process.exit(0); }
}
throw new Error(`no stop at 0x${site.toString(16)}`);
