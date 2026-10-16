// Record the level block once per mission-loop pass from a running
// dosbox-automation instance (canonical boot). Stops at the mission loop's
// pacer call (0x1C428E, [STATIC] ledger), dumps the 116,010-byte block at
// 0x218138 ([PROVEN]) plus the whole data region 0x204030..0x234662 (.mem),
// hashes the block, and resumes. The emulator must already be
// paused at, or about to reach, the first pass to record.
//   node tools/oracle-trace.js <passes> <out-dir> [--input schedule.json] [--api http://127.0.0.1:8386]
// schedule.json maps a pass index to dosbox-automation input events, posted
// while parked at that pass's sync point: {"2": [{"type":"mouse_button",...}]}
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { buildFrom } from "./lib/builds.js";
const args = process.argv.slice(2);
// --build base|dd: hook addresses of the executable being traced (tools/lib/builds.js).
const B = buildFrom(args);
const apiAt = args.indexOf("--api");
const api = apiAt >= 0 ? args.splice(apiAt, 2)[1] : "http://127.0.0.1:8386";
const inputAt = args.indexOf("--input");
const schedule = inputAt >= 0 ? JSON.parse(await readFile(args.splice(inputAt, 2)[1], "utf8")) : {};
// --world: also dump the data region right before and after the world update
// call in the mission loop (CALL 0x1DD280 at 0x1C4274, return 0x1C4279) as
// passNNNN.pre.mem / passNNNN.post.mem, for whole-region conformance checks.
const worldAt = args.indexOf("--world");
const world = worldAt >= 0 && args.splice(worldAt, 1).length > 0;
const PRE = B.pre;
const POST = B.post;
if (world && PRE === null) throw new Error(`--world has no hook sites for build ${B.id}`);
// --points a,b,c: also dump the data region at these execute addresses (hex),
// as passNNNN.<addr>.mem, e.g. every call/return point of the mission loop.
// External inputs that are not in the data region are recorded per pass:
// the sound driver's sample status returned to 0x1EC920 (EAX at 0x1EC953,
// [PROVEN] real-time dependent: 2 while a sample plays, 3 when done).
const AIL_STATUS = B.ail;
// --frames: also save the displayed frame (raw emulator framebuffer, PNG) and
// MAIN's heap back buffer ([0x2093A0], 640*480 bytes dumped) at each sync point,
// as passNNNN.png / passNNNN.back, for pixel-exact renderer checks.
const framesAt = args.indexOf("--frames");
const frames = framesAt >= 0 && args.splice(framesAt, 1).length > 0;
// Mouse driver events delivered to the game's callback 0x1DF2C0 ([STATIC]):
// recorded at 0x1DF2C6 as {mask: EAX, buttons: EBX, x: CX, y: DX}.
const MOUSE_EVENT = B.mouse;
// Music sequence status read ([WF] drafts/audio/MAP.md: EAX at 0x1EFA5C, == 1
// while the song plays; gates the mission end via 0x1C4040), recorded per pass.
const SEQ_STATUS = B.seq;
// --poke module.js: test-coverage aid. Before each pass is dumped, calls the
// module's default export (pass, data: Uint8Array of the region, write(addr,
// bytes)) and writes what it returns into memory, e.g. an order slot. Poked
// passes are not organic input: they are recorded in trace.json as `poke` and
// the pass dump already contains the poked bytes (per-pass replay stays valid).
// --input-module m.js: default export (pass, data, {base, build}) -> dosbox input events or null,
// called at every sync point with the dumped data region (test input computed from live state).
const carry = []; // input refused with 409, posted at the next pass
// TRACE_GZIP=1: write the snapshots/level dumps gzipped (*.gz; tools/lib/memgz.js reads them transparently)
const { gzipSync } = await import("node:zlib");
const writeSnap = (path, bytes) => (process.env.TRACE_GZIP ? writeFile(`${path}.gz`, gzipSync(bytes)) : writeFile(path, bytes));
const inputModuleAt = args.indexOf("--input-module");
const inputModule = inputModuleAt >= 0 ? (await import(new URL(args.splice(inputModuleAt, 2)[1], `file://${process.cwd()}/`).href)).default : null;
const pokeAt = args.indexOf("--poke");
const poke = pokeAt >= 0 ? (await import(new URL(args.splice(pokeAt, 2)[1], `file://${process.cwd()}/`).href)).default : null;
const pointsAt = args.indexOf("--points");
const points = pointsAt >= 0 ? args.splice(pointsAt, 2)[1].split(",").map((a) => Number(a)) : [];
const [count = "10", out = "game/traces/run"] = args;
const SITE = B.site;
const BLOCK = B.block;
const SIZE = 116010;
// MAIN data objects 2+4 ([PROVEN] canonical bases): globals + level block.
const DATA = B.data;
const DATA_END = B.dataEnd;
const call = async (method, path, body) => {
  let response;
  for (let attempt = 0; ; attempt++) { // a busy emulator (two instances) can drop a connection: retry
    try {
      response = await fetch(`${api}/api/v1${path}`, {
        method,
        headers: body ? { "Content-Type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      break;
    } catch (e) { if (attempt >= 4) throw e; await new Promise((r) => setTimeout(r, 1000 * (attempt + 1))); }
  }
  if (!response.ok) throw new Error(`${method} ${path}: ${response.status}`);
  return response;
};
const json = async (method, path, body) => (await call(method, path, body)).json();
await mkdir(out, { recursive: true });
// --root: data root of the traced session when it is not the build's default (e.g. SB16/SYNDICAT/DATA)
const rootAt = args.indexOf("--root");
const traceRoot = rootAt >= 0 ? args.splice(rootAt, 2)[1] : undefined;
await writeFile(`${out}/build.json`, JSON.stringify({ build: B.id, ...(traceRoot ? { root: traceRoot } : {}) }));
let status = await json("GET", "/debug/status");
if (!status.debugging) {
  await json("POST", "/debug/pause");
  status = await json("GET", "/debug/status");
}
// Start from a clean breakpoint set: leftovers from earlier runs would add
// stops (and timing) that this recording did not ask for.
await call("DELETE", "/debug/breakpoints");
await json("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset: SITE });
// Return of the pass-head command decoder (CALL 0x1E08B0 at 0x1C4251; DD 0x1C5AA5): mouse events
// delivered after it within a pass are flagged `late` (the decoder did not see them this pass).
const DECODER_RET = B.decoderRet;
let afterDecoder = false;
// The click-latch aging call (base 0x1C4279 / DD 0x1C5AD2 = B.post): late events before it are also
// flagged `mid` (in a network game the exchange after the decoder waits for the peers, so events
// arrive between the decoder and the aging; the port applies those after the exchange).
// Marked at the call's return (B.post + 5): an interrupt pending while the recorder is parked at the
// CALL itself is serviced on resume, before the aging runs, so it still counts as `mid`.
const AGING = B.post + 5;
let afterAging = false;
// Keyboard ISR scancode store (base 0x1DBCF9 / DD 0x1DE599, EAX & 0xFF; [PROVEN] as in oracle-menu),
// recorded per pass like the mouse events (late = after the pass-head decoder).
const KEY_EVENT = B.key;
let keys = [];
for (const offset of [...new Set([...(world ? [PRE, POST] : []), ...points, AIL_STATUS, MOUSE_EVENT, SEQ_STATUS, DECODER_RET, KEY_EVENT, AGING])])
  await json("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset });
const dumpData = async () => new Uint8Array(await (await call("GET", `/memory/${DATA}/${DATA_END - DATA}`)).arrayBuffer());
const rows = [];
let lastStop = status.stop?.stop_id ?? 0;
let ail = [];
let mouse = [];
let seq = [];
for (let pass = 0; pass < Number(count); pass++) {
  // Advance to the next stop at SITE unless already parked there.
  while (!(status.debugging && status.stop?.linear_eip === SITE && status.stop.stop_id > (pass ? lastStop : -1))) {
    const resumed = await json("POST", "/debug/continue");
    let waited;
    for (let tries = 0; tries < 8; tries++) { // slow passes (many breakpoint stops) can exceed one 15 s wait
      waited = await json("GET", `/debug/wait?since_stop_id=${resumed.resumed_from_stop_id}&timeout_ms=15000`);
      if (waited.satisfied) break;
    }
    if (!waited.satisfied) throw new Error(`No stop within 120 s after pass ${pass}`);
    status = { debugging: true, stop: waited };
    if (waited.linear_eip === DECODER_RET) afterDecoder = true;
    if (waited.linear_eip === AGING && afterDecoder) afterAging = true;
    if (waited.linear_eip === KEY_EVENT) keys.push({ key: waited.registers.eax & 0xff, ...(afterDecoder ? { late: true, ...(afterAging ? {} : { mid: true }) } : {}) });
    if (waited.linear_eip === AIL_STATUS) ail.push(waited.registers.eax);
    if (waited.linear_eip === SEQ_STATUS) seq.push(waited.registers.eax);
    if (waited.linear_eip === MOUSE_EVENT) {
      const g = waited.registers;
      mouse.push({ mask: g.eax & 0xffff, buttons: g.ebx & 0xffff, x: g.ecx & 0xffff, y: g.edx & 0xffff, ...(afterDecoder ? { late: true, ...(afterAging ? {} : { mid: true }) } : {}) });
    }
    // World-update dumps belong to the pass whose sync point comes next.
    if (world && (waited.linear_eip === PRE || waited.linear_eip === POST))
      await writeSnap(`${out}/pass${String(pass).padStart(4, "0")}.${waited.linear_eip === PRE ? "pre" : "post"}.mem`, await dumpData());
    else if (points.includes(waited.linear_eip))
      await writeSnap(`${out}/pass${String(pass).padStart(4, "0")}.${waited.linear_eip.toString(16)}.mem`, await dumpData());
  }
  lastStop = status.stop.stop_id;
  let data = new Uint8Array(await (await call("GET", `/memory/${DATA}/${DATA_END - DATA}`)).arrayBuffer());
  let poked = null;
  if (poke) {
    poked = await poke(pass, data, { base: DATA, build: B });
    for (const w of poked ?? []) await call("PUT", `/memory/${w.address}`, { data: Buffer.from(w.bytes).toString("base64") });
    if (poked?.length) data = new Uint8Array(await (await call("GET", `/memory/${DATA}/${DATA_END - DATA}`)).arrayBuffer());
  }
  const block = data.subarray(BLOCK - DATA, BLOCK - DATA + SIZE);
  await writeSnap(`${out}/pass${String(pass).padStart(4, "0")}.mem`, data);
  const hash = createHash("sha256").update(block).digest("hex");
  if (frames) {
    const png = new Uint8Array(await (await call("GET", "/video/frame?format=png&mode=raw")).arrayBuffer());
    await writeSnap(`${out}/pass${String(pass).padStart(4, "0")}.png`, png);
    const back = new DataView(data.buffer, data.byteOffset).getUint32(B.backPtr - DATA, true);
    const backBytes = new Uint8Array(await (await call("GET", `/memory/${back}/${640 * 480}`)).arrayBuffer());
    await writeSnap(`${out}/pass${String(pass).padStart(4, "0")}.back`, backBytes);
  }
  await writeSnap(`${out}/pass${String(pass).padStart(4, "0")}.bin`, block);
  // Live registers (a snapshot restore may have changed them since the stop).
  const cpu = await json("GET", "/cpu/state");
  const ebx = cpu.ebx ?? cpu.registers?.ebx ?? status.stop.registers.ebx;
  // ESP at the sync point (dead-stack exclusion) and the 16 bytes read past the data end by
  // 0x1CA246 (base 0x234DD0.., DD 0x23E650..; ledger), recorded per pass.
  const esp = status.stop?.registers?.esp ?? cpu.esp ?? cpu.registers?.esp;
  const OUT = B.id === "dd" ? 0x23e650 : 0x234dd0;
  const outside = [...new Uint8Array(await (await call("GET", `/memory/${OUT}/16`)).arrayBuffer())];
  rows.push({ pass, esp, outside, ...(poked?.length ? { poke: poked.map((w) => ({ address: w.address, bytes: [...w.bytes] })) } : {}), stop: lastStop, rng: block[0] | (block[1] << 8), ebx, hash, ailStatus: ail, mouseEvents: mouse, ...(keys.length ? { keyEvents: keys } : {}), ...(seq.length ? { seqStatus: seq } : {}) });
  ail = [];
  mouse = [];
  keys = [];
  afterDecoder = false; // a new pass: the next decoder call is still ahead
  afterAging = false;
  seq = [];
  // --input-module: input computed from the live state at this sync point (e.g. aimed fire).
  const dyn = inputModule ? await inputModule(pass, data, { base: DATA, build: B }) : null;
  const events = [...carry.splice(0), ...(schedule[pass] ?? []), ...(dyn ?? [])];
  if (events.length) {
    // A replay still playing (a release with delay_ms, network passes run faster) refuses new input
    // with 409: carry the events to the next pass instead of failing.
    try { await call("POST", "/input/sequence", { events }); rows.at(-1).input = events; }
    catch (e) { if (!/: 409$/.test(e.message)) throw e; carry.push(...events); rows.at(-1).inputDeferred = true; }
  }
  await writeFile(`${out}/trace.json`, JSON.stringify(rows, null, 2)); // incremental: survives an aborted run
  console.log(`${pass}\trng=${rows.at(-1).rng}\tebx=${rows.at(-1).ebx}\t${hash.slice(0, 16)}${rows.at(-1).input ? "\tinput" : ""}`);
}
await writeFile(`${out}/trace.json`, JSON.stringify(rows, null, 2));
