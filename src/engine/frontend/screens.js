// [WF] DRAFT (subagent): data effects of the front-end screens on the minimal
// new-game path world map -> brief -> team ACCEPT, plus the screen transitions
// between them. Drawing is stubbed; every data-region write on the path is
// kept (cursor bookkeeping, FLIC player state, loaders, RNC state). Every rule
// cites the disassembly of /flat/MAIN.canon.bin (canonical-boot linear
// addresses). Unported branches throw Unported.
//
// Sync points (tools/oracle-menu.js): a "frame" segment runs from one pacer
// call site to the next (map 0x1DBE8E, brief 0x1C50B5, team 0x1D3D6E); a
// screen that exits instead runs on through the dispatcher 0x1EB630 to the
// next 0x1EBF20 entry, or (team ACCEPT) stops at 0x1D6010 / 0x1C4221.
//
// Environment inputs (ctx.frontend.env, one object per segment; replay-menu.mjs
// takes them from the recording, like tools/fixtures/start1-inputs.js):
//   alloc        Watcom nmalloc results of the file loader 0x1CED40, in order
//   heapGlobals  {addr: u32} nmalloc/nfree bookkeeping 0x20FFF4..0x210023 after
//                the last heap call of the segment
//   dosHandle    DOS file handle returned by open() in the FLIC player (0x1F05CF)
//   flicTime     u16 DOS clock (INT 21h/2Ch) stored at 0x20FE1C by the FLIC
//                player (0x1F05F5 / 0x1F0AC4); wall clock
//   rncTail      heap bytes after the last unpacked packed body (bit-reader
//                prefetch, see src/engine/sim/missionstart.js)
// Session state (ctx.frontend.session): heap buffers and screen locals that
// live outside the data region (stack locals inside the region are excluded
// by tools/lib/exclusions.js "dead stack", 0x216DB8..0x217DB8).
import { gate } from "./verdicts.js";
import { run1CC840 } from "../sim/pacer.js";
import { mouseEvent } from "../sim/input.js";
import { unpack1F0AD4 } from "../sim/rncstate.js";
import { decompressRnc } from "../../vendor/rnc.js";
import { DATA_ADDRESS, DATA_END } from "../sim/machine.js";
import { run1EA1C0 } from "./research-commit.js";
import { teamEntry } from "./team.js";
import { researchEntry } from "./research.js";
// drafts/integrate2: the team screen in all modes (team.js, drafts/team2) and
// the research screen (research.js) replace the minimal team path; teamAccept
// below stays the [PROVEN] one (team.js wraps it).
export { teamFrame, teamExit } from "./team.js";
export { researchFrame } from "./research.js";
export { run1EA1C0 };

export class Unported extends Error {
  constructor(address, what = "") {
    super(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
    this.address = address;
  }
}
const s8 = (v) => (v << 24) >> 24;
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
const cstring = (m, a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; };
// REC = g.x2124cc, stride m.build.player.stride: base 0x417 ((p*33)*4-p)*8-p, [WF] DD 0x42D
// (IMUL r,r,0x42D, e.g. brief DD 0x1C6909 / 0x1C6B0B / 0x1C7246).
const REC_SIZE = (m) => m.build.player.stride;
const rec = (m) => m.g.x2124cc + Math.imul(m.i16(m.g.x214b46), REC_SIZE(m));
// COUNTRY = g.x2093cc // 50 x 10 bytes: +0 i16, +2 owner, +3 tax
// CTAB = g.x20f090 // 50 x 19 bytes: +0 x, +2 y, +9 neighbours[8], +0x11 flag, +0x12 name

export function fe(ctx) {
  if (!ctx.frontend) ctx.frontend = {};
  const f = ctx.frontend;
  f.env ??= {};
  f.session ??= { heap: new Map() };
  f.used ??= new Set();
  return f;
}
function env(ctx, key, at) {
  const f = fe(ctx);
  if (f.env[key] === undefined) throw new Unported(at, `environment input ${key} not supplied`);
  f.used.add(key);
  return f.env[key];
}
function file(ctx, name) {
  const b = ctx.files?.get(name.toLowerCase());
  if (!b) throw new Unported(0x1cf110, `file ${name} not supplied in ctx.files`);
  return b;
}
export function applyEvents(m, events) {
  for (const e of events ?? []) {
    if (e.key !== undefined) throw new Unported(0x1dbcf9, "keyboard ISR events are not modelled");
    mouseEvent(m, e);
  }
}

// ------------------------------------------------------------ cursor / small helpers
// 0x1F568E: [0x20909C] word = 1, [0x211F70] = [0x209398], 0x1F5353 (mode 1:
// [0x20908C]/[0x209090] = mouse position, cursor background -> 0x190B90,
// outside the region; [0x209094] word = 0x10 at 0x1F5683), then the blit.
export function cursorDraw(m) {
  m.setU16(m.g.x20909c, 1); // [WF] MAIN 0x1F5694
  setU32(m, m.g.x211f70, u32(m, m.g.x209398)); // [WF] MAIN 0x1F569D..0x1F56A2 (excluded: presentation)
  // [WF] MAIN 0x1F5353..0x1F540D cursor position by video mode [0x218135] (as sim/refresh.js saveUnder):
  // mode 1 (13h) the mouse position; mode 2 (12h, e.g. the front end reached from a mission by F10
  // without the campaign's mode switch) x - 0x10 (+0x280 if negative), y - 0x10; else both - 0x20.
  const mode = m.u8(m.g.x218135), mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
  const s16c = (v) => (v << 16) >> 16;
  if (mode === 1) { m.setU16(m.g.x20908c, mx); m.setU16(m.g.x209090, my); } // [WF] MAIN 0x1F53FB..0x1F540D (excluded: presentation)
  else {
    let x = mode === 2 ? s16c(mx - 0x10) : s16c(s16c(mx - 0x10) - 0x10); // [WF] MAIN 0x1F53C4..0x1F53CA / 0x1F5385..0x1F538F
    if (x < 0) x = s16c(x + 0x280); // [WF] MAIN 0x1F53CE..0x1F53D4 / 0x1F5393..0x1F5399
    m.setU16(m.g.x20908c, x & 0xffff);
    m.setU16(m.g.x209090, (mode === 2 ? my - 0x10 : s16c(my - 0x10) - 0x10) & 0xffff); // [WF] MAIN 0x1F53DE..0x1F53E8 / 0x1F53A3..0x1F53B1
  }
  // [WF] MAIN 0x1F5498..0x1F567B background save to 0x190B90 and the blit (0x200FB0 / 0x200F22): pixels only
  m.setU16(m.g.x209094, 0x10); // [WF] MAIN 0x1F5683
}
export const cursorDone = (m) => m.setU16(m.g.x20909c, 0); // [WF] MAIN 0x1F570F
// 0x1F11BF strcpy into the FLIC name buffer 0x20FE2C.
export function strcpy(m, dst, src) {
  let i = 0;
  for (;;) { const c = m.u8(src + i); m.setU8(dst + i, c); i++; if (c === 0) break; }
}
export function copyBytes(m, dst, src, n) { for (let i = 0; i < n; i++) m.setU8(dst + i, m.u8(src + i)); } // MOVSD/MOVSB name copies

// 0x1EF8D0(song): music selection (same rules as missionstart.js music1EF8D0).
function music1EF8D0(m, ctx, song) {
  const cur = m.u8(m.g.x20fc1c);
  if (m.u8(m.g.x214b79) && m.u8(m.g.x214b7d)) { // [WF] MAIN 0x1EF8D4..0x1EF8E4
    if (cur === (song & 0xff)) return; // [WF] MAIN 0x1EF8EA..0x1EF8F1
    if (s8(cur) >= 0) ctx.ail?.stopSequence?.(s8(cur));
    m.setU8(m.g.x20fc1c, song & 0xff); // [WF] MAIN 0x1EF915
    ctx.ail?.startSequence?.(s8(song));
    return;
  }
  if (s8(cur) < 0) return; // [WF] MAIN 0x1EF939..0x1EF941
  ctx.ail?.stopSequence?.(s8(cur));
  m.setU8(m.g.x20fc1c, 0xff); // [WF] MAIN 0x1EF95F
}
// 0x1EFA90(table): FLIC cue list, entries {i16 frame, u8 cmd, u8 arg}, index [0x2093C8].
function cues1EFA90(m, ctx, table) {
  for (;;) {
    const e = table + 4 * m.u16(m.g.x2093c8);
    if (m.i16(e) !== m.i16(m.g.x20fe14)) return; // [WF] MAIN 0x1EFA9x (short compare)
    const cmd = m.u8(e + 2), arg = m.u8(e + 3);
    if (cmd === 0x41 || cmd === 0x61) setU32(m, m.g.x20fe28, arg); // [WF] MAIN 0x1EFB1A delay
    else if (cmd === 0x53 || cmd === 0x73) { if (m.u8(m.g.x214b7a)) ctx.ail?.playSample?.(arg); } // [WF] MAIN 0x1EFAEE 0x1EC860 (no region bytes)
    else if (cmd === 0x4d || cmd === 0x6d) music1EF8D0(m, ctx, s8(arg)); // [WF] MAIN 0x1EFB39
    m.setU16(m.g.x2093c8, (m.u16(m.g.x2093c8) + 1) & 0xffff); // [WF] MAIN 0x1EFB58 / 0x1EFB2x
  }
}

// ------------------------------------------------------------ FLIC player 0x1F0588
// flic1F0588(m, ctx, skip, palette, cueTable): file name in 0x20FE2C. Only the
// data-region effects: header/chunk words read into 0x20FE04/0x20FE0C/0x20FE10,
// frame counters, cue list, palette flag 0x20FE5E. Pixel and palette data go
// to heap buffers ([0x2093A0], [0x214AE0], [0x209398]) and are not modelled.
export function flic1F0588(m, ctx, skip, palette, cueTable, skipAtFrame = null) {
  m.setU16(m.g.x20fe22, 1); // [WF] MAIN 0x1F0591
  m.setU8(m.g.x2093ae, 0x80); // [WF] MAIN 0x1F059A
  m.setU16(m.g.x2093c8, 0); // [WF] MAIN 0x1F05A1
  setU32(m, m.g.x20fe24, palette); // [WF] MAIN 0x1F05AA..0x1F05AD
  const name = cstring(m, m.g.x20fe2c);
  for (;;) {
    const data = file(ctx, name); // [WF] MAIN 0x1F05BE open(name, 0x200, 0x40); failure (EAX <= 0) not ported
    let pos = 0;
    const read = (dst, n) => { // 0x1F10AC read(handle, dst, n): region destinations only
      const k = Math.max(0, Math.min(n, data.length - pos));
      if (dst !== null) for (let i = 0; i < k; i++) m.setU8(dst + i, data[pos + i]);
      const out = data.subarray(pos, pos + k);
      pos += k;
      return out;
    };
    setU32(m, m.g.x20fe00, env(ctx, "dosHandle", 0x1f05cf)); // [WF] MAIN 0x1F05CF
    m.setU16(m.g.x20fe14, 0); // [WF] MAIN 0x1F05D4
    m.setU16(m.g.x20fe1e, 0); // [WF] MAIN 0x1F05DD
    if (fe(ctx).env.flicTime !== undefined) m.setU16(m.g.x20fe1c, fe(ctx).env.flicTime); // [WF] MAIN 0x1F05E6..0x1F05F5 DOS clock (wall time; else excluded)
    for (;;) {
      read(m.g.x20fe0c, 4); // [WF] MAIN 0x1F05FC..0x1F060D
      read(m.g.x20fe04, 2); // [WF] MAIN 0x1F0615..0x1F0622
      const type = m.u16(m.g.x20fe04);
      if (type === 0xaf12) { // [WF] MAIN 0x1F0630 -> 0x1F07CA
        const h = read(null, (m.u16(m.g.x20fe0c) - 6) | 0); // MOVZX word [0x20FE0C] - 6 into [0x2093A0] (heap)
        m.setU16(m.g.x20fe06, h[0] | (h[1] << 8)); // [WF] MAIN 0x1F07EF..0x1F07F2 frames
        m.setU16(m.g.x20fe08, h[2] | (h[3] << 8)); // [WF] MAIN 0x1F07FE width
        m.setU16(m.g.x20fe0a, h[4] | (h[5] << 8)); // [WF] MAIN 0x1F080A height
        continue;
      }
      if (type !== 0xf1fa) break; // [WF] MAIN 0x1F063D..0x1F0641 -> close
      m.setU16(m.g.x20fe06, (m.u16(m.g.x20fe06) - 1) & 0xffff); // [WF] MAIN 0x1F0647..0x1F0651
      m.setU16(m.g.x20fe14, (m.u16(m.g.x20fe14) + 1) & 0xffff); // [WF] MAIN 0x1F0657..0x1F0661
      cues1EFA90(m, ctx, cueTable); // [WF] MAIN 0x1F066A
      // 0x1F072A: sub-chunk count, 8 reserved bytes, then the sub-chunks.
      read(m.g.x20fe10, 2); // [WF] MAIN 0x1F072A..0x1F0737
      read(null, 8); // [WF] MAIN 0x1F073F..0x1F074D into [0x2093A0] (heap)
      while (m.u16(m.g.x20fe10) !== 0) { // [WF] MAIN 0x1F0755..0x1F075F
        m.setU16(m.g.x20fe10, (m.u16(m.g.x20fe10) - 1) & 0xffff); // [WF] MAIN 0x1F0763
        read(m.g.x20fe0c, 4); // [WF] MAIN 0x1F076B..0x1F0778
        read(m.g.x20fe04, 2); // [WF] MAIN 0x1F0780..0x1F078D
        const sub = m.u16(m.g.x20fe04);
        read(null, (m.u16(m.g.x20fe0c) - 6) | 0); // types 7/4/0xF/other all read MOVZX size - 6 (0x1F091B/0x1F0851/0x1F09F4/0x1F0831)
        if (sub === 4) m.setU16(m.g.x20fe5e, 1); // [WF] MAIN 0x1F0870 palette chunk
      }
      if (u32(m, m.g.x20fe28) !== 0) { // [WF] MAIN 0x1F0677
        if (m.u16(m.g.x20fe5e) === 1) m.setU16(m.g.x20fe5e, 0); // [WF] MAIN 0x1F0680 -> 0x1F087B (DAC upload if [0x20FE24]==1: no region bytes)
        // [WF] MAIN 0x1F068F..0x1F06A2: copy [0x209398] to 0xA0000 (outside region)
      }
      if (u32(m, m.g.x20fe28) !== 0 && fe(ctx).env.flicTime !== undefined) m.setU16(m.g.x20fe1c, fe(ctx).env.flicTime); // [WF] MAIN 0x1F0A82..0x1F0AC4 wait (wall clock)
      if (m.u16(m.g.x20fe06) === 0) break; // [WF] MAIN 0x1F06AC..0x1F06B8
      if (skip) { // [WF] MAIN 0x1F06C2..0x1F06DC
        if (skipAtFrame === null) throw new Unported(0x1f06c8, "skippable FLIC needs the recorded skip frame");
        if (m.u16(m.g.x20fe14) >= skipAtFrame) m.setU16(m.g.x20fe22, 0);
      }
      if (m.u16(m.g.x20fe22) === 0) break; // [WF] MAIN 0x1F06E5..0x1F06EE
    }
    // [WF] MAIN 0x1F06F5 close(handle); 0x1F0703..0x1F071C repeat count
    if (m.u16(m.g.x20fe22) === 0) return;
    m.setU16(m.g.x20fe22, (m.u16(m.g.x20fe22) - 1) & 0xffff); // [WF] MAIN 0x1F0715
    if (m.u16(m.g.x20fe22) === 0) return;
  }
}

// ------------------------------------------------------------ loaders (heap + region)
// Memory bus for the RNC unpacker: data region bytes go to the machine, every
// other address to sparse heap pages (contents outside the region are not
// part of the state; unknown bytes read as the rncTail input or 0).
function bus(m, heap) {
  const page = (a) => { const k = a >>> 12; let p = heap.get(k); if (!p) { p = new Uint8Array(4096); heap.set(k, p); } return p; };
  const [lo, hi] = m.build.data;
  const inRegion = (a) => a >= lo && a < hi;
  const mem = {
    g: m.g, // global address table (src/engine/builds.js)
    u8(a) { return inRegion(a) ? m.u8(a) : page(a)[a & 0xfff]; },
    setU8(a, v) { if (inRegion(a)) m.setU8(a, v & 0xff); else page(a)[a & 0xfff] = v & 0xff; },
    u16(a) { return mem.u8(a) | (mem.u8(a + 1) << 8); },
    setU16(a, v) { mem.setU8(a, v); mem.setU8(a + 1, v >>> 8); },
  };
  return mem;
}
const isRnc = (b) => b[0] === 0x52 && b[1] === 0x4e && b[2] === 0x43 && b[3] === 1;
const size1CF240 = (b) => (isRnc(b) ? ((b[4] << 24) | (b[5] << 16) | (b[6] << 8) | b[7]) >>> 0 : b.length); // [WF] MAIN 0x1CF240
// read(handle, dst, size) then unpack(dst, dst) (always for 0x1CF1D0, only on a short read for 0x1CEDA0).
function readAndUnpack(m, ctx, dst, size, raw, always) {
  const mem = bus(m, fe(ctx).session.heap);
  const n = Math.min(size, raw.length);
  for (let i = 0; i < n; i++) mem.setU8(dst + i, raw[i]); // 0x1CF190
  if (!always && n === size) return;
  if (isRnc(raw)) { // bit-reader prefetch past the moved body: environment bytes
    const tail = fe(ctx).env.rncTail ?? [0, 0, 0, 0];
    for (let i = 0; i < tail.length; i++) mem.setU8(dst + size + raw[0x10] + i, tail[i]);
  }
  unpack1F0AD4(mem, dst, dst); // [WF] MAIN 0x1CF08E / 0x1CF209
}
// 0x1CF1D0(name, dst): whole file to dst + unpack. Returns the size (0x1CF240).
function load1CF1D0(m, ctx, name, dst) {
  const raw = file(ctx, name); // [WF] MAIN 0x1CF1E2 open (failure -1 not ported)
  const size = size1CF240(raw);
  readAndUnpack(m, ctx, dst, size, raw, true); // [WF] MAIN 0x1CF1F4..0x1CF209
  return size;
}
// 0x1CEC20(table): load every 0x2C-byte record until +0x1C == 0 (heap path only).
function load1CEC20(m, ctx, table) {
  const f = fe(ctx);
  f.session.alloc ??= 0;
  for (let r = table; u32(m, r + 0x1c) !== 0; r += 0x2c) { // [WF] MAIN 0x1CEC27..0x1CECA0
    const name = cstring(m, r);
    if (name[0] === "*") throw new Unported(0x1cedb4, `'*' record ${name}`);
    const raw = file(ctx, name);
    const slot = u32(m, r + 0x1c), end = u32(m, r + 0x20);
    if (m.u8(r + 0x28) & 1) throw new Unported(0x1cef13, "flag-1 (DPMI) record load");
    if (u32(m, slot) !== 0) throw new Unported(0x1cf012, "free of an already loaded file");
    const size = size1CF240(raw);
    setU32(m, r + 0x24, size); // [WF] MAIN 0x1CF02D
    setU32(m, m.g.x207f20, u32(m, m.g.x207f20) + size); // [WF] MAIN 0x1CED44..0x1CED52
    const ptrs = env(ctx, "alloc", 0x1ced58);
    const ptr = ptrs[f.session.alloc++]; // [WF] MAIN 0x1CED58 malloc(size + 0x100)
    if (!ptr) throw new Unported(0x1ced58, `malloc result for ${name} not supplied`);
    setU32(m, slot, ptr); // [WF] MAIN 0x1CF03E
    if (end) setU32(m, end, ptr + size); // [WF] MAIN 0x1CF043..0x1CF04F
    readAndUnpack(m, ctx, ptr, size, raw, false); // [WF] MAIN 0x1CF069..0x1CF08E
    f.session.heapCall = true;
  }
}
// 0x1CECD0(table): free every loaded record (+0x1C slot != 0) and clear the slot.
export function free1CECD0(m, ctx, table) {
  for (let r = table; u32(m, r + 0x1c) !== 0; r += 0x2c) { // [WF] MAIN 0x1CECD7..0x1CED4x
    const slot = u32(m, r + 0x1c);
    if (u32(m, slot) === 0) continue;
    if (m.u8(r + 0x28) & 1) {
      // [WF] MAIN 0x1CECF6..: DPMI 0x101 free (selector +0x2A); request block on the stack
    } else {
      setU32(m, m.g.x207f20, u32(m, m.g.x207f20) - u32(m, r + 0x24)); // [WF] MAIN 0x1CED70 (0x1CED0x call)
      fe(ctx).session.heapCall = true; // nfree 0x1F1441: heap bookkeeping (environment)
    }
    setU32(m, slot, 0); // [WF] MAIN 0x1CED24
  }
}
// Watcom heap bookkeeping words after the segment's last nmalloc/nfree (input).
export function heapSettle(m, ctx) {
  const f = fe(ctx);
  if (!f.session.heapCall) return;
  f.session.heapCall = false;
  const g = env(ctx, "heapGlobals", 0x1f1441);
  for (const [a, v] of Object.entries(g)) setU32(m, Number(a), v);
}

// ------------------------------------------------------------ dispatcher 0x1EB630 pieces
// 0x1EBF20(state): transition FLIC into a screen.
export function enter1EBF20(m, ctx, state) {
  const name = u32(m, m.g.x20f4f0 + 4 * state); // [WF] MAIN 0x1EBF27
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EBF3B
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1EBF41
  strcpy(m, m.g.x20fe2c, name); // [WF] MAIN 0x1EBF47
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1EBF51
  if (m.u8(m.g.x2095c1) !== 0) m.setU8(m.g.x2095c1, 0); // [WF] MAIN 0x1EBF57..0x1EBF71 (0x200166 DAC upload of [0x214AD0])
  flic1F0588(m, ctx, 0, 0, m.g.x20f988); // [WF] MAIN 0x1EBF80
  // 0x1EBE70 / 0x1EBE20 background copies (heap)
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EBF97
}
// 0x1EBC38..0x1EBC60: end of a dispatcher iteration (state != 10), then the
// top of the next one (0x1EB8B3..0x1EB8EB). Returns 6 when the loop top turns
// the state into 6 because F10 is held (0x1EB8BE..0x1EB8C7), else undefined.
export function dispatcherTail(m, state) {
  setU32(m, m.g.x20fe28, 5); // [WF] MAIN 0x1EBC41
  if (state !== 10 && !(m.build.id === "dd" && state === 6)) cursorDraw(m); // [WF] MAIN 0x1EBC4C; DD 0x1EEABD..0x1EEAC7 also skips state 6
  cursorDone(m); // [WF] MAIN 0x1EBC56 (after the 0x1EBEC0 present)
  if (state === 10) return;
  if (state === 6) throw new Unported(0x1eb8b8, "quit");
  if (m.u8(m.g.x2122f8) !== 0) return 6; // [WF] MAIN 0x1EB8BE..0x1EB8C7 F10 -> state 6 (the caller runs the quit path)
  // [WF] MAIN 0x1EB8D7 0x1EBE20 (heap), switch at 0x1EB8EB
}
// After a screen function returned `state` (prev = the state that ran):
// 0x1EBC16..0x1EBC30 -> 0x1EBF20(state) when it changed.
export function dispatcherNext(m, ctx, prev, state) {
  if (m.build.id === "dd" && state === 4) throw new Unported(0x1eea7d, "DD: return 4 -> state 7 with the network flag [0x21DB57] := 1"); // [WF] DD 0x1EEA74..0x1EEA8C
  if (state === 10) return "exit";
  if (state === 6) return "quit"; // [WF] MAIN 0x1EBC2A..0x1EBC2D: no 0x1EBF20, tail, loop top 0x1EB8B3 -> exit 0x1EBC66 (caller)
  if (state === prev) throw new Unported(0x1ebc28, `state ${state} without a transition`);
  return "enter";
}

// ------------------------------------------------------------ main menu (state 0)
// enterMainMenu: 0x1EBF20(0) entry to the next 0x1EBF20 (row click).
// Events are applied after the transition FLIC (0x1EBF51 clears the latch
// before it). Free-running loop: idempotent per iteration, so only the click
// matters.
export function mainMenuSegment(m, ctx, events) {
  gate(m, 0x1eb8d7); // [WF] build verdict (verdicts.js): dispatcher loop, not the title prologue
  if (m.build.id === "dd") throw new Unported(0x1ee6e2, "dd: atomic main-menu segment (base rows); DD recordings run per iteration (menus.js mainMenuIterationDD)");
  enter1EBF20(m, ctx, 0);
  applyEvents(m, events);
  if (dispatcherTail(m, 0) === 6) throw new Unported(0x1eb8c7, "F10 held: state 6");
  // case 0 (0x1EB8F3): title, hover row from [0x2093C2] (locals), item draws
  if (m.u8(m.g.x214b6f) === 0) throw new Unported(0x1eb9c3, "main menu without a click: free-running iterations");
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1EB9CB
  const y = m.u16(m.g.x214b54);
  if (!(y > 0x7c && y < 0x126)) throw new Unported(0x1eb9d8, "click outside the rows");
  let state = Math.trunc((y - 0x5a) / 0x22); // [WF] MAIN 0x1EB9ED..0x1EBA03 IDIV
  if (state === 4) state = 5; else if (state === 5) state = 6; // [WF] MAIN 0x1EBA09..0x1EBA1D
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EBA30
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1EBA36
  if (state !== 0) { // [WF] MAIN 0x1EBA3C
    copyBytes(m, m.g.x20fe2c, m.g.x207c7c, 17); // [WF] MAIN 0x1EBA40..0x1EBA50 "data/moptout.dat"
    flic1F0588(m, ctx, 0, 0, m.g.x20f988); // [WF] MAIN 0x1EBA60 (EBX = 0)
  }
  const k = m.u8(m.g.x2093ae); // [WF] MAIN 0x1EBA72..0x1EBA86 F1..F5 (0x80 after the FLIC)
  if (k >= 0x3b && k < 0x40) throw new Unported(0x1eba8c, "function-key menu selection");
  if (state === 3) throw new Unported(0x1ebb1d, "load/save names");
  if (state !== 2) throw new Unported(0x1eb630, `main menu -> state ${state}`);
  dispatcherNext(m, ctx, 0, state);
  return state;
}

// ------------------------------------------------------------ world map 0x1DBE30
// MAP_FILES = g.x208fdc
function mapMask(ctx) { // MMAPBLK.DAT, the heap copy at [0x211F48] (50 x 0xB00 masks)
  const s = fe(ctx).session;
  s.mapMask ??= decompressRnc(file(ctx, "data/mmapblk.dat"));
  return s.mapMask;
}
// 0x1DC4C0: country under the latched click (0x32 = none).
function hit1DC4C0(m, ctx) {
  const x = m.u16(m.g.x214b52), y = m.u16(m.g.x214b54);
  for (let c = 0; c < 0x32; c++) { // [WF] MAIN 0x1DC4C0..
    const cx = m.u16(m.g.x20f090 + 19 * c), cy = m.u16(m.g.x20f090 + 19 * c + 2);
    if (!(cx < x && x < cx + 0x80 && cy < y && y < cy + 0x58)) continue;
    const o = Math.trunc((x - cx) / 2) + Math.trunc((y - cy) / 2) * 0x40;
    if (mapMask(ctx)[c * 0xb00 + o] !== 0) return c;
  }
  return 0x32;
}
// 0x1DCD90(c): may the player brief country c.
function avail1DCD90(m, c) {
  if (m.u8(m.g.x2093ca) !== 0) return 1; // [WF] MAIN 0x1DCD90 (NUK THEM)
  const p = m.i16(m.g.x214b46);
  const own = (k) => m.u8(m.g.x2093cc + 2 + 10 * k) === p && m.i16(m.g.x2093cc + 10 * k) !== 0xff;
  if (own(c)) return 0;
  if (m.u8(m.g.x20f090 + 19 * c + 0x11) === 1 || m.i16(m.g.x2093cc + 10 * c) === 0xff) return 1;
  for (let k = 0; k < 0x32; k++) {
    if (!own(k)) continue;
    for (let i = 0; i < 8; i++) if (((m.u8(m.g.x20f090 + 9 + 19 * k + i) - 1) & 0xff) === c) return 1;
  }
  return 0;
}
// [WF] DD 0x206B89(a, b, n): swaps n bytes of a and b. n & 3 == 0: n/4 dwords; n & 2: n bytes
// (byte loop, ECX = n); otherwise (n & 3 == 1) n >> 1 words, so the last byte stays. The blocks
// the callers pass do not overlap, so the element size does not change the result otherwise.
export function swap206B89(m, a, b, n) {
  const k = (n & 3) === 0 || (n & 2) ? n : (n >>> 1) * 2; // [WF] DD 0x206B91..0x206BA2, 0x206BC7, 0x206BEA
  for (let i = 0; i < k; i++) { const t = m.u8(a + i); m.setU8(a + i, m.u8(b + i)); m.setU8(b + i, t); } // [WF] DD 0x206BAA / 0x206BC9 / 0x206BED
}
// 0x1DBE30 entry up to the first pacer call (0x1DBE8E).
function mapEntry(m, ctx) {
  // [WF] DD 0x1DE6D9..0x1DE74B: with the DD-only dword [0x20CB94] == 1 (set to 2 by the restart
  // case 0x1EE9CD; FRONTEND.md) the DD map first copies player record 0 and three other blocks
  // (0x206B89 x4: swaps, not copies) and clears it; not reached by dd-menu1 (0 at 116.enterScreen). The rest of the
  // DD entry 0x1DE6D0..0x1DE77E makes the same writes as base (net flag [0x21DB57] at 0x1DE6E2,
  // latches 0x1DE753/0x1DE759, [0x20C8E0] = 1 / 0x1D01C0(0x20C818) / 0x1DEE90 / [0x20C8E0] = 0).
  if (m.build.id === "dd" && u32(m, m.dg.d20cb94) === 1) { // [WF] DD 0x1DE6D9..0x1DE6EB
    swap206B89(m, m.g.x2124cc, m.g.x2124cc + 8 * m.build.player.stride, 0x42d); // [WF] DD 0x1DE6ED..0x1DE701 player record 0 <-> record 8 (0x21D634)
    swap206B89(m, m.g.x20bc24, m.dg.d2143f0, 0x2724); // [WF] DD 0x1DE704..0x1DE718 weapon table <-> 0x2143F0
    swap206B89(m, m.g.x2097b0, m.dg.d211f7c, 0x2286); // [WF] DD 0x1DE71B..0x1DE72F mods table <-> 0x211F7C
    swap206B89(m, m.g.x2095c4, m.dg.d211d90, 0x1e9); // [WF] DD 0x1DE732..0x1DE748 research state <-> 0x211D90
    setU32(m, m.dg.d20cb94, 0); // [WF] DD 0x1DE741 EBX = 0, 0x1DE74B
  }
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1DBE3C
  m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1DBE47
  m.setU8(m.g.x214b75, 0); // [WF] MAIN 0x1DBE52
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1DBE58
  load1CEC20(m, ctx, m.g.x208fdc); // [WF] MAIN 0x1DBE5E
  heapSettle(m, ctx);
  m.setU8(m.g.x209064, 1); // [WF] MAIN 0x1DBE68 -> 0x1DC5B0 (country fills: heap)
  setU32(m, m.g.x20909c, 0); // [WF] MAIN 0x1DBE6D
  // 0x1DBE78 0x1EBE20, 0x1DBE7D 0x1ECC20 (drawing)
}
// [WF] MAIN 0x1DD010(delta, country) (drafts/team2): pending tax rate
// (country +4, copied into +3 by the daily income 0x1CCD20) += delta as a
// BYTE add, then a signed clamp: negative (bit 7 set) -> 0, > 100 -> 100.
// UNVERIFIED (no recording clicks a tax arrow).
export function run1DD010(m, delta, c) {
  const a = m.g.x2093cc + 4 + 10 * (c & 0xff); // [WF] MAIN 0x1DD011..0x1DD020 [0x2093D0 + 10c]
  let bl = (m.u8(a) + delta) & 0xff; // [WF] MAIN 0x1DD027 ADD BL,[ESP+8]
  if (bl & 0x80) bl = 0; // [WF] MAIN 0x1DD02B..0x1DD031 TEST/JNL
  else if (bl > 0x64) bl = 0x64; // [WF] MAIN 0x1DD033..0x1DD038 JNG (signed)
  m.setU8(a, bl); // [WF] MAIN 0x1DD049
}
// Tax arrow test of 0x1DC169..0x1DC23F (right click: -10/+10) and
// 0x1DC3B8..0x1DC4A9 (left click: -1/+1). Gate: the owner byte equals the
// player word and the country's +0 word is not 0xFF. UNVERIFIED.
function taxClick(m, small) {
  const x = m.u16(m.g.x214b52), y = m.u16(m.g.x214b54);
  const gate = () => {
    const c = m.u8(m.g.x209060);
    return m.u8(m.g.x2093cc + 2 + 10 * c) === m.u16(m.g.x214b46) && m.u16(m.g.x2093cc + 10 * c) !== 0xff;
  };
  if (x > 0x176 && x < 0x180 && y > 0x158 && y < 0x166 && gate()) run1DD010(m, small ? 0xff : 0xf6, m.u8(m.g.x209060)); // [WF] MAIN 0x1DC169..0x1DC1CF / 0x1DC3B8..0x1DC41E
  if (x > 0x1b4 && x < 0x1be && y > 0x158 && y < 0x166 && gate()) run1DD010(m, small ? 1 : 0xa, m.u8(m.g.x209060)); // [WF] MAIN 0x1DC1D7..0x1DC23A / 0x1DC426..0x1DC4A1
}
// mapFrame: one iteration from the pacer call 0x1DBE8E. Returns null when the
// next pacer call is reached, else the screen's return value (0 or 9).
// opts.late: events that arrived after the latch checks (applied at the end).
// opts.out (optional object) receives { dayFills: [8 bytes of 0x21216C] } on a
// day rollover, for drawing (render/menu.js mapFrame opts.dayFills).
// drafts/team2 changes (marked CHANGED): tax arrows 0x1DD010, 0x1EA1C0 on a
// rollover, the takeover list returned through opts.out. UNVERIFIED branches.
export function mapFrame(m, ctx, events, opts = {}) {
  gate(m, 0x1dbe30); // [WF] build verdict (verdicts.js)
  const day = run1CC840(m, ctx, 0xfc0); // [WF] MAIN 0x1DBE8E
  applyEvents(m, events);
  if (day) { // [WF] MAIN 0x1DBE9A
    if (m.u8(m.g.x2095c4) === 1) run1EA1C0(m, ctx); // CHANGED [WF] MAIN 0x1DBEA2..0x1DBEAB (UNVERIFIED)
    const fills = [];
    for (let j = 0; j < 8; j++) { // [WF] MAIN 0x1DBEB6..0x1DBF3C (0x1DCCE0 fills: heap)
      fills.push(m.u8(m.g.x21216c + j)); // CHANGED: exported for drawing
      m.setU8(m.g.x21216c + j, 0xff);
    }
    if (opts.out) opts.out.dayFills = fills;
  }
  // 0x1CCF60 clock, 0x1DCB20 neighbour fills (drawing)
  const sel = m.u8(m.g.x209060);
  if (m.u8(m.g.x2122e2) !== 0 && m.u8(m.g.x214b78) !== 0) { // [WF] MAIN 0x1DBF5D..0x1DBF6D C key + DO IT AGAIN
    m.setU8(m.g.x2093cc + 2 + 10 * sel, m.u8(m.g.x214b46)); // [WF] MAIN 0x1DBF86
    m.setU8(m.g.x209064, 1); // [WF] MAIN 0x1DBF8D 0x1DC5B0
  }
  // 0x1DC640 texts, 0x1DD060, 0x1CC7D0, 0x1CC720 (drawing)
  cursorDraw(m); // [WF] MAIN 0x1DC146
  cursorDone(m); // [WF] MAIN 0x1DC150 (after 0x1EBEC0)
  if (m.u8(m.g.x214b6e) !== 0) { // [WF] MAIN 0x1DC155
    m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1DC164
    taxClick(m, false); // CHANGED [WF] MAIN 0x1DC169..0x1DC23F, falls through to the ESC test 0x1DC242
  }
  if (m.u8(m.g.x2122b5) !== 0) { free1CECD0(m, ctx, m.g.x208fdc); heapSettle(m, ctx); return 0; } // [WF] MAIN 0x1DC242..0x1DC25A ESC
  if (m.u8(m.g.x2122d0) !== 0 && avail1DCD90(m, m.u8(m.g.x209060)) === 1) return mapBrief(m, ctx); // [WF] MAIN 0x1DC25F..0x1DC27A ENTER
  if (m.u8(m.g.x214b6f) !== 0) { // [WF] MAIN 0x1DC2C4
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1DC2D3
    const c = hit1DC4C0(m, ctx); // [WF] MAIN 0x1DC2D9
    if (c !== 0x32) m.setU8(m.g.x209060, c); // [WF] MAIN 0x1DC2DE..0x1DC2E2
    const x = m.u16(m.g.x214b52), y = m.u16(m.g.x214b54);
    if (x > 0x10 && x < 0x92 && y > 0x15a && y < 0x174 && avail1DCD90(m, m.u8(m.g.x209060)) === 1) return mapBrief(m, ctx); // [WF] MAIN 0x1DC2E7..0x1DC374 BRIEF (DI = 0x10)
    if (x > 0x1f4 && x < 0x274 && y > 0x15a && y < 0x174) { free1CECD0(m, ctx, m.g.x208fdc); heapSettle(m, ctx); return 0; } // [WF] MAIN 0x1DC375..0x1DC3B7 MENU
    taxClick(m, true); // CHANGED [WF] MAIN 0x1DC3B8..0x1DC4A9, then JMP 0x1DBE78
  }
  applyEvents(m, opts.late);
  // loop top 0x1DBE78: 0x1EBE20, 0x1ECC20 (drawing)
  return null;
}
function mapBrief(m, ctx) { // [WF] MAIN 0x1DC27C..0x1DC2C3 / 0x1DC32D..0x1DC374
  const c = m.u8(m.g.x209060);
  m.setU8(m.g.x214b66, c); // [WF] MAIN 0x1DC2A3
  m.setU16(m.g.x214b5e, m.u8(m.g.x20f090 + 19 * c + 0x11)); // [WF] MAIN 0x1DC29B..0x1DC2A9 (AH = 0)
  free1CECD0(m, ctx, m.g.x208fdc); // [WF] MAIN 0x1DC2AF
  heapSettle(m, ctx);
  return 9;
}
// Dispatcher case 2 after 0x1DBE30 returned (0x1EBB6B..0x1EBBC1), then
// 0x1EBC16.. up to the 0x1EBF20 entry.
export function mapExit(m, ctx, state) {
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EBB72
  copyBytes(m, m.g.x20fe2c, m.g.x207c90, 17); // [WF] MAIN 0x1EBB78..0x1EBB87 "data/mmapout.dat"
  flic1F0588(m, ctx, 0, 0, m.g.x20f988); // [WF] MAIN 0x1EBB99
  if (state === 9 || state === 10) { // [WF] MAIN 0x1EBBA1..0x1EBBA9
    // 0x1EC310(0x214C58, [0x214B5E]): mission text "data/miss%02.2d.dat"
    const dst = m.g.x214c58;
    m.setU8(dst, 0); // [WF] MAIN 0x1EC31x
    // [WF] MAIN 0x1EC31C..0x1EC353 / DD 0x1EF20C..0x1EF243: language 0 sprintf "data/miss%02.2d.dat"
    // (0x207CF4), else "data/miss%01d%02.2d.dat" (0x207D08) with the language byte first (MISS1NN.DAT ...)
    const lang = m.u8(m.g.x20e53d), nn = String(m.u16(m.g.x214b5e)).padStart(2, "0");
    const name = lang === 0 ? `data/miss${nn}.dat` : `data/miss${lang}${nn}.dat`;
    const size = load1CF1D0(m, ctx, name, dst); // [WF] MAIN 0x1EC3xx 0x1CF1D0
    m.setU8(dst + size, 0); // [WF] MAIN 0x1EC3xx param_1[0x1CF240(name)] = 0
  }
  return dispatcherNext(m, ctx, 2, state);
}

// ------------------------------------------------------------ brief 0x1C4E90
function atoi(m, p) { // 0x1F0E0E
  while (m.u8(p) === 0x20) p++;
  let neg = false;
  if (m.u8(p) === 0x2d) { neg = true; p++; } else if (m.u8(p) === 0x2b) p++;
  let v = 0;
  for (let c; (c = m.u8(p)) >= 0x30 && c <= 0x39; p++) v = (Math.imul(v, 10) + c - 0x30) | 0;
  return (neg ? -v : v) >>> 0;
}
// Brief entry up to the first pacer call 0x1C50B5. text = 0x214C58.
function briefEntry(m, ctx) {
  const text = m.g.x214c58;
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1C4EC3
  m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1C4EC9
  load1CF1D0(m, ctx, `data/game${String(m.u16(m.g.x214b5e)).padStart(2, "0")}.dat`, m.g.x218138); // [WF] MAIN 0x1C4ED8..0x1C4EE9
  const map = u32(m, m.g.x20938c);
  load1CF1D0(m, ctx, `data/map${String(m.u16(m.g.x233e60)).padStart(2, "0")}.dat`, map); // [WF] MAIN 0x1C4F12..
  setU32(m, m.g.x209388, map + 0xc); // [WF] MAIN 0x1D7600 (column relocation in the heap)
  // text sections: info costs, '|', enhance costs, '|', text
  const info = [], enh = [];
  let p = text, o = 0, a = 0;
  while (m.u8(p) !== 0x7c) { info.push(atoi(m, p)); while (m.u8(p) !== 0x0a) p++; p++; }
  let q = p + 2;
  while (m.u8(q) !== 0x7c) {
    enh.push(atoi(m, q));
    while (m.u8(q) !== 0x0a) q++;
    if (m.u8(q - 1) === 0x4f) o = enh.length - 1; // 'O'
    if (m.u8(q - 1) === 0x41) a = enh.length - 1; // 'A'
    q++;
  }
  q += 2;
  const r = m.u8(m.g.x214b66) + Math.imul(m.i16(m.g.x214b46), REC_SIZE(m));
  // BUILD: stride
  const st = { info, enh, body: q, o, a, nInfo: m.u8((m.g.x2124cc + 0xb9) + r), nEnh: m.u8((m.g.x2124cc + 0xeb) + r), exit: 0, done: false };
  for (let n = st.nInfo, s = q; n !== 0; s++) if (m.u8(s) === 0x7c) { n--; m.setU8(s, 0x20); } // [WF] MAIN 0x1C503x
  fe(ctx).session.brief = st;
  // 0x1ECA90 title (drawing); minimap scroll locals from [0x220144]/[0x220146] (stack)
}
function briefLocals(m, ctx) {
  const s = fe(ctx).session;
  if (s.brief) return s.brief;
  // Started from a dump: re-derive the entry locals (valid while nothing was bought on this screen).
  const text = m.g.x214c58;
  const info = [], enh = [];
  let p = text;
  while (m.u8(p) !== 0x7c) { info.push(atoi(m, p)); while (m.u8(p) !== 0x0a) p++; p++; }
  let q = p + 2;
  while (m.u8(q) !== 0x7c) { enh.push(atoi(m, q)); while (m.u8(q) !== 0x0a) q++; q++; }
  const r = m.u8(m.g.x214b66) + Math.imul(m.i16(m.g.x214b46), REC_SIZE(m));
  // BUILD: stride
  s.brief = { info, enh, body: q + 2, nInfo: m.u8((m.g.x2124cc + 0xb9) + r), nEnh: m.u8((m.g.x2124cc + 0xeb) + r), exit: 0, done: false };
  return s.brief;
}
// briefFrame: one iteration from the pacer call 0x1C50B5. Returns null at the
// next pacer call, else the brief's return value after its exit FLIC.
export function briefFrame(m, ctx, events, opts = {}) {
  gate(m, 0x1c4e90); // [WF] build verdict (verdicts.js)
  const st = briefLocals(m, ctx);
  const day = run1CC840(m, ctx, 0xfc0); // [WF] MAIN 0x1C50B5
  applyEvents(m, events);
  if (day && m.u8(m.g.x2095c4) === 1) run1EA1C0(m, ctx); // [WF] MAIN 0x1C50C8 0x1EA1C0 research day (was a throw; UNVERIFIED)
  // drawing: buttons, clock, logo, text page, prices
  if (m.u8(m.g.x2122b5) !== 0) { m.setU8(m.g.x2122b5, 0); setU32(m, m.g.x20fe28, 0); st.exit = 0; st.done = true; } // [WF] MAIN 0x1C5xxx ESC
  if (m.u8(m.g.x2122d0) !== 0) { m.setU8(m.g.x2122d0, 0); setU32(m, m.g.x20fe28, 0); st.exit = 7; st.done = true; } // [WF] MAIN 0x1C5xxx ENTER
  // held-left minimap scroll: stack locals only
  if (m.u8(m.g.x214b6f) !== 0) { // [WF] MAIN 0x1C5698
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1C56A7
    const x = m.u16(m.g.x214b52), y = m.u16(m.g.x214b54);
    const pr = rec(m);
    // page arrows use [0x2093C0]/[0x2093C2] and stack locals only
    if (x > 500 && x < 0x270 && y > 0x6c && y < 0x9e) { // info
      const cost = st.info[st.nInfo] >>> 0;
      if (cost !== 0 && cost < u32(m, pr)) {
        for (let s = st.body; m.u8(s) !== 0; s++) if (m.u8(s) === 0x7c) {
          m.setU8(s, 0x20); // [WF] MAIN 0x1C57AC
          setU32(m, pr, u32(m, pr) - cost); // [WF] MAIN 0x1C57E1
          st.nInfo++;
          break;
        }
      }
    }
    if (x > 500 && x < 0x270 && y > 0xa2 && y < 0xd4) { // enhance
      const cost = st.enh[st.nEnh] >>> 0;
      if (cost !== 0 && cost < u32(m, pr)) { st.nEnh++; setU32(m, pr, u32(m, pr) - cost); } // [WF] MAIN 0x1C586B
    }
    if (x > 0x10 && x < 0x92 && y > 0x15a && y < 0x174) { st.exit = 7; st.done = true; } // ACCEPT
    if (x > 500 && x < 0x274 && y > 0x15a && y < 0x174) { st.exit = 0; st.done = true; } // MENU
    if (x > 0x94 && x < 0xfc && y > 0x15a && y < 0x172) { st.exit = 2; st.done = true; } // MAP
  }
  // 0x1C5AA0 minimap (drawing)
  cursorDraw(m);
  cursorDone(m);
  if (!st.done) { applyEvents(m, opts.late); return null; }
  // [WF] MAIN 0x1C59D0..0x1C5A3A exit
  const r = m.u8(m.g.x214b66) + Math.imul(m.i16(m.g.x214b46), REC_SIZE(m));
  // BUILD: stride
  m.setU8((m.g.x2124cc + 0xb9) + r, st.nInfo); // [WF] MAIN 0x1C59E6
  // BUILD: stride
  m.setU8((m.g.x2124cc + 0xeb) + r, st.nEnh); // [WF] MAIN 0x1C59F2
  if (st.exit !== 9) {
    setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1C5A09
    setU32(m, m.g.x20909c, 1);
    copyBytes(m, m.g.x20fe2c, m.g.x204060, 18); // [WF] MAIN 0x1C5A1C..0x1C5A20 "data/mbrieout.dat"
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1C5A24
    flic1F0588(m, ctx, 0, 0, m.g.x20f988); // [WF] MAIN 0x1C5A3x
  }
  fe(ctx).session.brief = null;
  dispatcherNext(m, ctx, 9, st.exit);
  return st.exit;
}

// ------------------------------------------------------------ team 0x1D3BF0
// 0x1D6E50(table, mouse, end)
export function hit1D6E50(m, table, mouse, end) {
  let r = end;
  for (let e = table; m.u8(e + 8) !== end; e += 10) {
    if (!mouse) {
      const k = m.u8(e + 9);
      if (k !== 0 && m.u8(m.g.x2122b4 + k) !== 0) { m.setU8(m.g.x2122b4 + k, 0); r = m.u8(e + 8); } // [WF] MAIN 0x1D6E80
    } else {
      const x = m.u16(m.g.x214b52), y = m.u16(m.g.x214b54);
      if (m.u16(e) < x && x < m.u16(e + 4) && m.u16(e + 2) < y && y < m.u16(e + 6)) r = m.u8(e + 8);
    }
  }
  return r;
}
// teamEntry / teamFrame (all modes) / teamExit: team.js (drafts/team2).
// From 0x1D6010 (ACCEPT) through the team exit, the dispatcher exit and the
// return to 0x1C4221.
export function teamAccept(m, ctx) {
  teamAcceptHead(m, ctx);
  return teamAcceptTail(m, ctx);
}
// Up to the team's exit FLIC (the team function returns 10). In a DD network game the dispatcher
// case 7 turns that 10 into state 12, the multiplayer map screen (menus.js multiEntry), and only its
// ACCEPT continues with teamAcceptTail ([STATIC] DD 0x1EE9FA..0x1EEA1C).
export function teamAcceptHead(m, ctx) {
  gate(m, 0x1d3bf0); // [WF] build verdict (verdicts.js)
  const pr = rec(m);
  setU32(m, m.g.x214acc, (Math.imul(m.u16(pr + 0xa), 365) + m.u16(pr + 8)) >>> 0); // [WF] MAIN 0x1D5FE1..0x1D6015
  setU32(m, pr + 4, Math.trunc(u32(m, pr + 4) / 3)); // [WF] MAIN 0x1D601B..0x1D602A unsigned DIV
  // 0x1D6809 end of iteration, [EBP-0x18] = 1 -> exit 0x1D6826, return [EBP-0x40] = 10
  cursorDraw(m); // [WF] MAIN 0x1D680D
  cursorDone(m); // [WF] MAIN 0x1D6817
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1D6839
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1D683E
  copyBytes(m, m.g.x20fe2c, m.g.x2041b8, 17); // [WF] MAIN 0x1D6844..0x1D6848 "data/mselout.dat"
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1D684B
  flic1F0588(m, ctx, 0, 0, m.g.x20f988); // [WF] MAIN 0x1D6862
}
export function teamAcceptTail(m, ctx) {
  // dispatcher: state 10 -> 0x1EBC38 .. exit 0x1EBC66
  dispatcherTail(m, 10);
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1EBC79
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EBC83
  // Network flag: "LOADING MULTIPLAYER" instead of "LOADING GAME" (text draws 0x1EFEE0 / 0x1EFF30, no
  // region bytes) and no 0x1EEDB0 ([STATIC] DD 0x1EEB74..0x1EEC5A -> 0x1EECD3). Base 0x1EBD00 unreached.
  if (m.u8(m.g.x214b75) !== 0 && m.build.id !== "dd") throw new Unported(0x1ebd00, "multiplayer exit text");
  // 0x1EBD6A.. "LOADING GAME" text + present (drawing; param_10 = 0: no [0x209398] swap)
  free1CECD0(m, ctx, m.g.x20f9b4); // [WF] MAIN 0x1EBDE2
  if (m.u8(m.g.x214b7a) !== 0) free1CECD0(m, ctx, m.g.x20fb40); // [WF] MAIN 0x1EBDF0..0x1EBDF9
  heapSettle(m, ctx);
  m.setU8(m.g.x218135, m.u8(m.g.x214b65)); // [WF] MAIN 0x1EBE01..0x1EBE06
  return 0; // AL = quit flag [ESP+0xC] = 0
}

// ------------------------------------------------------------ screen entries
// enterScreen(state): from the 0x1EBF20 entry to the first pacer call of the
// screen. Events are applied after the transition FLIC.
// hooks.head(state): at the dispatcher loop head 0x1EB8D7 (runtime stop "mainMenuFrame").
// Entry routine of each pacer screen (base address, verdicts.js key).
const SCREEN_FN = { 2: 0x1dbe30, 9: 0x1c4e90, 7: 0x1d3bf0, 11: 0x1e8b00 };
export function enterScreen(m, ctx, state, events, hooks = {}) {
  gate(m, 0x1ebf20); // [WF] build verdict (verdicts.js): the 0x1EBF20 entry itself
  if (SCREEN_FN[state] !== undefined) gate(m, SCREEN_FN[state]); // [WF] and the screen entered through it
  enter1EBF20(m, ctx, state);
  applyEvents(m, events);
  if (dispatcherTail(m, state) === 6) return { quit: true }; // [WF] MAIN 0x1EB8C7 F10: state 6 before the loop head (runtime: menus.js quit path)
  hooks.head?.(state); // [WF] MAIN 0x1EB8D7
  if (state === 2) { setU32(m, m.g.x20909c, 0); mapEntry(m, ctx); return; } // [WF] MAIN 0x1EBB59..0x1EBB66
  if (state === 9) { m.setU8(m.g.x214b75, 0); briefEntry(m, ctx); return; } // [WF] MAIN 0x1EBBEF..0x1EBC03
  if (state === 7) { teamEntry(m, ctx); return; } // [WF] MAIN 0x1EBBE1 (team.js: same data writes + the stack locals)
  if (state === 12 && m.build.id === "dd") return; // DD 0x1EEA6B -> 0x1E00B0: the runtime runs menus.js multiEntry
  if (state === 11) { researchEntry(m, ctx); return; } // [WF] dispatcher case 11 -> 0x1E8B00 (research.js, drafts/team2; UNVERIFIED)
  throw new Unported(0x1eb8eb, `screen state ${state}`);
}
// frameToExit helpers used by the replay: a screen's last frame continuing
// through its exit to the next 0x1EBF20 entry.
export function screenExit(m, ctx, screen, ret) {
  // [WF] DD dispatcher case 2 0x1EE94E..0x1EE9BA and the tail 0x1EEA74..0x1EEAA6 make the base
  // writes for the map's returns 0 / 9 (the DD-only return 4 -> state 7 + net flag does not come
  // from the map): covered by the map verdict.
  // [WF] build verdict (verdicts.js): the screen's own dispatcher case and the post-switch
  // code (DD 0x1EEA74..0x1EEAA6, base 0x1EBC12..0x1EBC30) belong to the screen's verdict
  gate(m, { map: 0x1dbe30, brief: 0x1c4e90, team: 0x1d3bf0, research: 0x1e8b00 }[screen] ?? 0x1eb630);
  if (screen === "map") return mapExit(m, ctx, ret);
  if (screen === "brief") return dispatcherNext(m, ctx, 9, ret);
  if (screen === "team") return dispatcherNext(m, ctx, 7, ret); // MENU 0 / RESEARCH 11 (team.js teamExit ran the FLIC); UNVERIFIED
  if (screen === "research") return dispatcherNext(m, ctx, 11, ret); // ACCEPT 7 / MENU 0 (research.js ran the FLIC); UNVERIFIED
  throw new Unported(0x1ebc12, `exit of ${screen}`);
}
