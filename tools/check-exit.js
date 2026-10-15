// [WF] Offline check of drafts/exit/exit.js against an oracle-menu recording
// of a mission exit (default game/traces/menu3: ESC abort -> debrief -> map).
//   node tools/check-exit.js [trace] [--poison] [--image game/CD/Syndicate.bin]
// 1. Per segment, for each consecutive dump pair missionExit -> ... -> first
//    mapFrame: start from dump k, run the JS, diff the whole data region vs
//    dump k+1 (exclusions: tools/lib/exclusions.js + 0x20FE1C FLIC wall-clock
//    word). --poison: rerun every segment with each byte whose first access
//    is a JS write set to 0xA5 beforehand (so same-value writes are tested).
// 2. Closed loop: one machine from the missionExit dump through every segment
//    to the first mapFrame dump, compared at every dump on the way.
// Environment inputs come from the target dump of each segment (heap/DPMI
// pointers, Watcom heap words, DOS handle), as tools/replay-menu.js does;
// RNC tails are the per-kind constants fitted earlier (title.js / screens.js).
import { readFile } from "node:fs/promises";
import { Machine, DATA_ADDRESS } from "../src/engine/sim/machine.js";
import { Disc } from "../src/disc.js";
import { isExcluded } from "./lib/exclusions.js";
import * as S from "../src/engine/frontend/screens.js";
import * as X from "../src/engine/frontend/exit.js";

const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : f; };
const image = opt("--image", "game/CD/Syndicate.bin");
const poison = args.includes("--poison");
const dir = args.find((a) => !a.startsWith("--")) ?? "game/traces/menu3";
const hex = (n) => "0x" + n.toString(16);
const ignore = (a) => isExcluded(a) || (a >= 0x20fe1c && a < 0x20fe1e);

const disc = new Disc(new Uint8Array(await readFile(image)));
const files = new Map();
for (const path of disc.files.keys()) {
  const mm = path.match(/^SYNDICAT\/(DATA\/[^/]+)$/);
  if (mm) files.set(mm[1].toLowerCase(), await disc.raw(path));
}
const log = JSON.parse(await readFile(`${dir}/menu.json`, "utf8"));
const all = log.filter((r) => r.file);
const from = all.findIndex((r) => r.name === "missionExit");
const to = all.findIndex((r, i) => i > from && r.name === "mapFrame");
const dumps = all.slice(from, to < 0 ? all.length : to + 1); // a recording without map frames: up to its last dump
const cache = new Map();
const dump = async (r) => { if (!cache.has(r.file)) cache.set(r.file, new Uint8Array(await readFile(`${dir}/${r.file}`))); return cache.get(r.file); };
const u32 = (b, a) => new DataView(b.buffer, b.byteOffset).getUint32(a - DATA_ADDRESS, true);
const u16 = (b, a) => new DataView(b.buffer, b.byteOffset).getUint16(a - DATA_ADDRESS, true);

// ------------------------------------------------------------ environment and events
const RNC_TAIL_PROLOGUE = [0x00, 0xc7, 0x01, 0x00]; // sound-1.tab last unpack (tools/check-title.js)
const RNC_TAIL_MAP_ENTRY = [0x48, 0x48, 0, 0]; // MMINLOGO.DAT last unpack (tools/replay-menu.js)
function envFrom(post, a, b) {
  const heapGlobals = {};
  for (let x = 0x20fff4; x < 0x210024; x += 4) heapGlobals[x] = u32(post, x);
  const alloc = [];
  let dosAlloc;
  const tables = a.name === "campaign" ? [0x20f9b4, 0x20fb40] : a.name === "enterScreen" && b.name === "mapFrame" ? [0x208fdc] : [];
  for (const t of tables)
    for (let r = t; u32(post, r + 0x1c) !== 0; r += 0x2c) {
      const v = u32(post, u32(post, r + 0x1c));
      if (post[r + 0x28 - DATA_ADDRESS] & 1) dosAlloc = { segment: v >>> 4, selector: u16(post, r + 0x2a) };
      else alloc.push(v);
    }
  const rncTail = a.name === "campaign" ? RNC_TAIL_PROLOGUE : tables[0] === 0x208fdc ? RNC_TAIL_MAP_ENTRY : undefined;
  return { ctxEnv: { heapGlobals, alloc, dosAlloc, dosHandle: u32(post, 0x20fe00), rncTail }, heapAfterFree: heapGlobals };
}
function eventsBetween(a, b) {
  const ev = [];
  for (const r of log.filter((r) => r.seq > a.seq && r.seq < b.seq)) {
    if (r.name === "key") ev.push({ key: r.eax & 0xff });
    else if (r.name === "mouse") ev.push({ mask: r.event.mask, x: r.event.x, y: r.event.y });
  }
  return ev;
}
const stackArg = (b, r) => u32(b, r.esp + 4); // [ESP+4] at a function entry stop

// ------------------------------------------------------------ one segment
// carry: values the JS itself passes on (closed loop); per-segment mode reads them from the dumps.
async function runSegment(m, a, b, carry, closed) {
  const post = await dump(b);
  const env = envFrom(post, a, b);
  const ctx = { files, frontend: { env: env.ctxEnv, session: { heap: new Map() } }, brackets: { heapAfterFree: env.heapAfterFree } };
  const ev = eventsBetween(a, b);
  const pre = closed ? null : await dump(a);
  const k = `${a.name} -> ${b.name}`;
  if (a.name === "missionExit" && b.name === "exitTail") { X.missionExitTail(m, ctx); return "missionExitTail 0x1C4319->0x1C432C"; }
  if (a.name === "exitTail" && b.name === "persist") { carry.p = X.exitToPersist(m); return "0x1C432C->0x1D8700"; }
  if (a.name === "persist" && b.name === "campaign") { X.run1D8700(m, closed ? carry.p : stackArg(pre, a)); return "0x1D8700 persistence"; }
  if (a.name === "campaign" && b.name === "enterScreen") { carry.state = X.campaignToFrontEnd(m, ctx, ev); return `0x1EBFB0 + re-entry -> 0x1EBF20(${carry.state})`; }
  if (a.name === "enterScreen" && b.name === "debrief") { X.debriefEntry(m, ctx, closed ? carry.state : stackArg(pre, a), ev); return "0x1EBF20(8) -> 0x1CD020"; }
  if (a.name === "debrief" && b.name === "enterScreen") { carry.state = X.debrief(m, ctx, ev); return `debrief -> 0x1EBF20(${carry.state})`; }
  if (a.name === "enterScreen" && b.name === "mapFrame") {
    const st = closed ? carry.state : stackArg(pre, a);
    if (st !== 2) throw new Error(`entry state ${st}, expected 2`);
    S.enterScreen(m, ctx, 2, ev);
    return "0x1EBF20(2) -> first map frame (screens.js)";
  }
  throw new Error(`uncovered segment ${k}`);
}
function diff(bytes, post) {
  const out = [];
  for (let i = 0; i < post.length; i++) if (bytes[i] !== post[i] && !ignore(DATA_ADDRESS + i)) out.push(DATA_ADDRESS + i);
  return out;
}
const show = (bytes, post, list) => list.slice(0, 10).map((a) => `${hex(a)} js ${bytes[a - DATA_ADDRESS]} live ${post[a - DATA_ADDRESS]}`).join("; ");

// Machine recording the first access (r/w) of every byte, incl. DataView accesses (as tools/check-title.js).
class Tracking extends Machine {
  constructor(bytes) {
    super(bytes);
    this.first = new Map();
    const self = this, raw = this.view;
    this.view = new Proxy(raw, { get(t, p) { const v = t[p]; if (typeof v !== "function") return v; if (/^get/.test(p)) self.mode = "r"; else if (/^set/.test(p)) self.mode = "w"; return (...x) => { try { return v.apply(t, x); } finally { self.mode = null; } }; } });
  }
  offset(address, width) {
    const p = super.offset(address, width);
    if (this.mode) for (let i = 0; i < width; i++) if (!this.first.has(address + i)) this.first.set(address + i, this.mode);
    return p;
  }
  u8(a) { this.mode = "r"; try { return super.u8(a); } finally { this.mode = null; } }
  i16(a) { this.mode = "r"; try { return super.i16(a); } finally { this.mode = null; } }
  u16(a) { this.mode = "r"; try { return super.u16(a); } finally { this.mode = null; } }
  setU8(a, v) { this.mode = "w"; try { return super.setU8(a, v); } finally { this.mode = null; } }
  setU16(a, v) { this.mode = "w"; try { return super.setU16(a, v); } finally { this.mode = null; } }
}

let failures = 0;
console.log(`${dir}: dumps ${dumps.map((r) => `${r.seq}.${r.name}`).join(", ")}`);
console.log(`1. per segment (exclusions: tools/lib/exclusions.js + 0x20fe1c)${poison ? ", with --poison" : ""}`);
for (let k = 0; k + 1 < dumps.length; k++) {
  const a = dumps[k], b = dumps[k + 1], pre = await dump(a), post = await dump(b);
  const live = diff(pre, post).length;
  let line;
  try {
    const m = new Tracking(pre);
    const label = await runSegment(m, a, b, {}, false);
    const bad = diff(m.bytes, post);
    line = `   ${a.seq}->${b.seq} ${label}: ${live} bytes change live, ${bad.length} mismatches${bad.length ? " " + show(m.bytes, post, bad) : ""}`;
    if (bad.length) failures++;
    if (poison) {
      const p = Uint8Array.from(pre);
      let n = 0;
      for (const [x, mode] of m.first) if (mode === "w") { p[x - DATA_ADDRESS] = 0xa5; n++; }
      const m2 = new Machine(p);
      await runSegment(m2, a, b, {}, false);
      const bad2 = diff(m2.bytes, post);
      line += `; poisoned (${n} write-first bytes): ${bad2.length} mismatches${bad2.length ? " " + show(m2.bytes, post, bad2) : ""}`;
      if (bad2.length) failures++;
    }
  } catch (e) { line = `   ${a.seq}->${b.seq} ${a.name} -> ${b.name}: STOPPED ${e.message}`; failures++; }
  console.log(line);
}

console.log(`2. closed loop from ${dumps[0].seq}.${dumps[0].name} to ${dumps.at(-1).seq}.${dumps.at(-1).name}`);
{
  const m = new Machine(await dump(dumps[0]));
  const carry = {};
  let firstDev = null;
  for (let k = 0; k + 1 < dumps.length; k++) {
    const a = dumps[k], b = dumps[k + 1], post = await dump(b);
    try {
      const label = await runSegment(m, a, b, carry, true);
      const bad = diff(m.bytes, post);
      console.log(`   at ${b.seq}.${b.name} (${label}): ${bad.length} differing bytes${bad.length ? " " + show(m.bytes, post, bad) : ""}`);
      if (bad.length && !firstDev) firstDev = `${b.seq}.${b.name}`;
    } catch (e) { console.log(`   ${a.seq}->${b.seq}: STOPPED ${e.message}`); firstDev ??= `${a.seq}->${b.seq} stopped`; break; }
  }
  console.log(`   closed loop missionExit -> first mapFrame: ${firstDev ? "DIFFERS (first at " + firstDev + ")" : "exact"}`);
  if (firstDev) failures++;
}
process.exit(failures ? 1 : 0);
