// [WF] DRAFT: whole-region replay of the front-end screens (drafts/frontend/screens.js)
// against a tools/oracle-menu.js recording.
//   node tools/replay-menu.js [trace-dir] [--chain] [--verbose] [--image game/CD/Syndicate.bin]
// Default mode: for every consecutive pair of dumps (k -> k+1) start from dump
// k, apply the mouse events logged between them, run the JS for that segment
// and diff the whole data region 0x204030..0x234662 against dump k+1.
// --chain: one closed loop from the first main-menu dump to 0x1C4221; the JS
// state is never reset, and it is compared with every dump on the way.
// Environment inputs (per segment, from the recording; see screens.js header):
// DOS file handle 0x20FE00, malloc results (slots of the 0x208FDC table),
// Watcom heap bookkeeping 0x20FFF4..0x210023. Extra exclusions beyond
// tools/lib/exclusions.js: 0x20FE1C (FLIC wall-clock word).
import { readFile } from "node:fs/promises";
import { mainImage } from "../src/engine/exe.js";
import { Machine, DATA_ADDRESS } from "../src/engine/sim/machine.js";
import { context } from "../src/engine/sim/step.js";
import { Disc } from "../src/disc.js";
import { loadAssets } from "../src/engine/assets.js";
import { isExcluded } from "./lib/exclusions.js";
import * as S from "../src/engine/frontend/screens.js";
import { MENU1_INPUTS as MENU1 } from "./fixtures/menu1-inputs.js";

const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : f; };
const image = opt("--image", "game/CD/Syndicate.bin");
const chain = args.includes("--chain");
const toMission = opt("--to-mission", null);
// --inputs file.json: environment fixture of the trace (tools/menu-inputs.js); default menu1's.
const inputsPath = opt("--inputs", null);
// --start file.mem: start the closed loop from this machine state (e.g. the
// JS boot -> new game -> title chain, tools/check-title.js --save-chain) instead of the dump.
const startPath = opt("--start", null);
// --from-seq N: start the closed loop at dump seq N (an enterScreen stop) instead of the first one.
const fromSeq = opt("--from-seq", null);
const MENU1_INPUTS = inputsPath ? JSON.parse(await readFile(inputsPath, "utf8")) : MENU1;
const dosSelectorArg = opt("--dos-selector", null);
// --assume-ail N: diagnostic only, answer unrecorded sound-status reads with N.
const assumeAil = opt("--assume-ail", null);
const verbose = args.includes("--verbose");
// --poison: before each transition segment, fill bytes the JS writes before
// reading (FLIC player words, cursor/flag words, ACCEPT outputs) with 0xA5,
// so a write whose value was already in dump k is still tested.
const poison = args.includes("--poison");
const FLIC = [[0x20fe04, 0x0e], [0x20fe14, 2], [0x20fe1e, 2], [0x20fe22, 6], [0x20fe5e, 2], [0x2093c8, 2], [0x2093ae, 1]];
const CURSOR = [[0x209094, 2], [0x20909c, 2]];
const poisonFor = (a, b) => {
  if (a.name === "acceptTick") return [...FLIC, ...CURSOR, [0x214acc, 4], [0x209094, 4], [0x20909c, 4]];
  if (b.name === "acceptTick") return []; // stops at 0x1D6010, before any write
  if (a.name === "mapFrame") return [...FLIC, ...CURSOR, [0x214b66, 1], [0x214b5e, 2], [0x214c58, 0x492]];
  if (a.name === "enterScreen") return [...FLIC, ...CURSOR, [0x209094, 4], ...(b.name === "briefFrame" ? [[0x209388, 4], [0x218138, 0x1c52a]] : [])];
  return [...FLIC, ...CURSOR];
};
const dir = args.find((a) => !a.startsWith("--")) ?? "game/traces/menu1";

const EXTRA = [{ from: 0x20fe1c, to: 0x20fe1e, why: "FLIC player DOS-clock word (INT 21h/2Ch, wall time)" }];
const ignore = (a) => isExcluded(a) || EXTRA.some((r) => a >= r.from && a < r.to);

const disc = new Disc(new Uint8Array(await readFile(image)));
const ctx0 = context(mainImage(new Uint8Array(await readFile("game/exe/MAIN.EXE"))), await loadAssets(disc));
const files = new Map();
for (const path of disc.files.keys()) {
  const m = path.match(/^SYNDICAT\/(DATA\/[^/]+)$/);
  if (m) files.set(m[1].toLowerCase(), await disc.raw(path));
}
const log = JSON.parse(await readFile(`${dir}/menu.json`, "utf8"));
const dumps = log.filter((r) => r.file);
const cache = new Map();
const dump = async (r) => { if (!cache.has(r.file)) cache.set(r.file, new Uint8Array(await readFile(`${dir}/${r.file}`))); return cache.get(r.file); };
const rd32 = (b, a) => new DataView(b.buffer, b.byteOffset).getUint32(a - DATA_ADDRESS, true);
const rd8 = (b, a) => b[a - DATA_ADDRESS];

// Heap bytes after the last RNC body of a segment (bit-reader prefetch), found
// by search for game/traces/menu1 (map entry unpacks MMINLOGO.DAT last): only
// bits 2..7 of each byte reach the state, so the low bits are unknown.
// Same value on menu1 and menu2 (two cold boots): keyed by segment kind.
const RNC_TAIL_MAP_ENTRY = [0x48, 0x48, 0, 0]; // map entry (0x1EBF20(2) -> first map frame)
// Environment inputs of a segment, read from its target dump.
function envFrom(post, a, b) {
  const heapGlobals = {};
  for (let a = 0x20fff4; a < 0x210024; a += 4) heapGlobals[a] = rd32(post, a);
  const alloc = [];
  for (let r = 0x208fdc; rd32(post, r + 0x1c) !== 0; r += 0x2c) alloc.push(rd32(post, rd32(post, r + 0x1c)));
  return { dosHandle: rd32(post, 0x20fe00), heapGlobals, alloc, rncTail: a.name === "enterScreen" && b.name === "mapFrame" ? RNC_TAIL_MAP_ENTRY : undefined };
}
// Events between two dumps; a press whose latch survives into the target
// frame dump arrived after that iteration's latch checks ("late").
// In --chain mode the phase comes from MENU1_INPUTS.late instead.
function eventsBetween(a, b, post) {
  const early = [], late = [];
  for (const r of log.slice(a.seq + 1, b.seq)) {
    if (r.name === "key") { early.push({ key: r.eax & 0xff }); continue; } // EAX at 0x1DBCF9 (logged scancode was read before the store)
    if (r.name !== "mouse") continue;
    const e = { mask: r.event.mask, x: r.event.x, y: r.event.y };
    const frameToFrame = a.name === b.name && /Frame$/.test(a.name);
    if (chain ? MENU1_INPUTS.late.includes(r.seq) : frameToFrame && e.mask & 2 && rd8(post, 0x214b6f) === 1) late.push(e);
    else early.push(e);
  }
  return { early, late };
}
const screenOf = { mapFrame: "map", briefFrame: "brief", teamFrame: "team" };
const frameFn = { map: S.mapFrame, brief: S.briefFrame, team: S.teamFrame };
// Run the JS for segment a -> b on machine m. Returns a label.
// next: the state the JS itself chose for the coming 0x1EBF20 (chain mode);
// per-segment mode reads it from the dump's [ESP+4] at 0x1EBF20.
let next = null;
function runSegment(m, ctx, a, b, ev, pre) {
  const sa = screenOf[a.name], sb = screenOf[b.name];
  if (sa && a.name === b.name) {
    const r = frameFn[sa](m, ctx, ev.early, { late: ev.late });
    if (r !== null) throw new Error(`${sa} frame exited (${r}) but the recording stayed`);
    return `${sa} frame`;
  }
  if (sa && b.name === "enterScreen") {
    const r = frameFn[sa](m, ctx, ev.early, { late: ev.late });
    if (r === null) throw new Error(`${sa} frame did not exit`);
    S.screenExit(m, ctx, sa, r);
    next = r;
    return `${sa} -> exit ${r}`;
  }
  if (a.name === "enterScreen") {
    const state = pre ? new DataView(pre.buffer).getUint32(a.esp + 4 - DATA_ADDRESS, true) : next; // [ESP+4] at 0x1EBF20
    if (state === null) throw new Error("no state for 0x1EBF20");
    if (b.name === "enterScreen") { if (state !== 0) throw new Error(`state ${state} -> enterScreen`); next = S.mainMenuSegment(m, ctx, ev.early); return `enter ${state} (main menu) -> click`; }
    S.enterScreen(m, ctx, state, ev.early);
    return `enter ${state} -> first ${b.name}`;
  }
  if (a.name === "teamFrame" && b.name === "acceptTick") {
    const r = S.teamFrame(m, ctx, ev.early, { late: ev.late });
    if (r !== "accept") throw new Error("team frame did not reach ACCEPT");
    return "team -> ACCEPT 0x1D6010";
  }
  if (a.name === "acceptTick" && b.name === "frontendExit") { S.teamAccept(m, ctx); return "ACCEPT -> 0x1C4221"; }
  return null;
}
// Live front-end stack frames [ESP of the target stop, 0x217DB8) lie inside
// the "dead stack" exclusion; their differing bytes (screen locals, not
// modelled) are counted separately in stack.
const stack = { bytes: 0, segments: 0 };
function diff(m, post, esp) {
  const lines = [];
  let n = 0, st = 0;
  for (let a = esp; a < 0x217db8; a++) if (m.bytes[a - DATA_ADDRESS] !== post[a - DATA_ADDRESS]) st++;
  if (st) { stack.bytes += st; stack.segments++; }
  for (let i = 0; i < post.length; i++) {
    const a = DATA_ADDRESS + i;
    if (m.bytes[i] === post[i] || ignore(a)) continue;
    n++;
    if (lines.length < 12) lines.push(`0x${a.toString(16)} js ${m.bytes[i]} oracle ${post[i]}`);
  }
  return { n, lines };
}
const newCtx = () => ({ ...ctx0, files, frontend: { env: {}, session: { heap: new Map() } } });

const groups = new Map(); // label kind -> {exact, differing, stopped, first lines}
const add = (kind, res, tag) => {
  const g = groups.get(kind) ?? { exact: 0, differing: 0, stopped: 0, bytes: 0, notes: [] };
  if (res.error) { g.stopped++; if (g.notes.length < 3) g.notes.push(`${tag}: ${res.error}`); }
  else if (res.n) { g.differing++; g.bytes += res.n; if (g.notes.length < 3) g.notes.push(`${tag}: ${res.n} bytes; ${res.lines.slice(0, 6).join("; ")}`); }
  else g.exact++;
  groups.set(kind, g);
};
const kindOf = (label) => label.replace(/enter \d+/, "enter").replace(/exit \d+/, "exit");

if (!chain) {
  for (let k = 0; k + 1 < dumps.length; k++) {
    const a = dumps[k], b = dumps[k + 1];
    const pre = await dump(a), post = await dump(b);
    const m = new Machine(pre);
    if (poison && a.name !== b.name) for (const [p, n] of poisonFor(a, b)) for (let i = 0; i < n; i++) m.setU8(p + i, 0xa5);
    const ctx = newCtx();
    ctx.frontend.env = envFrom(post, a, b);
    const ev = eventsBetween(a, b, post);
    let label, res;
    try {
      label = runSegment(m, ctx, a, b, ev, pre);
      if (label === null) { label = `uncovered ${a.name} -> ${b.name}`; res = { error: "not modelled here" }; }
      else res = diff(m, post, b.esp);
    } catch (e) { label ??= `${a.name} -> ${b.name}`; res = { error: e.message }; }
    const tag = `${a.seq}->${b.seq}`;
    add(kindOf(label), res, tag);
    if (verbose) console.log(tag, label, res.error ?? `${res.n} differing`, ...(res.lines ?? []));
  }
  console.log(`${dir}: per-segment whole-region replay (exclusions: tools/lib/exclusions.js + ${EXTRA.map((r) => `0x${r.from.toString(16)}`).join(", ")})`);
} else {
  const start = fromSeq !== null ? dumps.findIndex((r) => r.seq === Number(fromSeq)) : dumps.findIndex((r) => r.name === "enterScreen");
  const end = dumps.findIndex((r) => r.name === "frontendExit");
  const m = new Machine(startPath ? new Uint8Array(await readFile(startPath)) : await dump(dumps[start]));
  const ctx = newCtx();
  let firstFail = null;
  for (let k = start; k < end; k++) {
    const a = dumps[k], b = dumps[k + 1];
    const post = await dump(b); // used only for the diff (and nothing else) in this mode
    ctx.frontend.env = { dosHandle: MENU1_INPUTS.dosHandle, ...(MENU1_INPUTS.segments[a.seq] ?? {}) };
    const ev = eventsBetween(a, b, null);
    let label, res;
    try {
      if (k === start && startPath) next = 0; // title path: [0x2095C0] = 3 -> title -> case 2 -> 0x1EBF20(0) ([WF] MAP dispatcher table)
      label = runSegment(m, ctx, a, b, ev, k === start && !startPath ? await dump(a) : null);
      res = label === null ? { error: "not modelled" } : diff(m, post, b.esp);
    } catch (e) { label ??= `${a.name} -> ${b.name}`; res = { error: e.message }; }
    add(`chain: ${kindOf(label)}`, res, `${a.seq}->${b.seq}`);
    if ((res.error || res.n) && !firstFail) firstFail = `${a.seq}->${b.seq} ${label}: ${res.error ?? res.n + " bytes " + res.lines.join("; ")}`;
    if (res.error) break;
  }
  console.log(`${dir}: closed loop from dump ${dumps[start].seq} (enterScreen) to ${dumps[end].seq} (0x1C4221); first deviation: ${firstFail ?? "none"}`);
  // --to-mission <mission-trace>: keep the same machine running past 0x1C4221:
  // brackets 0x1D77E0 + 0x1D9720, mission-start load 0x1D92EB, mission setup
  // 0x1D9362 -> pass 0, then the mission passes recorded right after this
  // session (oracle-menu pass0 dumps), all closed loop.
  if (toMission && !firstFail) {
    const { run1D77E0, run1D9720 } = await import("../src/engine/frontend/brackets.js");
    const { run1D92EB } = await import("../src/engine/frontend/startload.js");
    const { missionStart } = await import("../src/engine/sim/missionstart.js");
    const { step } = await import("../src/engine/sim/step.js");
    const { BOOT2_STARTLOAD } = await import("./fixtures/boot2-startload-inputs.js");
    const { START1_INPUTS } = await import("./fixtures/start1-inputs.js");
    const at = (name) => dump(dumps.find((r) => r.name === name));
    const regsAt = (name) => log.find((r) => r.name === name);
    const check = async (label, want) => { const r = diff(m, want, 0); console.log(`  chain: ${label}: ${r.n} differing bytes${r.n ? " " + r.lines.slice(0, 8).join("; ") : ""}`); return r.n; };
    let bad = 0;
    const heapAfterFree = {};
    const c = await at("bracketB");
    for (let x = 0x20fff4; x < 0x210024; x += 4) heapAfterFree[x] = new DataView(c.buffer, c.byteOffset).getUint32(x - DATA_ADDRESS, true);
    run1D77E0(m, { brackets: { heapAfterFree } });
    bad += await check("0x1C4221 -> 0x1C422E (0x1D77E0)", c);
    run1D9720(m, { brackets: { heapAfterFree } });
    bad += await check("-> 0x1C4233 (0x1D9720)", await at("bracketC"));
    const r = regsAt("missionStart");
    ctx.regs = { esi: r.esi, ebx: r.ebx }; // stack arguments of 0x1D92E0 (loaded at 0x1D92E2/0x1D92E6)
    ctx.startLoad = BOOT2_STARTLOAD;
    ctx.files = files;
    ctx.missionStart = { ...START1_INPUTS, dosAlloc: [{ ...START1_INPUTS.dosAlloc[0], selector: Number(dosSelectorArg ?? MENU1_INPUTS.dosSelector ?? 0x1e0) }] };
    run1D92EB(m, ctx);
    bad += await check("-> 0x1D9362 (0x1D92EB)", await at("setupDone"));
    missionStart(m, ctx);
    bad += await check("-> first pass 0x1C428E (missionStart)", await at("pass0"));
    let loop = 0, passes = 0, passBad = 0;
    // Mission passes: from the same log ("same": pass0 stops after the first,
    // with the sound-status reads (ail) and mouse events logged between them),
    // or from a separate oracle-menu directory without statuses.
    const sameLog = toMission === "same";
    const p0 = log.filter((r) => r.name === "pass0");
    const passRows = sameLog ? p0.slice(1) : null;
    for (let k = 0; ; k++) {
      let want, between = [];
      if (sameLog) {
        if (k >= passRows.length) break;
        want = await dump(passRows[k]);
        const lo = (k ? passRows[k - 1] : p0[0]).seq, hi = passRows[k].seq;
        between = log.filter((r) => r.seq > lo && r.seq < hi);
      } else {
        const f = `${toMission}/${String(k).padStart(5, "0")}.pass0.mem`;
        try { want = new Uint8Array(await readFile(f)); } catch { break; }
      }
      const statuses = between.filter((r) => r.name === "ail").map((r) => r.eax);
      const mouse = between.filter((r) => r.name === "mouse").map((r) => r.event);
      const next = loop === 3 ? 3 : loop + 1;
      try {
        step(m, ctx, { loop: next, prevLoop: loop, mouse, ail: { sampleStatus() { if (statuses.length) return statuses.shift(); if (assumeAil === null) throw new Error("no recorded sound status"); return Number(assumeAil); }, setSampleAddress() {}, startSample() {} } });
      } catch (e) { console.log(`  chain: mission pass ${k + 1}: STOPPED ${e.message}`); bad++; break; }
      if (statuses.length) console.log(`  chain: mission pass ${k + 1}: ${statuses.length} recorded sound statuses unused`);
      loop = next; passes++;
      const n = diff(m, want, 0).n; if (n) { passBad++; if (passBad < 4) console.log(`  chain: mission pass ${k + 1}: ${n} differing bytes`); }
    }
    console.log(`  chain: mission passes 1..${passes}: ${passes - passBad} exact`);
    bad += passBad;
    console.log(`closed loop main menu -> mission pass ${passes}: ${bad ? "DIFFERS" : "exact"}`);
  }
}
console.log(`  live front-end stack locals [ESP, 0x217DB8) inside the dead-stack exclusion, not modelled: ${stack.bytes} bytes over ${stack.segments} segments`);
for (const [kind, g] of groups) {
  console.log(`  ${kind}: ${g.exact} exact, ${g.differing} differing (${g.bytes} bytes), ${g.stopped} stopped`);
  for (const n of g.notes) console.log(`      ${n}`);
}
