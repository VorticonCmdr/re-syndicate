// [WF] Offline checks of the boot / new-game drafts against live dumps.
//   node tools/check-boot.js [--trace game/traces/boot1] [--snap game/traces/s0fresh.snap]
//        [--image game/CD/Syndicate.bin] [--exe game/exe/MAIN.EXE] [--verbose]
// 1. newGame: <trace>/1db9cd.mem -> enterGame + newGame -> diff whole region vs
//    1c4217.mem (tools/lib/exclusions.js applied). Then again with every byte
//    newGame writes before reading poisoned to 0xA5, so unchanged writes are tested.
// 2. bootState(MAIN.EXE, ctx, inputs) vs 1db9cd.mem. Environment inputs are
//    taken from the dump (ENV_RANGES + the explicit inputs); every other byte
//    must come out of the ported code. Remaining differences are listed.
// 3. newGame's write set vs s0fresh.snap (fresh boot, first mission pass),
//    grouped, with the later writer for each expected difference.
import { readFile } from "node:fs/promises";
import { Machine, DATA_ADDRESS, DATA_END } from "../src/engine/sim/machine.js";
import { isExcluded } from "./lib/exclusions.js";
import { Disc } from "../src/disc.js";
import { newGame } from "../src/engine/frontend/newgame.js";
import { bootState, enterGame, BOOT_ESP } from "../src/engine/frontend/boot.js";

const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : f; };
const trace = opt("--trace", "game/traces/boot1");
const snapPath = opt("--snap", "game/traces/s0fresh.snap");
const imagePath = opt("--image", "game/CD/Syndicate.bin");
const exePath = opt("--exe", "game/exe/MAIN.EXE");
const verbose = args.includes("--verbose");
const hex = (n) => "0x" + n.toString(16);
const tryRead = async (p) => { try { return new Uint8Array(await readFile(p)); } catch { return null; } };
let failures = 0;

// Machine that records the first access (read or write) of every byte.
class Tracking extends Machine {
  constructor(bytes) { super(bytes); this.first = new Map(); this.writes = new Set(); }
  offset(address, width) {
    const p = super.offset(address, width);
    if (this.mode) for (let i = 0; i < width; i++) {
      if (!this.first.has(address + i)) this.first.set(address + i, this.mode);
      if (this.mode === "w") this.writes.add(address + i);
    }
    return p;
  }
  u8(a) { this.mode = "r"; try { return super.u8(a); } finally { this.mode = null; } }
  u16(a) { this.mode = "r"; try { return super.u16(a); } finally { this.mode = null; } }
  i16(a) { this.mode = "r"; try { return super.i16(a); } finally { this.mode = null; } }
  setU8(a, v) { this.mode = "w"; try { return super.setU8(a, v); } finally { this.mode = null; } }
  setU16(a, v) { this.mode = "w"; try { return super.setU16(a, v); } finally { this.mode = null; } }
}
function diff(machineBytes, post, label, filter = (a) => !isExcluded(a)) {
  const out = [];
  for (let i = 0; i < post.length; i++) if (machineBytes[i] !== post[i] && filter(DATA_ADDRESS + i)) out.push(DATA_ADDRESS + i);
  return out;
}
function ranges(list, gap = 1) {
  const r = [];
  for (const a of list) { const l = r[r.length - 1]; if (l && a - l.end <= gap) l.end = a + 1; else r.push({ start: a, end: a + 1 }); }
  return r;
}

// ------------------------------------------------------------ 1. newGame
const pre = await tryRead(`${trace}/1db9cd.mem`);
const post = await tryRead(`${trace}/1c4217.mem`);
let regs = null;
try { regs = JSON.parse(await readFile(`${trace}/1db9cd.regs.json`, "utf8")); } catch {}
let ngWrites = null;
if (pre && post && regs) {
  const changed = diff(pre, post, "", () => true).length;
  const m = new Tracking(pre);
  enterGame(m, { regs });
  m.first.clear(); m.writes.clear();
  newGame(m, {});
  ngWrites = m.writes;
  const bad = diff(m.bytes, post);
  console.log(`1. newGame ${trace}/1db9cd -> 1c4217: ${changed} bytes change in the dump; ${bad.length} mismatches outside exclusions; RNG ${m.u16(0x218138)} (dump ${post[0x218138 - DATA_ADDRESS] | (post[0x218139 - DATA_ADDRESS] << 8)})`);
  for (const a of bad.slice(0, 20)) console.log(`   ${hex(a)} js ${m.bytes[a - DATA_ADDRESS]} live ${post[a - DATA_ADDRESS]}`);
  if (bad.length) failures++;
  // Poisoned rerun: bytes whose first access is a write start as 0xA5.
  const poisoned = Uint8Array.from(pre);
  let np = 0;
  for (const [a, mode] of m.first) if (mode === "w") { poisoned[a - DATA_ADDRESS] = 0xa5; np++; }
  const m2 = new Machine(poisoned);
  enterGame(m2, { regs });
  newGame(m2, {});
  const bad2 = diff(m2.bytes, post);
  const unchangedWrites = [...m.writes].filter((a) => pre[a - DATA_ADDRESS] === post[a - DATA_ADDRESS]).length;
  console.log(`   write set ${m.writes.size} bytes (${unchangedWrites} rewrite the value already there); poisoned ${np} write-first bytes -> ${bad2.length} mismatches`);
  if (bad2.length) failures++;
  const untouched = [0x2097ac].map((a) => `${hex(a)} ${m.writes.has(a) ? "WRITTEN (wrong)" : "not written"}`);
  console.log(`   memset quirk: ${untouched.join(", ")}`);
} else console.log(`1. skipped: ${trace}/1db9cd.mem, 1c4217.mem or 1db9cd.regs.json missing`);

// ------------------------------------------------------------ 2. bootState
const exe = await tryRead(exePath);
const cd = await tryRead(imagePath);
if (pre && exe && cd) {
  const disc = new Disc(cd);
  const ctx = { files: new Map() };
  for (const path of disc.files.keys()) {
    const mm = path.match(/^SYNDICAT\/(DATA\/[^/]+)$/);
    if (mm) ctx.files.set(mm[1].toLowerCase(), await disc.raw(path));
  }
  const d = new Machine(pre);
  const u32 = (a) => (d.u16(a) | (d.u16(a + 2) << 16)) >>> 0;
  const esp = regs?.esp ?? BOOT_ESP;
  // Environment ranges main does not compute (cause per range; see NOTES.md).
  const ENV = [
    [0x20fc20, 0x20fd2a, "AIL timer service tables (0x1EFF0D/0x1F012E/0x1F002F + driver slots; ISR-owned, excluded)"],
    [0x20fd2a, 0x20fe00, "AIL library state (absolute-operand writers all >= 0x1EFB71, AIL library; 32 bytes only indexed)"],
    [0x20fff4, 0x210024, "Watcom heap bookkeeping (nmalloc 0x1F135C)"],
    [0x210024, 0x210380, "Watcom runtime state (absolute-operand writers all >= 0x1F190C, Watcom startup/library)"],
    [0x215e1c, 0x215e84, "driver handles: writers 0x1EC607..0x1EC683 (sound init 0x1EC5F0) and music init 0x1EF5E0 (driver glue, treated as driver input)"],
    [0x215e84, 0x215f00, "Watcom startup: argv/argc globals and command-line copy"],
    [0x216000, esp - 4, "dead stack below main's ESP (driver/loader/timer callees)"],
    [esp + 0x26, esp + 0x64, "older stack bytes after the intro command's NUL"],
    [esp + 0x85, esp + 0x88, "older stack bytes next to the saved mode byte"],
    [esp + 0x88, 0x217e90, "frames above main (Watcom startup: saved regs, return 0x1F3914, argc, argv, __CMain)"],
    [0x217e90, 0x218030, "object-2 page padding (not an LE object; writer unknown)"],
  ];
  const env = ENV.map(([from, to, why]) => ({ at: from, bytes: pre.subarray(from - DATA_ADDRESS, to - DATA_ADDRESS), why }));
  const inputs = {
    env,
    int10Regs: [...pre.subarray(esp + 0x64 - DATA_ADDRESS, esp + 0x80 - DATA_ADDRESS)],
    alloc: [u32(0x209398), u32(0x2093a8), u32(0x209338), u32(0x209340), u32(0x214aec)],
    int9Vector: { offset: u32(0x211f3e), selector: d.u16(0x211f42) },
    mouse: { cursorAlloc: u32(0x211f6c) },
    drivers: { sound: d.u8(0x214b7a), music: d.u8(0x214b79) },
    timerSlot: u32(0x211f2c),
    esp,
  };
  // Heap bytes after HREQ.DAT's packed body, prefetched by the unpacker's bit
  // reader (environment). Fitted to boot1: byte 0 = 0x00 is fixed by 0x20FFEC,
  // byte 1 = 0xFB by 0x20FFED/0x20FFEE; byte 2 has no effect (256-value sweep); byte 3 not varied.
  inputs.rncTail = [0x00, 0xfb, 0x00, 0x00];
  const m = bootState(exe, ctx, inputs);
  const all = diff(m.bytes, pre, "", () => true);
  const bad = diff(m.bytes, pre);
  // How much of the EXE->dump difference the port explains vs takes from env.
  const flat = bootState(exe, ctx, { ...inputs, env: [] });
  const { flatten } = await import("../src/decoders/le.js");
  const { MAIN_BASES } = await import("../src/engine/exe.js");
  const fl = flatten(exe, MAIN_BASES);
  const exeRegion = fl.memory.subarray(DATA_ADDRESS - fl.low, DATA_END - fl.low);
  let dumpVsExe = 0, explained = 0, fromEnv = 0;
  const inEnv = (a) => ENV.some(([f, t]) => a >= f && a < t);
  for (let i = 0; i < pre.length; i++) {
    if (pre[i] === exeRegion[i]) continue;
    dumpVsExe++;
    if (flat.bytes[i] === pre[i]) explained++;
    else if (inEnv(DATA_ADDRESS + i)) fromEnv++;
  }
  // Split "reproduced without env" into computed (EXE + CD files + args) and
  // placed from explicit inputs: perturb every explicit input and see what moves.
  const pert = bootState(exe, ctx, {
    ...inputs, env: [],
    int10Regs: inputs.int10Regs.map((v) => v ^ 0xff),
    alloc: inputs.alloc.map((p) => p + 0x1000),
    int9Vector: { offset: inputs.int9Vector.offset + 1, selector: inputs.int9Vector.selector ^ 1 },
    mouse: { cursorAlloc: inputs.mouse.cursorAlloc + 0x1000 },
    drivers: { sound: inputs.drivers.sound ^ 2, music: inputs.drivers.music ^ 2 },
    timerSlot: inputs.timerSlot ^ 0x10,
  });
  let computed = 0, placed = 0;
  for (let i = 0; i < pre.length; i++) {
    if (pre[i] === exeRegion[i] || flat.bytes[i] !== pre[i]) continue;
    if (pert.bytes[i] === pre[i]) computed++;
    else placed++;
  }
  console.log(`2. bootState vs ${trace}/1db9cd: dump differs from the EXE image in ${dumpVsExe} bytes: ${computed} computed from EXE + CD files + args, ${placed} placed from explicit inputs, ${fromEnv} from env ranges; remaining mismatches ${all.length} (${bad.length} outside exclusions)`);
  for (const r of ranges(all, 4).slice(0, verbose ? 1e9 : 30))
    console.log(`   ${hex(r.start)} +${r.end - r.start} js ${Buffer.from(m.bytes.subarray(r.start - DATA_ADDRESS, r.end - DATA_ADDRESS)).toString("hex").slice(0, 32)} live ${Buffer.from(pre.subarray(r.start - DATA_ADDRESS, r.end - DATA_ADDRESS)).toString("hex").slice(0, 32)}`);
  if (all.length) failures++;
  if (verbose) for (const [f, t, why] of ENV) console.log(`   env ${hex(f)}..${hex(t)} ${why}`);
} else console.log("2. skipped: needs 1db9cd.mem, MAIN.EXE and the CD image");

// ------------------------------------------------------------ 3. s0fresh
const snap = await tryRead(snapPath);
if (snap && pre && ngWrites) {
  const s = snap.subarray(snap.indexOf(10) + 1);
  const m = new Machine(pre);
  enterGame(m, { regs });
  newGame(m, {});
  const groups = [
    ["countries 0x2093CC", 0x2093cc, 0x2095c0],
    ["research block 0x2095C4", 0x2095c4, 0x2097ad],
    ["weapon research 0x2097B8", 0x2097b8, 0x20bc24],
    ["mods 0x20BC35", 0x20bc24, 0x20e15c],
    ["player 0 record", 0x2124cc, 0x2124cc + 1047],
    ["players 1..7", 0x2124cc + 1047, 0x2124cc + 8 * 1047],
    ["team map 0x214AD4", 0x214ad4, 0x214ad8],
    ["order slot 0", 0x214604, 0x214612],
    ["order slots 1..7", 0x214612, 0x214604 + 8 * 14],
    ["0x214B46", 0x214b46, 0x214b48],
  ];
  // Expected later writers of player-0 / slot-0 / country bytes (front end, brackets, mission start).
  const later = (a) => {
    const r = a - 0x2124cc;
    if (a >= 0x2093cc && a < 0x2095c0) return "pacer/economy or world map (country table)";
    if (r >= 4 && r < 8) return "pacer calendar tick (+4) and team ACCEPT /3 (0x1D6010)";
    if (r === 0xb7 || r === 0xb8) return "0x1D97C0 [0x212583] = [0x214B5E]";
    if (r >= 0xb9 && r < 0x11d) return "brief info/enhance counts (0x212585/0x2125B7)";
    if (r >= 0x11d && r < 1047) return "team select (order/weapons/mods) or mission start";
    if (a >= 0x214604 && a < 0x214612) return "0x1D97C0 order slot 0 code 1 / mission start orders";
    if (a >= 0x214ad4 && a < 0x214ad8) return "team select 0x1D61BF";
    if (a >= 0x2095c4 && a < 0x2097ad) return "research screen / team select ([0x2095C2])";
    if (r === 0 || (r > 0 && r < 4)) return "money (brief/team purchases)";
    return null;
  };
  console.log(`3. newGame write set vs ${snapPath} (first mission pass): bytes checkable = written by newGame and not rewritten later`);
  for (const [name, from, to] of groups) {
    let w = 0, ok = 0; const off = [];
    for (let a = from; a < to; a++) {
      if (!ngWrites.has(a)) continue;
      w++;
      if (m.bytes[a - DATA_ADDRESS] === s[a - DATA_ADDRESS]) ok++;
      else off.push(a);
    }
    const why = [...new Set(off.map((a) => later(a) ?? "UNEXPECTED"))];
    console.log(`   ${name}: ${ok}/${w} equal${off.length ? `; ${off.length} differ: ${why.join("; ")}` : ""}`);
    if (why.includes("UNEXPECTED")) { failures++; for (const a of off.filter((x) => !later(x)).slice(0, 8)) console.log(`      ${hex(a)} js ${m.bytes[a - DATA_ADDRESS]} snap ${s[a - DATA_ADDRESS]}`); }
  }
  const slots = [...Array(7)].map((_, k) => { const a = 0x214604 + 14 * (k + 1) + 6; return `${m.u16(a)}${(s[a - DATA_ADDRESS] | (s[a + 1 - DATA_ADDRESS] << 8)) === m.u16(a) ? "" : "!"}`; });
  console.log(`   order slot +6 (RNG word at player start), slots 1..7: ${slots.join(" ")} ("!" = differs from snapshot)`);
} else console.log("3. skipped: needs s0fresh.snap and step 1");

// ------------------------------------------------------------ 4. bracket segments
// Run when <trace>/<from>.mem and <to>.mem exist (names as in boot1: "1c4229.mem").
// missionExitTail's Watcom nfree state is environment: taken from the <to> dump.
const segments = [
  ["1c4229", "1c422e", "run1D77E0"],
  ["1c422e", "1c4233", "run1D9720"],
  ["1c4319", "1c432c", "missionExitTail"],
];
const brackets = await import("../src/engine/frontend/brackets.js");
for (const [from, to, name] of segments) {
  const a = await tryRead(`${trace}/${from}.mem`), b = await tryRead(`${trace}/${to}.mem`);
  if (!a || !b) { console.log(`4. ${name} ${from}->${to}: skipped (dumps missing)`); continue; }
  const m = new Machine(a);
  const heapAfterFree = {};
  for (let x = 0x20fff4; x < 0x210024; x += 4) heapAfterFree[x] = (b[x - DATA_ADDRESS] | (b[x + 1 - DATA_ADDRESS] << 8) | (b[x + 2 - DATA_ADDRESS] << 16) | (b[x + 3 - DATA_ADDRESS] << 24)) >>> 0;
  try { brackets[name](m, { brackets: { heapAfterFree } }); } catch (e) { console.log(`4. ${name}: stopped: ${e.message}`); failures++; continue; }
  const bad = diff(m.bytes, b);
  console.log(`4. ${name} ${from}->${to}: ${diff(a, b, "", () => true).length} bytes change live; ${bad.length} mismatches outside exclusions`);
  for (const r of ranges(bad, 4).slice(0, 20)) console.log(`   ${hex(r.start)} +${r.end - r.start}`);
  if (bad.length) failures++;
}

// ------------------------------------------------------------ 5. brackets vs start1
// game/traces/start1/at-1d9362-0.mem is live, taken after 0x1D77E0 + 0x1D9720
// ran (pass 0, return of the mission-start level load). Compare the brackets'
// write set (values computed on that same dump) and attribute differences.
const s1 = await tryRead(opt("--start1", "game/traces/start1/at-1d9362-0.mem"));
if (s1) {
  const m = new Tracking(s1);
  brackets.run1D77E0(m);
  brackets.run1D9720(m);
  const later = (a) => {
    if (a >= 0x214604 && a < 0x214612) return "order slot 0, consumed by 0x1D9A40 (start-mission order)";
    if (a >= 0x218138) return "level block (zero-filled + reloaded by 0x1D92E0)";
    return null;
  };
  let ok = 0; const off = [];
  for (const a of m.writes) { if (m.bytes[a - DATA_ADDRESS] === s1[a - DATA_ADDRESS]) ok++; else off.push(a); }
  const offs = [...new Set(off.map((a) => later(a) ?? "UNEXPECTED"))];
  console.log(`5. run1D77E0 + run1D9720 write set vs start1/at-1d9362-0 (live, later in pass 0): ${ok}/${m.writes.size} equal${off.length ? `; ${off.length} differ: ${offs.join("; ")}` : ""}`);
  for (const a of off) console.log(`   ${hex(a)} js ${m.bytes[a - DATA_ADDRESS]} live ${s1[a - DATA_ADDRESS]}${later(a) ? "" : "  UNEXPECTED"}`);
  if (offs.includes("UNEXPECTED")) failures++;
  // Distinguishing values (not equal to what a zero/EXE image would give by chance):
  console.log(`   [0x214B2C]=${s1[0x214b2c - DATA_ADDRESS]} [0x209334]=${s1[0x209334 - DATA_ADDRESS]} [0x20935C]=${s1[0x20935c - DATA_ADDRESS]} [0x214B3C]=${s1[0x214b3c - DATA_ADDRESS]} [0x212583]=${s1[0x212583 - DATA_ADDRESS]} ([0x214B5E]=${s1[0x214b5e - DATA_ADDRESS]})`);
} else console.log("5. skipped: start1/at-1d9362-0.mem missing");

process.exit(failures ? 1 : 0);
