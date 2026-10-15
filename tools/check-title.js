// [WF] Offline check of drafts/title/title.js (0x1C4217 -> first 0x1EBF20 entry).
//   node tools/check-title.js [--image game/CD/Syndicate.bin] [--exe game/exe/MAIN.EXE] [traces...]
// Default traces: game/traces/menu1 game/traces/menu2 (oracle-menu recordings).
// Per trace:
//  1. newgame dump -> title() -> whole-region diff vs enterScreen #1 dump
//     (exclusions: tools/lib/exclusions.js + 0x20FE1C FLIC wall-clock word).
//  2. --poison: same run with every byte whose first access is a write set to 0xA5.
//  3. sensitivity: title skip frame and event phases that the dump cannot see.
//  4. chain: bootState (session's own boot dump as env source, as tools/check-boot.js)
//     -> enterGame -> newGame -> title -> diff vs enterScreen #1.
// Environment inputs come from the target dump only (like tools/menu-inputs.js).
import { readFile } from "node:fs/promises";
import { Machine, DATA_ADDRESS, DATA_END } from "../src/engine/sim/machine.js";
import { isExcluded } from "./lib/exclusions.js";
import { Disc } from "../src/disc.js";
import { newGame } from "../src/engine/frontend/newgame.js";
import { bootState, enterGame } from "../src/engine/frontend/boot.js";
import { title } from "../src/engine/frontend/title.js";

const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : f; };
const imagePath = opt("--image", "game/CD/Syndicate.bin");
const exePath = opt("--exe", "game/exe/MAIN.EXE");
// --save-chain: write the JS state at enterScreen #1 of the boot chain to
// <trace>/js-enterScreen1.mem (input for replay-menu --chain --start).
const saveChain = args.includes("--save-chain");
// --zero-env: replace the boot environment ranges (AIL/Watcom runtime, argv, stack) with zeros,
// to test that no ported code depends on them.
const zeroEnv = args.includes("--zero-env");
const traces = args.filter((a) => !a.startsWith("--"));
if (!traces.length) traces.push("game/traces/menu1", "game/traces/menu2");
const hex = (n) => "0x" + n.toString(16);
const ignore = (a) => isExcluded(a) || (a >= 0x20fe1c && a < 0x20fe1e);
let failures = 0;

const disc = new Disc(new Uint8Array(await readFile(imagePath)));
const files = new Map();
for (const path of disc.files.keys()) {
  const mm = path.match(/^SYNDICAT\/(DATA\/[^/]+)$/);
  if (mm) files.set(mm[1].toLowerCase(), await disc.raw(path));
}
const exe = new Uint8Array(await readFile(exePath));

// Machine recording the first access (r/w) of every byte, including 32-bit view accesses.
class Tracking extends Machine {
  constructor(bytes) {
    super(bytes);
    this.first = new Map();
    const self = this, raw = this.view;
    this.view = new Proxy(raw, {
      get(t, p) {
        const v = t[p];
        if (typeof v !== "function") return v;
        const mode = /^get/.test(p) ? "r" : /^set/.test(p) ? "w" : null;
        return (...a) => { try { return v.apply(t, a); } finally { self.mode = null; } };
      },
    });
    // the mode must be set before the argument offset() runs: do it in a getter wrapper
    const proxied = this.view;
    this.view = new Proxy(proxied, { get(t, p) { if (/^get/.test(p)) self.mode = "r"; else if (/^set/.test(p)) self.mode = "w"; return t[p]; } });
  }
  offset(address, width) {
    const p = super.offset(address, width);
    if (this.mode) for (let i = 0; i < width; i++) if (!this.first.has(address + i)) this.first.set(address + i, this.mode);
    return p;
  }
  u8(a) { this.mode = "r"; try { return super.u8(a); } finally { this.mode = null; } }
  setU8(a, v) { this.mode = "w"; try { return super.setU8(a, v); } finally { this.mode = null; } }
}
const u32 = (b, a) => new DataView(b.buffer, b.byteOffset).getUint32(a - DATA_ADDRESS, true);
const u16 = (b, a) => new DataView(b.buffer, b.byteOffset).getUint16(a - DATA_ADDRESS, true);
function diff(bytes, post) {
  const out = [];
  for (let i = 0; i < post.length; i++) if (bytes[i] !== post[i] && !ignore(DATA_ADDRESS + i)) out.push(DATA_ADDRESS + i);
  return out;
}
const show = (bytes, post, list) => list.slice(0, 12).map((a) => `${hex(a)} js ${bytes[a - DATA_ADDRESS]} live ${post[a - DATA_ADDRESS]}`).join("; ");

// Environment inputs of the segment, read from the target dump.
function envFrom(post) {
  const alloc = [];
  let dosAlloc;
  for (const t of [0x20f9b4, 0x20fb40])
    for (let r = t; u32(post, r + 0x1c) !== 0; r += 0x2c) {
      const v = u32(post, u32(post, r + 0x1c));
      if (post[r + 0x28 - DATA_ADDRESS] & 1) dosAlloc = { segment: v >>> 4, selector: u16(post, r + 0x2a) };
      else alloc.push(v);
    }
  const heapGlobals = {};
  for (let a = 0x20fff4; a < 0x210024; a += 4) heapGlobals[a] = u32(post, a);
  return { alloc, dosAlloc, heapGlobals, dosHandle: u32(post, 0x20fe00) };
}
// Events logged between the newgame stop and enterScreen #1, with phases.
// Key value = EAX & 0xFF at 0x1DBCF9 (the byte the ISR stores).
function eventsOf(log, phases) {
  const a = log.find((r) => r.name === "newgame"), b = log.find((r) => r.name === "enterScreen");
  const ev = [];
  for (const r of log.slice(a.seq + 1, b.seq)) {
    const phase = phases[r.seq];
    if (r.name === "key") ev.push({ key: r.eax & 0xff, phase, seq: r.seq });
    else if (r.name === "mouse") ev.push({ mask: r.event.mask, x: r.event.x, y: r.event.y, phase, seq: r.seq });
  }
  return { a, b, ev };
}
// Heap bytes after sound-1.tab's moved packed body (last unpack of the segment),
// fitted on menu1 by sweeps: byte 0 = 0x00 (all 8 bits matter), byte 1 = 0xC7,
// byte 2 bits 0..1 = 01 (bits 2..7 no effect), byte 3 no effect. Same on menu2.
const RNC_TAIL = [0x00, 0xc7, 0x01, 0x00];
function run(m, post, events, opts, tail = RNC_TAIL) {
  const ctx = { files, frontend: { env: { ...envFrom(post), rncTail: tail }, session: { heap: new Map() } } };
  title(m, ctx, events, opts);
  return ctx;
}
// Phase assignment per recording (see NOTES.md for why).
function phasesFor(log) {
  const a = log.find((r) => r.name === "newgame"), b = log.find((r) => r.name === "enterScreen");
  const rows = log.slice(a.seq + 1, b.seq).filter((r) => r.name === "key" || r.name === "mouse");
  const p = {};
  const keys = rows.filter((r) => r.name === "key"), presses = rows.filter((r) => r.name === "mouse" && r.event.mask & 2);
  // key press before the title FLIC (the release stop still reads 0x80 = the FLIC start reset), release during it
  for (const r of keys) p[r.seq] = (r.eax & 0x80) ? "title" : "preflic";
  // all mouse presses but the last one (and their releases) before the latch clear 0x1EB769
  const lastPress = presses.length ? presses[presses.length - 1].seq : Infinity;
  for (const r of rows.filter((r) => r.name === "mouse")) p[r.seq] = r.seq < lastPress && presses.length > 1 ? "load" : "wait";
  return p;
}

for (const dir of traces) {
  const log = JSON.parse(await readFile(`${dir}/menu.json`, "utf8"));
  const phases = phasesFor(log);
  const { a, b, ev } = eventsOf(log, phases);
  const pre = new Uint8Array(await readFile(`${dir}/${a.file}`));
  const post = new Uint8Array(await readFile(`${dir}/${b.file}`));
  const k = ev.some((e) => e.phase === "title") ? 1 : null;
  const opts = { titleSkipFrame: k };
  console.log(`== ${dir}: ${a.file} -> ${b.file}; events ${ev.map((e) => `${e.seq}:${e.key !== undefined ? "key " + hex(e.key) : "mouse " + e.mask}@${e.phase}`).join(" ")}; titleSkipFrame ${k}`);
  console.log(`   env: alloc ${envFrom(post).alloc.map(hex).join(" ")}; dosAlloc seg ${hex(envFrom(post).dosAlloc.segment)} sel ${hex(envFrom(post).dosAlloc.selector)}; dosHandle ${envFrom(post).dosHandle}`);
  // 1. plain
  const tail = RNC_TAIL;
  const m = new Tracking(pre);
  let ctx;
  try { ctx = run(m, post, ev, opts, tail); } catch (e) { console.log(`1. STOPPED: ${e.message}`); failures++; continue; }
  const bad = diff(m.bytes, post);
  console.log(`1. title ${a.file} -> ${b.file}: ${diff(pre, post).length} bytes change live (outside exclusions); ${bad.length} mismatches outside exclusions${bad.length ? "; " + show(m.bytes, post, bad) : ""} (title FLIC ${ctx.frontend.titleFrames} frames, rncTail ${tail.map(hex).join(" ")})`);
  if (bad.length) failures++;
  // 2. poison
  const poisoned = Uint8Array.from(pre);
  let np = 0;
  for (const [x, mode] of m.first) if (mode === "w") { poisoned[x - DATA_ADDRESS] = 0xa5; np++; }
  const m2 = new Machine(poisoned);
  run(m2, post, ev, opts, tail);
  const bad2 = diff(m2.bytes, post);
  const unchanged = [...m.first].filter(([x, mode]) => mode === "w" && pre[x - DATA_ADDRESS] === post[x - DATA_ADDRESS]).length;
  console.log(`2. --poison: ${np} write-first bytes set to 0xA5 (${unchanged} of them hold the same value before and after) -> ${bad2.length} mismatches${bad2.length ? "; " + show(m2.bytes, post, bad2) : ""}`);
  if (bad2.length) failures++;
  // 3. sensitivity (diagnostic)
  const frames = ctx.frontend.titleFrames;
  const variants = [];
  if (k !== null) for (const kk of [2, frames >> 1, frames - 1]) variants.push([`titleSkipFrame ${kk}`, ev, { titleSkipFrame: kk }]);
  else variants.push(["title skipped at frame 1 by a preflic click", ev.map((e, i) => (i === 0 ? { ...e, phase: "preflic" } : i === 1 ? { ...e, phase: "preflic" } : e)), { titleSkipFrame: 1 }]);
  variants.push(["all events phase 'wait' (no title skip)", ev.map((e) => ({ ...e, phase: "wait" })), { titleSkipFrame: null }]);
  variants.push(["all events phase 'load'+last press/release 'wait'", ev.map((e, i) => ({ ...e, phase: i < ev.length - 2 ? "load" : "wait" })), { titleSkipFrame: null }]);
  for (const [label, e2, o2] of variants) {
    const mm = new Machine(pre);
    let r;
    try { run(mm, post, e2, o2, tail); const d = diff(mm.bytes, post); r = `${d.length} mismatches${d.length ? "; " + show(mm.bytes, post, d) : ""}`; } catch (e) { r = `stopped: ${e.message}`; }
    console.log(`3. sensitivity: ${label}: ${r}`);
  }
  // 4. chain from the boot dump
  const bootRow = log.find((r) => r.name === "boot");
  const boot = new Uint8Array(await readFile(`${dir}/${bootRow.file}`));
  const d = new Machine(boot);
  const du32 = (x) => (d.u16(x) | (d.u16(x + 2) << 16)) >>> 0;
  const esp = bootRow.esp;
  const ENV = [ // as tools/check-boot.js (causes there)
    [0x20fc20, 0x20fd2a], [0x20fd2a, 0x20fe00], [0x20fff4, 0x210024], [0x210024, 0x210380], [0x215e1c, 0x215e84],
    [0x215e84, 0x215f00], [0x216000, esp - 4], [esp + 0x26, esp + 0x64], [esp + 0x85, esp + 0x88], [esp + 0x88, 0x217e90], [0x217e90, 0x218030],
  ];
  const inputs = {
    env: ENV.map(([f, t]) => ({ at: f, bytes: zeroEnv ? new Uint8Array(t - f) : boot.subarray(f - DATA_ADDRESS, t - DATA_ADDRESS) })),
    int10Regs: [...boot.subarray(esp + 0x64 - DATA_ADDRESS, esp + 0x80 - DATA_ADDRESS)],
    alloc: [du32(0x209398), du32(0x2093a8), du32(0x209338), du32(0x209340), du32(0x214aec)],
    int9Vector: { offset: du32(0x211f3e), selector: d.u16(0x211f42) },
    mouse: { cursorAlloc: du32(0x211f6c) },
    drivers: { sound: d.u8(0x214b7a), music: d.u8(0x214b79) },
    timerSlot: du32(0x211f2c),
    esp,
    rncTail: [0x00, 0xfb, 0x00, 0x00],
  };
  const bctx = { files };
  const cm = bootState(exe, bctx, inputs);
  const bootBad = [];
  for (let i = 0; i < boot.length; i++) if (cm.bytes[i] !== boot[i]) bootBad.push(DATA_ADDRESS + i);
  enterGame(cm, { regs: { ebx: bootRow.ebx, ebp: bootRow.ebp, esp } });
  newGame(cm, {});
  const ngBad = diff(cm.bytes, pre);
  try { run(cm, post, ev, opts, tail); } catch (e) { console.log(`4. chain STOPPED in title: ${e.message}`); failures++; continue; }
  const chainBad = diff(cm.bytes, post);
  console.log(`4. chain bootState(${bootRow.file}) -> newGame -> title: boot ${bootBad.length} mismatches (all bytes), newgame point ${ngBad.length}, enterScreen #1 ${chainBad.length} mismatches outside exclusions${chainBad.length ? "; " + show(cm.bytes, post, chainBad) : ""}`);
  if (bootBad.length || ngBad.length || chainBad.length) failures++;
  if (saveChain) { const { writeFile } = await import("node:fs/promises"); await writeFile(`${dir}/js-enterScreen1.mem`, cm.bytes); }
}
process.exit(failures ? 1 : 0);
