// Probe (pixel oracle for src/game/intro.js): on a freshly booted instance with MAIN about to run the
// intro, stop INTRO.EXE at the screen copy 0x24C4E6 ([WF] drafts/intro/INTRO.md) for the given frame
// numbers ([0x25170C]) and dump its back buffer [0x251CA0] (64000 bytes) and palette shadow [0x251C84]
// (768 bytes, 6-bit) to <out>/fNNNN.{px,pal}.
//   node tools/probes/intro-frames.mjs <out-dir> <frame,...> [--port 8387]
import { mkdir, writeFile } from "node:fs/promises";
const args = process.argv.slice(2);
const pi = args.indexOf("--port"), port = pi >= 0 ? args.splice(pi, 2)[1] : "8386";
const [out, list] = args;
const frames = new Set(list.split(",").map(Number));
const api = `http://127.0.0.1:${port}/api/v1`;
const call = async (m, p, b) => { const r = await fetch(api + p, { method: m, headers: b ? { "Content-Type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined }); if (!r.ok) throw new Error(`${m} ${p}: ${r.status}`); return r; };
const json = async (m, p, b) => (await call(m, p, b)).json();
const mem = async (a, n) => new Uint8Array(await (await call("GET", `/memory/${a}/${n}`)).arrayBuffer());
const u32 = (b) => (b[0] | (b[1] << 8) | (b[2] << 16) | (b[3] << 24)) >>> 0;
await mkdir(out, { recursive: true });
// wait until INTRO runs, then arm the breakpoint (armed earlier, it does not fire: oracle-menu note)
for (let i = 0; i < 600; i++) { const s = await json("GET", "/status"); if (s.program === "INTRO") break; await new Promise((r) => setTimeout(r, 500)); }
await call("POST", "/debug/pause");
await call("DELETE", "/debug/breakpoints");
await json("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: 0x24c4e6 });
let left = frames.size, last = -1;
while (left > 0) {
  const resumed = await json("POST", "/debug/continue", {});
  let w;
  for (let t = 0; t < 20; t++) { w = await json("GET", `/debug/wait?since_stop_id=${resumed.resumed_from_stop_id}&timeout_ms=15000`); if (w.satisfied) break; }
  if (!w.satisfied) throw new Error("intro ended or stalled");
  const f = (await mem(0x25170c, 2)).reduce((a, v, i) => a | (v << (8 * i)), 0);
  if (f === last) continue;
  last = f;
  if (!frames.has(f)) continue;
  const back = u32(await mem(0x251ca0, 4)), pal = u32(await mem(0x251c84, 4));
  await writeFile(`${out}/f${String(f).padStart(4, "0")}.px`, await mem(back, 64000));
  await writeFile(`${out}/f${String(f).padStart(4, "0")}.pal`, await mem(pal, 768));
  console.log("frame", f);
  left--;
}
await call("DELETE", "/debug/breakpoints");
await json("POST", "/debug/continue", {});
