// Record MAIN's front end (outside the mission loop) from a running
// dosbox-automation instance on the canonical boot. Stops at the front-end
// sync points below, dumps the data region 0x204030..0x234662 at each (pacer
// frames only with --dump-frames), logs every stop with its registers, and
// posts scripted input when a trigger stop is reached. Ends at the first
// mission pass (0x1C428E), parked, ready for tools/oracle-trace.js.
//   node tools/oracle-menu.js <schedule.json> <out-dir> [--dump-frames] [--until label:n] [--build base|dd]
// --build dd: American Revolt (DATADISK/MAIN.EXE, canonical boot from \DATADISK). Stop
// points from POINTS_DD (each base point aligned to its DD counterpart, [WF],
// drafts/revolt/FRONTEND.md), DD data region; build.json is written as oracle-trace does.
// --until: stop at the n-th stop at <label> instead of the first pass0; pass0
// stops are then mission passes (dumped like oracle-trace's sync points).
// Breakpoints armed before MAIN starts do not fire; arm while INTRO.EXE runs
// or later ([PROVEN] ledger). schedule.json: [{ "at": "<label>", "hit": n,
// "delay_ms": d, "events": [...] }] posts `events` d ms (wall clock) after
// the n-th stop (1-based) at the point labelled <label>.
// Point labels and addresses are [WF] (drafts/frontend-map/MAP.md) unless the
// ledger says otherwise; a stop's EIP/CS are logged so each can be checked.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { buildFrom } from "./lib/builds.js";
import { BUILDS } from "../src/engine/builds.js";
const args = process.argv.slice(2);
const B = buildFrom(args); // --build base|dd (tools/lib/builds.js)
const dumpFrames = args.includes("--dump-frames");
// --frames: also save the displayed frame (raw framebuffer PNG) and MAIN's
// back buffer ([0x209398], 64,000 bytes in mode 13h) at every pacer-frame stop
// and screen entry, as <seq>.<name>.png / .back, for renderer checks.
const frames = args.includes("--frames");
const untilAt = args.indexOf("--until");
const [untilName, untilHit] = untilAt >= 0 ? args.splice(untilAt, 2)[1].split(":") : ["pass0", "1"];
// --extra a,b: also stop at these addresses, logged as "0x…" (no dump; check-runtime skips them). A
// schedule can trigger on them (e.g. "at": "0x1ec292", the campaign outcome wait).
const extraAt = args.indexOf("--extra");
const EXTRA = extraAt >= 0 ? args.splice(extraAt, 2)[1].split(",").map(Number) : [];
// IDLE_MINUTES: give up after this long without a stop (default 10; the end credits run longer).
const IDLE_WAITS = 4 * Number(process.env.IDLE_MINUTES ?? 10);
const [schedulePath, out] = args.filter((a) => !a.startsWith("--"));
const schedule = JSON.parse(await readFile(schedulePath, "utf8"));
const api = `http://127.0.0.1:${process.env.DOSBOX_PORT ?? 8386}/api/v1`; // DOSBOX_PORT: a second instance (multiplayer oracle)
const DATA = B.data, DATA_END = B.dataEnd; // base 0x204030..0x234662
const BACK = BUILDS[B.id].g.x209398; // back-buffer pointer (DD 0x20CBE8, addrmap fixup-votes 44/44)
const POINTS_BASE = {
  boot: 0x1db9cd, // main calls 0x1C4210 ([PROVEN] hit)
  newgame: 0x1c4217, // after 0x1D78B0 ([PROVEN] hit)
  frontendExit: 0x1c4221, // 0x1EB630 returned
  bracketA: 0x1c4229,
  bracketB: 0x1c422e,
  bracketC: 0x1c4233,
  missionStart: 0x1d92eb,
  setupDone: 0x1d9362,
  enterScreen: 0x1ebf20, // transition FLIC for the new state (state in EAX)
  mapFrame: 0x1dbe8e, // pacer call sites, one per frame
  briefFrame: 0x1c50b5,
  teamFrame: 0x1d3d6e,
  researchFrame: 0x1e9d5a,
  acceptTick: 0x1d6010, // team ACCEPT: tick /3 (0x1D6010..0x1D602A)
  acceptTickDone: 0x1d602f,
  mouse: 0x1df2c6, // callback events, as in oracle-trace
  key: 0x1dbcf9, // keyboard ISR scancode store
  pass0: 0x1c428e,
  missionExit: 0x1c4319, // mission loop left (CMP [0x214B79],0)
  exitTail: 0x1c432c, // CMP [0x2122F8],0 (F10)
  persist: 0x1d8700, // rewards / recruits / dead agents
  campaign: 0x1ebfb0, // country takeover, [0x2095C0] = 1
  debrief: 0x1cd020,
  debriefFrame: 0x1cd7d0, // debrief per-iteration background restore (free-running loop)
  mainMenuFrame: 0x1eb8d7, // main menu iteration: CALL 0x1EBE20 at the loop head ([STATIC] disasm; runtime.js sync name)
  configureFrame: 0x1cb7d9, // configure company iteration: CALL 0x1EBE20 at the loop head
  loadSaveFrame: 0x1dafd8, // load/save iteration: CALL 0x1EBE20 at the loop head
  ail: 0x1ec953, // sound driver sample status returned to 0x1EC920 (EAX), as in oracle-trace
  seqStatus: 0x1efa5c, // music sequence status read (EAX; [WF] audio map: == 1 gates the mission end via 0x1C4040)
};
// American Revolt: every base point aligned to its DD counterpart by normalized instruction
// stream inside the addrmap function pair (DD = addrmap b + 0x1880), [WF] unless noted.
// The window cited is the base instruction at the point = the DD instruction at the point.
const POINTS_DD = {
  boot: 0x1de217, // main 0x1DDD60: CALL 0x1C5A60 (mission loop), the only call to it
  newgame: 0x1c5a67, // after CALL 0x1D9AF0 at 0x1C5A62 (base 0x1C4212 CALL 0x1D78B0); MOV EDI,0x3F0 (base MOV EBP,0x3F0)
  frontendExit: 0x1c5a71, // TEST AL,AL after CALL 0x1EE430 (dispatcher)
  bracketA: 0x1c5a79, // CALL 0x1D99B0 (= base 0x1D77E0)
  bracketB: 0x1c5a7e, // CALL 0x1DBA90 (= base 0x1D9720)
  bracketC: 0x1c5a83, // MOV AH,[0x21B494] (base [0x214B2C])
  missionStart: 0x1db62d, // 0x1DB620+0xD: CALL 0x1DB190 (= base 0x1D92EB CALL 0x1D8FF0)
  setupDone: 0x1db6a4, // MOV DX,[0x23D6E0] after CALL 0x1D0770 (= base 0x1D9362)
  enterScreen: 0x1eee10, // 0x1EEE10 entry (identical to base 0x1EBF20; FLIC names [EAX*4+0x217D70])
  mapFrame: 0x1de79f, // CALL 0x1CDFB0 pacer, the only one in 0x1DE6D0
  briefFrame: 0x1c69a1, // CALL 0x1CDFB0, the only one in 0x1C6790
  teamFrame: 0x1d634e, // CALL 0x1CDFB0, the only one in 0x1D6190
  researchFrame: 0x1ecb77, // CALL 0x1CDFB0, the only one in 0x1EB950
  acceptTick: 0x1d8357, // MOV ECX,3 (tick /3; base 0x1D6010)
  // acceptTickDone: base 0x1D602F is inside the 6-byte store at 0x1D602A (never fires); not armed in DD
  mouse: 0x1e2096, // as tools/lib/builds.js ([PROVEN] by the dd mission traces)
  key: 0x1de599, // MOV [0x20CBFE],AL (base 0x1DBCF9 MOV [0x2093AE],AL); ISR 0x1DE580 identical
  pass0: 0x1c5aec, // [PROVEN] DD sync point (ledger): RETURN of the pacer call 0x1C5AE7; base 0x1C428E is the call itself
  missionExit: 0x1c5b72, // CMP [0x21DB5A],0 (base 0x1C4319 CMP [0x214B79],0)
  exitTail: 0x1c5b85, // CMP [0x21AD54],0 (F10; base 0x1C432C)
  persist: 0x1da8c0, // 0x1DA8C0 entry (= base 0x1D8700)
  campaign: 0x1eeea0, // 0x1EEEA0 entry (= base 0x1EBFB0)
  debrief: 0x1ce6e0, // 0x1CE6E0 entry (= base 0x1CD020)
  debriefFrame: 0x1ced9a, // CALL 0x1EED10, the only one in 0x1CE6E0
  mainMenuFrame: 0x1ee6e2, // CALL 0x1EED10 at the dispatcher loop head (first of 3, as base); EAX = state (MOV EAX,[ESP+8])
  configureFrame: 0x1ccf5b, // CALL 0x1EED10, the only one in 0x1CCDD0
  loadSaveFrame: 0x1dd808, // CALL 0x1EED10, the only one in 0x1DD720
  ail: 0x1ef903, // as tools/lib/builds.js ([PROVEN] dd traces)
  seqStatus: 0x1f2a3c, // as tools/lib/builds.js
  // DD only: multiplayer map screen (dispatcher 0x1EE3F0 state 12, CALL at 0x1EEA6B)
  multiScreen: 0x1e00b0, // entry
  multiFrame: 0x1e02d2, // CALL 0x1EED10 + 0x1EFB30/0x1EFBD0 (configure-like loop head; back edge not located: low confidence)
};
const POINTS = { base: POINTS_BASE, dd: POINTS_DD }[B.id];
const FRAMES = new Set(["mapFrame", "briefFrame", "teamFrame", "researchFrame", "debriefFrame", "mainMenuFrame", "configureFrame", "loadSaveFrame", "multiFrame"]);
const NO_DUMP = new Set(["mouse", "key", "ail", "seqStatus", ...FRAMES, ...EXTRA.map((a) => `0x${a.toString(16)}`)]);
const label = Object.fromEntries(Object.entries(POINTS).map(([k, v]) => [v, k]));
const call = async (method, path, body) => {
  const r = await fetch(api + path, { method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return r;
};
const json = async (m, p, b) => (await call(m, p, b)).json();
// Post scheduled input; the input queue answers 409 while an earlier sequence is still playing.
const postInput = async (events) => {
  for (let i = 0; i < 120; i++) {
    try { await call("POST", "/input/sequence", { events }); return; } catch (e) { if (!/409/.test(e.message)) { console.error(e.message); return; } }
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.error("input queue busy for 2 minutes; events dropped");
};
const dump = async () => new Uint8Array(await (await call("GET", `/memory/${DATA}/${DATA_END - DATA}`)).arrayBuffer());
await mkdir(out, { recursive: true });
await writeFile(`${out}/build.json`, JSON.stringify({ build: B.id }));
let status = await json("GET", "/debug/status");
if (!status.debugging) await json("POST", "/debug/pause");
await call("DELETE", "/debug/breakpoints");
for (const offset of [...Object.values(POINTS), ...EXTRA]) await json("POST", "/debug/breakpoints", { type: "execute", segment: 0x158, offset });
const log = [];
const hits = {};
const pending = schedule.map((s) => ({ ...s }));
let seq = 0, idle = 0;
// "at": "start" entries are posted right after arming (e.g. ESC to skip INTRO).
for (const s of pending.filter((p) => p.at === "start")) { s.done = true; setTimeout(() => postInput(s.events), s.delay_ms ?? 0); }
for (;;) {
  const resumed = await json("POST", "/debug/continue");
  let w;
  for (;;) {
    w = await json("GET", `/debug/wait?since_stop_id=${resumed.resumed_from_stop_id}&timeout_ms=15000`);
    if (w.satisfied) break;
    if (++idle > IDLE_WAITS) { await writeFile(`${out}/menu.json`, JSON.stringify(log, null, 1)); throw new Error(`no stop for ${IDLE_WAITS / 4} minutes`); }
    console.log("waiting…", JSON.stringify((await json("GET", "/status")).program));
  }
  idle = 0;
  const name = label[w.linear_eip] ?? `0x${w.linear_eip.toString(16)}`;
  const n = (hits[name] = (hits[name] ?? 0) + 1);
  const g = w.registers;
  const row = { seq, name, hit: n, stop: w.stop_id, cs: g.cs, eax: g.eax, ebx: g.ebx, ecx: g.ecx, edx: g.edx, esi: g.esi, edi: g.edi, ebp: g.ebp, esp: g.esp };
  if (name === "mouse") row.event = { mask: g.eax & 0xffff, buttons: g.ebx & 0xffff, x: g.ecx & 0xffff, y: g.edx & 0xffff };
  if (!NO_DUMP.has(name) || (dumpFrames && FRAMES.has(name))) {
    row.file = `${String(seq).padStart(5, "0")}.${name}.mem`;
    await writeFile(`${out}/${row.file}`, await dump());
  }
  if (frames && (FRAMES.has(name) || name === "enterScreen" || name === "debrief")) {
    const tag = `${String(seq).padStart(5, "0")}.${name}`;
    await writeFile(`${out}/${tag}.png`, new Uint8Array(await (await call("GET", "/video/frame?format=png&mode=raw")).arrayBuffer()));
    const back = new DataView((await (await call("GET", `/memory/${BACK}/4`)).arrayBuffer())).getUint32(0, true);
    await writeFile(`${out}/${tag}.back`, new Uint8Array(await (await call("GET", `/memory/${back}/64000`)).arrayBuffer()));
    row.frame = tag;
  }
  if (name === "key") row.scancode = g.eax & 0xff; // byte the ISR is about to store at 0x1DBCF9 ([WF] title draft; memory still holds the previous value)
  log.push(row);
  if (!FRAMES.has(name) || n % 100 === 1) console.log(`${seq}\t${name}#${n}${row.event ? " " + JSON.stringify(row.event) : ""}${name === "enterScreen" ? " state " + (g.eax & 0xff) : ""}`);
  seq++;
  for (const s of pending.filter((p) => !p.done && p.at === name && p.hit === n)) {
    s.done = true;
    row.input = s.events;
    setTimeout(() => postInput(s.events), s.delay_ms ?? 0);
  }
  if (name === untilName && n === Number(untilHit)) break;
  if (!FRAMES.has(name) || seq % 200 === 0) await writeFile(`${out}/menu.json`, JSON.stringify(log, null, 1));
}
await writeFile(`${out}/menu.json`, JSON.stringify(log, null, 1));
const counts = Object.entries(hits).map(([k, v]) => `${k} ${v}`).join(", ");
console.log(`parked at ${untilName}#${untilHit}; stops: ${counts}`);
