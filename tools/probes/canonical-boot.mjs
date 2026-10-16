// Probe: canonical oracle boot (ledger "Canonical oracle boot") on a freshly
// started dosbox-automation instance, up to MAIN running INTRO.EXE.
//   node tools/probes/canonical-boot.mjs [--stop-at-main] [--datadisk] [--port 8386]
//        [--ipxnet "startserver" | --ipxnet "connect 127.0.0.1"] [--netbios]
// Multiplayer oracle (two instances started with --set ipx=true): --ipxnet runs IPXNET with that
// argument first, --netbios loads C:\NETBIOS.EXE (Novell NetBIOS over IPX, INT 5Ch) before MAIN.
// Both change the guest's memory before MAIN, so re-check the object bases (tools/le-bases.js).
// --stop-at-main: type the MAIN command line without ENTER and return, so the
// caller can arm breakpoints first.
import { resolve } from "node:path";
const portAt = process.argv.indexOf("--port");
const api = `http://127.0.0.1:${portAt >= 0 ? process.argv[portAt + 1] : 8386}/api/v1`;
const j = async (m, p, b) => {
  const r = await fetch(api + p, { method: m, headers: b ? { "Content-Type": "application/json" } : undefined, body: b ? JSON.stringify(b) : undefined });
  const t = await r.text();
  if (!r.ok) throw new Error(`${m} ${p}: ${r.status} ${t}`);
  return t ? JSON.parse(t) : {};
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const game = resolve("game");
// Wait for the typed text to be delivered: the emulator may run slower than real time.
const idle = async () => { for (let i = 0; i < 600; i++) { const s = await j("GET", "/input/replay/status"); if (!s.active && !s.in_progress && s.state !== "playing") return; await sleep(500); } };
const type = async (text) => { await idle(); await j("POST", "/input/type", { text, cps: 40 }); await idle(); await sleep(800); };
for (const c of ["config -set cpu core=normal", "config -set cpu cputype=486", "config -set cpu cpu_idle=off"]) await type(`${c}\n`);
// --c-writable <dir>: mount that directory (a copy of game/SYND as <dir>/SYND) as a writable C:
// instead of game/ read-only, so the game can write c:/synd/save/NN.gam (save/load tests).
const cAt = process.argv.indexOf("--c-writable");
const cDir = cAt >= 0 ? resolve(process.argv[cAt + 1]) : null;
await j("POST", "/drive/mount", { drive: "C", path: cDir ?? game, readonly: !cDir });
await type(`MOUNT D "${game}/CD/Syndicate.cue" -t iso\n`);
await type("D:\n");
// --datadisk: American Revolt (DATADISK root, same command line)
// --sb16: the Sound Blaster 16 tree (SB16\SYNDICAT or, with --datadisk, SB16\DATADISK)
const sb16 = process.argv.includes("--sb16") ? "\\SB16" : "";
const ipxAt = process.argv.indexOf("--ipxnet");
if (ipxAt >= 0) await type(`IPXNET ${process.argv[ipxAt + 1]}\n`);
if (process.argv.includes("--netbios")) await type("C:\\NETBIOS.EXE\n");
await type(process.argv.includes("--datadisk") ? `cd ${sb16}\\DATADISK\n` : `cd ${sb16}\\SYNDICAT\n`);
const line = "MAIN /c0 /iirq7 /idma1 /iio220";
if (process.argv.includes("--stop-at-main")) await type(line);
else await type(`${line}\n`);
console.log(JSON.stringify(await j("GET", "/status")));
