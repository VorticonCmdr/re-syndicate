// Probe (UNKNOWN_INTRO_BLANK): on a freshly booted instance with MAIN about to run the intro, stop
// INTRO.EXE at its palette load 0x24C6C3 (which ends with INT 10h AX=1201 BL=36, refresh off), then
// at the wait 0x24C4FB and after it at 0x24C500. At each stop record the VGA sequencer clocking-mode
// register (index 1, bit 5 = screen off), the flag word [0x2516FE] that gates the refresh-on at
// 0x24C50E, the frame counter [0x25170C], and a PNG of the emulator's output.
//   node tools/probes/intro-blank.mjs <out-dir> [count] [--port 8387]
import { mkdir, writeFile } from "node:fs/promises";
const args = process.argv.slice(2);
const pi = args.indexOf("--port"), port = pi >= 0 ? args.splice(pi, 2)[1] : "8386";
const [out, countArg] = args;
const count = Number(countArg ?? 2);
const api = `http://127.0.0.1:${port}/api/v1`;
const call = async (m, p, b) => { const r = await fetch(api + p, { method: m, headers: b ? { "Content-Type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(`${m} ${p}: ${r.status} ${await r.text()}`); return r; };
const json = async (m, p, b) => (await call(m, p, b)).json();
const mem = async (a, n) => new Uint8Array(await (await call("GET", `/memory/${a}/${n}`)).arrayBuffer());
const u16 = async (a) => { const b = await mem(a, 2); return b[0] | (b[1] << 8); };
const seq1 = async () => { await call("PUT", "/io/port", { port: 0x3c4, value: 1, width: 1 }); return (await json("GET", "/io/port?port=" + 0x3c5 + "&width=1")).value; };
await mkdir(out, { recursive: true });
for (let i = 0; i < 600; i++) { const s = await json("GET", "/status"); if (s.program === "INTRO") break; await new Promise((r) => setTimeout(r, 500)); }
await call("POST", "/debug/pause");
await call("DELETE", "/debug/breakpoints");
for (const offset of [0x24c6c3, 0x24c4fb, 0x24c500]) await json("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset });
let seen = 0, armed = false;
const log = [];
while (seen < count) {
  const resumed = await json("POST", "/debug/continue", {});
  let w;
  for (let t = 0; t < 40; t++) { w = await json("GET", `/debug/wait?since_stop_id=${resumed.resumed_from_stop_id}&timeout_ms=15000`); if (w.satisfied) break; }
  if (!w.satisfied) throw new Error("intro ended or stalled");
  const eip = (await json("GET", "/cpu/state")).eip ?? (await json("GET", "/cpu/state")).registers?.eip;
  const at = { 0x24c6c3: "palette", 0x24c4fb: "beforeWait", 0x24c500: "afterWait" }[eip] ?? eip.toString(16);
  if (at === "palette") armed = true;
  if (!armed) continue;
  const row = { at, frame: await u16(0x25170c), seq1: await seq1(), flag2516fe: await u16(0x2516fe), clock: [...(await mem(0x251700, 6))] };
  const tag = `f${String(row.frame).padStart(4, "0")}-${at}`;
  for (const mode of ["raw"]) await writeFile(`${out}/${tag}.${mode}.png`, new Uint8Array(await (await call("GET", `/video/frame?format=png&mode=${mode}`)).arrayBuffer()));
  console.log(JSON.stringify(row));
  log.push(row);
  if (at === "afterWait") { armed = false; seen++; }
}
await writeFile(`${out}/blank.json`, JSON.stringify(log, null, 1));
await call("DELETE", "/debug/breakpoints");
await json("POST", "/debug/continue", {});
