// Mission start setup (MAIN 0x1D92E0 path inside pass 0's orders call) up to
// the first sync point. Drafted by a subagent ([WF] tags), integrated by the
// main session; checked by tools/replay-start.js against game/traces/start1.
// Recording-specific environment inputs (heap/DPMI addresses, heap
// bookkeeping, RNC over-read bytes, mouse events during the load) come from
// ctx.missionStart; see tools/fixtures/start1-inputs.js.
// [WF] DRAFT: mission start, from the return of the level load inside the
// "start mission" order (MAIN 0x1D9362) to the first mission-pass sync point
// (pacer call 0x1C428E with loop counter EBX = 0). Subagent draft, not
// integrated; every rule cites the disassembly it was read from.
//
// Executed path (see NOTES.md): the mission is started from inside a mission
// pass. 0x1C4210 (EBX = 0) -> 0x1C426A 0x1D9590 -> slot 0 -> 0x1D9A40 order
// code 1 (jump table 0x1D9950[1] = 0x1D9A9F) -> [0x214B3C] = 1 so 0x1D9B2A ->
// 0x1D92E0([0x20429C] "data/game01.dat", [0x214B5E]). After it returns:
// 0x1D8CB0(slot, 2), 0x1E0670 (slot == [0x214B46]), order code = 0, slots
// 1..7, 0x1C9B40, 0x1DD280, 0x1DBDE0, 0x1C4040 (EBX = 0: no 0x1E08B0/0x1EC920).
//
// Outside inputs (ctx.missionStart; START1_INPUTS for game/traces/start1):
//   alloc        malloc results of the file loader 0x1CED40 -> 0x1F135C (Watcom
//                nmalloc; its free list lives in heap memory outside the data
//                region), one per heap-loaded file, in load order.
//   dosAlloc     DPMI 0x100 result (real-mode segment, selector) for the
//                flag-1 file (data/sound-0.dat).
//   heapGlobals  Watcom heap bookkeeping words written by nmalloc
//                (0x20FFF4..0x210023) after the last allocation.
//   rncTail      the 4 heap bytes that follow the last unpacked stream
//                (HPAL02.DAT in the buffer [0x2093A8]): the unpacker's bit
//                reader prefetches past the end of the data (0x1F0CF6).
//   mouse        driver callback events (0x1DF2C0) delivered during the load.
//   ail          optional sound-driver hooks (music stop/start), no data effect.
// ctx (src/engine/sim/step.js context()) plus ctx.files: Map from the game's
// DOS name ("data/hfnt01.dat") to the raw (packed) file bytes.
import { run1D9590, run1C9B40, order1D9A40 } from "./orders.js";
import { worldUpdate } from "./step.js";
import { mouseEvent } from "./input.js";
import { placeRecord } from "./tail/anim.js";
import { Mem as TailMem } from "./tail/mem.js";
import { freeObject, placeObject } from "./objects.js";
import { dist1CB540 } from "./peds.js";
import { unpack1F0AD4 } from "./rncstate.js";
import { random } from "./rng.js";

// THING = g.x22013e
const PED_SIZE = 0x5c; // PEDS = g.x220140
// PLAYER = g.x2124cc, stride m.build.player.stride (base 0x417, DD 0x42D)
const s8 = (v) => (v << 24) >> 24;
const s16 = (v) => (v << 16) >> 16;

export class Unported extends Error {
  constructor(address, what = "") {
    super(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
    this.address = address;
  }
}

// Observed in game/traces/start1 (canonical boot, mission 1 started from the
// team screen). These are environment values, not derivable from the region.

const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
// BUILD: stride
const playerRec = (m, p) => m.g.x2124cc + m.build.player.stride * p; // ((p*33)*4 - p)*8 - p, [WF] MAIN 0x1D9A62..0x1D9A7E
const jumpTarget = (ctx, table, i) => (ctx.exe.u16(table + 4 * i) | (ctx.exe.u16(table + 4 * i + 2) << 16)) >>> 0;
const cstring = (m, a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; };

// 0x203A81 memset(dst, value, n) and 0x203AC3 memcpy(src, dst, n): the count
// picks the element size; n & 3 && !(n & 2) stores n/2 words (drops a byte).
function memset203A81(m, dst, val, n) {
  if (n & 3 && !(n & 2)) throw new Unported(0x203aa5, "memset with odd count stores n/2 words");
  for (let i = 0; i < n; i++) m.setU8(dst + i, val & 0xff); // [WF] MAIN 0x203A86..0x203ABD (val 0 here)
}
function memcpy203AC3(m, src, dst, n) {
  if (n & 3 && !(n & 2)) throw new Unported(0x203ae9, "memcpy with odd count copies n/2 words");
  if (!(n & 3)) { for (let i = 0; i < n; i += 4) for (let k = 0; k < 4; k++) m.setU8(dst + i + k, m.u8(src + i + k)); } // MOVSD
  else for (let i = 0; i < n; i++) m.setU8(dst + i, m.u8(src + i)); // [WF] MAIN 0x203AE2 MOVSB
}

// ------------------------------------------------------------ file loading
// Memory bus for the unpacker: heap buffers by base address, else the region.
function bus(m, heap) {
  const at = (a) => {
    for (const h of heap) if (a >= h.base && a < h.base + h.bytes.length) return [h.bytes, a - h.base];
    return null;
  };
  const mem = {
    g: m.g, // global address table (src/engine/builds.js)
    u8(a) { const h = at(a); if (h) return h[0][h[1]]; return m.u8(a); },
    setU8(a, v) { const h = at(a); if (h) h[0][h[1]] = v & 0xff; else m.setU8(a, v & 0xff); },
    u16(a) { return mem.u8(a) | (mem.u8(a + 1) << 8); },
    setU16(a, v) { mem.setU8(a, v); mem.setU8(a + 1, v >>> 8); },
  };
  return mem;
}
function rawFile(ctx, name) {
  const bytes = ctx.files?.get(name.toLowerCase());
  if (!bytes) throw new Unported(0x1cf110, `file ${name} not supplied in ctx.files`);
  return bytes;
}
// 0x1CF240(name): unpacked size from an "RNC\1" header, else the file length.
const isRnc = (b) => b[0] === 0x52 && b[1] === 0x4e && b[2] === 0x43 && b[3] === 1; // [WF] MAIN 0x1CF24B..0x1CF2A9
const size1CF240 = (b) => (isRnc(b) ? ((b[4] << 24) | (b[5] << 16) | (b[6] << 8) | b[7]) >>> 0 : b.length); // [WF] MAIN 0x1CF2AB..0x1CF2D8
// Read file bytes into a heap buffer and unpack in place when the read was short.
function readAndUnpack(m, st, base, size, raw, always, tail) {
  const buf = new Uint8Array(Math.max(size, raw.length) + 0x200);
  buf.set(raw.subarray(0, Math.min(raw.length, size)), 0); // 0x1CF190 read(handle, buf, size)
  // Heap bytes after the moved packed body (dst + unpacked + leeway) are not
  // ours; the bit reader prefetches up to 4 of them. Only the last unpack's
  // prefetch survives in the state words, so only that one is an input.
  if (tail && isRnc(raw)) buf.set(tail, size + raw[0x10]);
  st.lastBuf = { base, bytes: buf, end: Math.max(size, raw.length) };
  if (!always && Math.min(raw.length, size) === size) return; // [WF] MAIN 0x1CF07A JZ: full read, no unpack
  unpack1F0AD4(bus(m, [st.lastBuf]), base, base); // [WF] MAIN 0x1CF08E / 0x1CF209
}
// 0x1CEDA0(record): load one file-table record (0x2C bytes: name[0x1C],
// +0x1C slot ptr, +0x20 end ptr, +0x24 size, +0x28 flags, +0x2A selector).
function load1CEDA0(m, ctx, st, rec) {
  const name = cstring(m, rec);
  if (name[0] === "*") throw new Unported(0x1cedb4, `'*' record ${name}`); // [WF] MAIN 0x1CEDAB
  const raw = rawFile(ctx, name); // 0x1CF110 open (failure path 0x1CF0B9 not ported)
  const slot = u32(m, rec + 0x1c), end = u32(m, rec + 0x20);
  if (m.u8(rec + 0x28) & 1) { // [WF] MAIN 0x1CEF13 flag 1: DOS memory through DPMI
    if (u32(m, slot) !== 0) throw new Unported(0x1cef25, "DPMI 0x101 free of a loaded flag-1 file");
    const size = size1CF240(raw);
    setU32(m, rec + 0x24, size); // [WF] MAIN 0x1CEF60
    const dos = st.inputs.dosAlloc?.[st.dos++];
    if (!dos) throw new Unported(0x1cef81, "DPMI 0x100 result not supplied (inputs.dosAlloc)");
    const linear = (dos.segment << 4) >>> 0; // [WF] MAIN 0x1CEFC6..0x1CEFCC SHL ECX,4
    setU32(m, slot, linear);
    m.setU16(rec + 0x2a, dos.selector & 0xffff); // [WF] MAIN 0x1CEFCE..0x1CEFD2
    if (end) setU32(m, end, (u32(m, rec + 0x24) + linear) >>> 0); // [WF] MAIN 0x1CEFD6..0x1CEFE4
    if (linear < m.g.x234662 && linear + size > m.g.x204030) throw new Unported(0x1ceff5, "DOS block overlaps the data region");
    // [WF] MAIN 0x1CEFE6..0x1CF002 zero fill of the DOS block (conventional memory, outside the region)
    readAndUnpack(m, st, linear, u32(m, rec + 0x24), raw, false);
    return;
  }
  if (u32(m, slot) !== 0) { // [WF] MAIN 0x1CF004..0x1CF00B
    // [WF] MAIN 0x1CF00D..0x1CF01D: free(ptr, size) via 0x1CED70 ([0x207F20] -= size), slot = 0
    throw new Unported(0x1cf012, "free of an already loaded file (Watcom nfree state)");
  }
  const size = size1CF240(raw); // [WF] MAIN 0x1CF024
  setU32(m, rec + 0x24, size); // [WF] MAIN 0x1CF02D
  setU32(m, m.g.x207f20, (u32(m, m.g.x207f20) + size) >>> 0); // [WF] MAIN 0x1CED44..0x1CED52 (0x1CED40)
  const ptr = st.inputs.alloc?.[st.alloc++]; // [WF] MAIN 0x1CED58 malloc(size + 0x100)
  if (ptr === undefined) throw new Unported(0x1ced58, `malloc result for ${name} not supplied (inputs.alloc)`);
  if (ptr === 0) throw new Unported(0x1cf053, "malloc failure path");
  if (ptr < m.g.x234662 && ptr + size + 0x100 > m.g.x204030) throw new Unported(0x1ced58, "heap block overlaps the data region");
  setU32(m, slot, ptr); // [WF] MAIN 0x1CF03E..0x1CF041
  if (end) setU32(m, end, (ptr + u32(m, rec + 0x24)) >>> 0); // [WF] MAIN 0x1CF043..0x1CF04F
  readAndUnpack(m, st, ptr, u32(m, rec + 0x24), raw, false); // [WF] MAIN 0x1CF069..0x1CF08E
}
// 0x1CEC20(table): load every record until +0x1C == 0 (error exits not ported).
function load1CEC20(m, ctx, st, table) {
  for (let rec = table; u32(m, rec + 0x1c) !== 0; rec += 0x2c) load1CEDA0(m, ctx, st, rec); // [WF] MAIN 0x1CEC27..0x1CECA0
}
// 0x1CF1D0(name, dst): open, read the whole file to dst, unpack(dst, dst).
function load1CF1D0(m, ctx, st, name, dst) {
  // [STATIC] MAIN 0x1CF1E2..0x1CF1F1: open (0x1CF110) failing with -1 skips read and unpack and
  // returns -1; the destination keeps its contents. A name absent from the game's DATA
  // directory is such a failure (mission 50 / country 24 asks for data/hpal00.dat, which no
  // root on the CD has; the original starts that mission normally, game/traces/c24).
  if (ctx.files && !ctx.files.has(name.toLowerCase())) return -1;
  const raw = rawFile(ctx, name); // [WF] MAIN 0x1CF1E2
  readAndUnpack(m, st, dst, size1CF240(raw), raw, true, st.inputs.rncTail); // [WF] MAIN 0x1CF1F4..0x1CF209
}

// ------------------------------------------------------------ 0x1D92E0 tail
function digits(m, a, v) {
  m.setU8(a, (Math.trunc(v / 10) + 0x30) & 0xff); // [WF] MAIN 0x1D938F..0x1D9396 (IDIV 10, +'0')
  m.setU8(a + 1, ((v % 10) + 0x30) & 0xff); // [WF] MAIN 0x1D93A0..0x1D93AA
}
// 0x203951: per HBLK tile, bit c of [0x2123CC + k] = sub-block c fully empty
// (16 dwords at stride 0x14 all zero). Reads the HBLK01.DAT copy at [0x209390].
function blockMasks203951(m, ctx) {
  const hblk = ctx.hblk;
  const hv = new DataView(hblk.buffer, hblk.byteOffset, hblk.byteLength);
  const rd = (o) => { if (o < 0 || o + 4 > hblk.length) throw new Unported(0x203977, `HBLK read at ${o}`); return hv.getUint32(o, true); };
  let esi = 0;
  let edi = m.g.x2123cc; // [WF] MAIN 0x20395D
  for (let dx = 0xff; dx >= 0; dx--, edi++) { // [WF] MAIN 0x203962 / 0x203990..0x203993
    m.setU8(edi, 0); // [WF] MAIN 0x203966
    for (let cl = 0; cl < 6; cl++) { // [WF] MAIN 0x203969 / 0x203989..0x20398E
      let eax = rd(esi); // [WF] MAIN 0x20396B..0x203970 ([0x209390] + [ESI])
      esi += 4;
      let empty = true;
      for (let ch = 0xf; ch >= 0; ch--, eax += 0x14) if (rd(eax) !== 0) { empty = false; break; } // [WF] MAIN 0x203975..0x203981
      if (empty) m.setU8(edi, m.u8(edi) | (1 << cl)); // [WF] MAIN 0x203983..0x203987
    }
  }
}

function run1D92E0Tail(m, ctx, st) {
  const esi = m.g.x20429c; // name buffer argument (0x1D9ACA / 0x1D9B33)
  if (m.u8(m.g.x218135) !== 2) throw new Unported(m.build.id === "dd" ? 0x1db747 : 0x1d93d9, `level mode ${m.u8(m.g.x218135)} (only 2 ported)`); // [WF] MAIN 0x1D931D..0x1D9329
  if (m.u16(m.g.x233e60) === 0) m.setU16(m.g.x233e60, 1); // [WF] MAIN 0x1D9362..0x1D9371
  digits(m, m.g.x207f6c, m.u16(m.g.x233e60)); // [WF] MAIN 0x1D937A..0x1D93AA ("data/mapNN.dat")
  load1CEC20(m, ctx, st, m.g.x207f38); // [WF] MAIN 0x1D93A5..0x1D93B0
  if (m.u8(m.g.x214b7a)) { // [WF] MAIN 0x1D93B5..0x1D93C0
    load1CEC20(m, ctx, st, m.g.x2080f0); // [WF] MAIN 0x1D93C2..0x1D93C7 sound-0.dat / .tab
    // 0x1EC750: relocates the SOUND-0.TAB copy (heap, +0x0E/+0x12 of each record)
    // and registers samples with the AIL driver 0x1F03D9: no data-region bytes.
    ctx.ail?.registerSamples?.();
  }
  blockMasks203951(m, ctx); // [WF] MAIN 0x1D93D4 CALL 0x203951
  if (m.build.id === "dd") {
    // [WF] DD 0x1DB71B..0x1DB735 CALL 0x1DE500([0x20CB8C], [0x20CB90], [0x20CBB0]) (= base 0x1DBC60, identical):
    // heap-only record relocation, as base 0x1D916B. Base's second 0x1DBC60 call (0x1D9187) has no DD counterpart.
    setU32(m, m.g.x209388, (u32(m, m.g.x20938c) + 0xc) >>> 0); // [WF] DD 0x1DB738..0x1DB744 CALL 0x1D9800([0x20CBDC]) (= base 0x1D7600; store at 0x1D982B)
  }
  // [0x218135] == 2, so 0x1D93D9 (mode 4 reload) is skipped. [WF] MAIN 0x1D93D9..0x1D93E0
  run1D9140(m, ctx, st); // [WF] MAIN 0x1D9412
  void esi;
}

// 0x1C9590: per-mission player/agent setup tables.
function run1C9590(m, ctx) {
  for (let k = 0; k < 0x80; k++) { // [WF] MAIN 0x1C9591..0x1C95D4 (4 per pass, 0x20 passes)
    const a = m.g.x233ee2 + 0xf * k + 6;
    m.setU8(a, m.u8(a) & 0xef);
  }
  m.setU8(m.g.x207ee4, m.u8(m.g.x233eda)); // [WF] MAIN 0x1C95D6..0x1C95DF
  setU32(m, m.g.x207ee8, 0); // [WF] MAIN 0x1C95E9
  m.setU8(m.g.x207ee5, m.u8(m.g.x233edb)); // [WF] MAIN 0x1C95E4..0x1C95EF
  setU32(m, m.g.x207eec, 0); // [WF] MAIN 0x1C95F9
  m.setU8(m.g.x207ee6, m.u8(m.g.x233edc)); // [WF] MAIN 0x1C95F4..0x1C95FF
  m.setU8(m.g.x207ee7, m.u8(m.g.x233edd)); // [WF] MAIN 0x1C9604..0x1C960B
  for (let i = 0; i < 0x40; i++) m.setU8(m.g.x21039b + 0x14 * i, 0xd); // [WF] MAIN 0x1C9610..0x1C962C
  for (let p = 0; p < m.u8(m.g.x207ee4); p++) { // [WF] MAIN 0x1C966D..0x1C967B
    if (p === m.i16(m.g.x214b46)) continue; // [WF] MAIN 0x1C9632..0x1C963B
    if (m.u8(playerRec(m, p) + 0xe) & 2) run1C9690(m, ctx, p & 0xff); // [WF] MAIN 0x1C9656..0x1C9664 (PUSH AL = p)
  }
}
// 0x1C9690(p): agents and loadout of a computer-controlled syndicate p.
// Argument on the stack (byte at [ESP+0x18]).
function run1C9690(m, ctx, p) {
  const R = playerRec(m, p);
  let esi = m.g.x220140 + 8 * p * PED_SIZE; // [WF] MAIN 0x1C9696..0x1C96B6 (0x2E0 * p)
  let dl = (p << 3) & 0xff; // [WF] MAIN 0x1C96BB
  while (!(m.u8(esi + 0x1c) & 2)) { esi += PED_SIZE; dl = (dl + 1) & 0xff; } // [WF] MAIN 0x1C96B8..0x1C96CC
  m.setU8(R + 0xb5, dl); // [WF] MAIN 0x1C96EF (0x212581)
  m.setU16(R + m.build.player.active, 1); // [WF] MAIN 0x1C96FD (0x2128D7); DD 0x1CAF37 (+0x421)
  for (let k = 0; k < 0x12; k++) m.setU8(R + 0x124 + 0x28 * k, 0); // [WF] MAIN 0x1C9710..0x1C9753 (0x2125F0)
  m.setU8(m.g.x210389 + 2 * p, 0); // [WF] MAIN 0x1C975B
  m.setU8(m.g.x210388 + 2 * p, 1); // [WF] MAIN 0x1C9768
  for (let j = 0; j < m.u8(m.g.x207ee5); j = (j + 1) & 0xff, esi += PED_SIZE) { // [WF] MAIN 0x1C976F..0x1C9771 JBE, 0x1C9AF9..0x1C9B0E JC
    if (!(m.u8(esi + 0x1c) & 2)) continue; // [WF] MAIN 0x1C9777..0x1C977B
    const a = R + 0x28 * j; // agent record: +0x11E type word, +0x120 flags, +0x124 index, +0x125/+0x127 ammo/type pairs
    m.setU8(esi + 0x1d, m.u8(esi + 0x1d) | 0x10); // [WF] MAIN 0x1C97A6..0x1C97B5
    m.setU8(a + 0x124, (j + 1) & 0xff); // [WF] MAIN 0x1C97BF..0x1C97CC (0x2125F0)
    m.setU16(a + 0x11e, 0x10); // [WF] MAIN 0x1C97C7 / 0x1C97D8 (0x2125EA)
    const ch = m.u8(m.g.x233ee1); // [WF] MAIN 0x1C97D2
    let wt;
    if (ch === 0) { // [WF] MAIN 0x1C97DF..0x1C97E1
      // Best weapon: largest nonzero count byte [0x207EF0 + 2i] among entries whose
      // [0x20BC35 + 0x1F5 * i] word is 0x960, until type byte [0x207EF1 + 2i] is 0.
      let bh = 0, cl = 0; // [WF] MAIN 0x1C97E7..0x1C97E9
      for (let bl = 0; m.u8(m.g.x207ef1 + 2 * bl) !== 0; bl = (bl + 1) & 0xff) { // [WF] MAIN 0x1C97ED..0x1C9826
        const c = m.u8(m.g.x207ef0 + 2 * bl); // [WF] MAIN 0x1C9801
        if (c && m.u16(m.g.x20bc35 + 0x1f5 * bl) === 0x960 && bh < c) { cl = bl; bh = c; } // [WF] MAIN 0x1C9807..0x1C9822 (JNC unsigned)
      }
      wt = m.u8(m.g.x207ef1 + 2 * cl); // [WF] MAIN 0x1C985C (MOVZX)
    } else if (ch === 7 && m.build.id === "dd") {
      // [WF] DD 0x1CB08B..0x1CB0FC: PUSH 7; CALL 0x1C6750 (= base 0x1C4E50, the level-block RNG word,
      // DD [0x2219B8] = level +0); AX <= 6 always (remainder mod 7), so the JA 0x1CB0FC (type word
      // left as it was) is not reachable; table 0x1CAEB0 cases 0x1CB0B1..0x1CB0F3 store 3..9.
      wt = random(m.level, 7) + 3; // [WF] DD 0x1CB094..0x1CB0F3
      // [WF] DD 0x1CB0FC..0x1CB129: the ammo word is read back from the type word just stored
    } else wt = ch; // [WF] MAIN 0x1C9886..0x1C988A; DD 0x1CB133..0x1CB14A
    m.setU16(a + 0x127, wt); // [WF] MAIN 0x1C986C / 0x1C988A (0x2125F3)
    m.setU16(a + 0x125, m.u16(m.g.x20e76a + 2 * wt)); // [WF] MAIN 0x1C9874..0x1C987C / 0x1C9895..0x1C989D (0x2125F1)
    let cl = 1; // [WF] MAIN 0x1C98AA
    if (m.u8(m.g.x233ede)) { // [WF] MAIN 0x1C98A4..0x1C98AE
      m.setU16(a + 4 + 0x127, 0xc); // [WF] MAIN 0x1C98F4
      m.setU16(a + 4 + 0x125, 0xc7); // [WF] MAIN 0x1C98FD
      cl = 2; // [WF] MAIN 0x1C98FB
    }
    if (m.u8(m.g.x233edf)) { // [WF] MAIN 0x1C9904..0x1C990B
      m.setU16(a + 4 * cl + 0x125, 0x32); // [WF] MAIN 0x1C9952
      m.setU16(a + 4 * cl + 0x127, 1); // [WF] MAIN 0x1C995A
    }
    const bh = m.u8(m.g.x207ee7); // [WF] MAIN 0x1C9962
    if (bh <= 3) { // [WF] MAIN 0x1C9968 JA
      const t = jumpTarget(ctx, 0x1c9680, bh); // [WF] MAIN 0x1C9975 (DD 0x1CB1FC, table 0x1CAECC via tools/data/dd-code-map.json)
      const v = { 0x1c997d: 0, 0x1c99ba: 0xaaa, 0x1c99f4: 0x1554, 0x1c9a2e: 0x1ffe }[t];
      if (v === undefined) throw new Unported(t, "0x1C9680 jump target");
      m.setU16(a + 0x120, v); // [WF] MAIN 0x1C99AD / 0x1C99E8 / 0x1C9A22 / 0x1C9A5C (0x2125EC)
    }
    const e = m.g.x210398 + 0x14 * (8 * p + j); // [WF] MAIN 0x1C9A66..0x1C9A91
    m.setU8(e, 0xff); // [WF] MAIN 0x1C9A93
    m.setU8(e + 2, 0); // [WF] MAIN 0x1C9A9B
    m.setU8(e + 1, m.u8(m.g.x233ee0)); // [WF] MAIN 0x1C9A96 / 0x1C9A9F
    m.setU8(e + 3, 0); m.setU8(e + 4, 0); m.setU8(e + 5, 0); m.setU8(e + 6, 0); m.setU8(e + 8, 0); // [WF] MAIN 0x1C9AA4..0x1C9AC2
    m.setU16(e + 0xa, 0); // [WF] MAIN 0x1C9ACD
    m.setU8(e + 7, p); // [WF] MAIN 0x1C9AD5
    setU32(m, e + 0x10, 0); // [WF] MAIN 0x1C9AED
    setU32(m, e + 0xc, m.g.x220140 + PED_SIZE * (m.u8(R + 0xb5) + j)); // [WF] MAIN 0x1C9AD8..0x1C9AF6
  }
  run1D8CB0(m, ctx, p, 0x1002); // [WF] MAIN 0x1C9B14..0x1C9B25
}
// 0x1D7680: initial +0x14 counter of each vehicle record (0x225D40, stride 0x2A).
function run1D7680(m) {
  for (let r = m.g.x225d40; r < m.g.x2267c0; r += 0x2a) { // [WF] MAIN 0x1D7680..0x1D77CF
    if (m.u8(r + 0x18) === 0) continue; // [WF] MAIN 0x1D7691
    const t = m.u8(r + 0x19);
    let v = null;
    if (t === 1 || t === 2) v = 0x258; // [WF] MAIN 0x1D7716..0x1D7726
    else if (t === 5 || t === 6) v = 0x64; // [WF] MAIN 0x1D76F8..0x1D773C
    else if (t === 9 || t === 10) v = 0x50; // [WF] MAIN 0x1D7700..0x1D7752
    else if (t === 13 || t === 14) v = 0x1e; // [WF] MAIN 0x1D770C..0x1D7768
    else if (t === 0x11 || t === 0x12) v = 0x28; // [WF] MAIN 0x1D76D3..0x1D777E
    else if (t === 0x1c || t === 0x1d) v = 0x0a; // [WF] MAIN 0x1D76E3..0x1D7794
    else if (t === 0x24 || t === 0x25) v = 0x78; // [WF] MAIN 0x1D76B6..0x1D77AA
    else if (t === 0x28 || t === 0x29) v = 0x73; // [WF] MAIN 0x1D76C6..0x1D77C0
    if (v !== null) m.setU16(r + 0x14, v);
  }
}
// 0x1D9050: one-past-last used ped / vehicle / object record pointers.
function run1D9050(m) {
  let ebx = m.g.x225d40, ecx = m.g.x2267c0, esi = m.g.x2296a0; // [WF] MAIN 0x1D9052..0x1D9062
  if (m.u8(m.g.x214b72) === 0 && !(m.build.id === "dd" && m.u8(m.g.x214b75) !== 0)) { // [WF] MAIN 0x1D905C..0x1D9069; DD 0x1DB1FC..0x1DB216 also [0x21DB57] == 0
    for (let e = m.g.x225ce4; e >= m.g.x220140 && m.u8(e + 0x18) === 0; e -= 0x5c) ebx = e; // [WF] MAIN 0x1D906F..0x1D908D
    for (let e = m.g.x226796; e >= m.g.x225d40 && m.u8(e + 0x18) === 0; e -= 0x2a) ecx = e; // [WF] MAIN 0x1D908F..0x1D90AD
    for (let e = m.g.x229682; e >= m.g.x2267c0 && m.u8(e + 0x18) === 0; e -= 0x1e) esi = e; // [WF] MAIN 0x1D90AF..0x1D90CD
  }
  setU32(m, m.g.x214b1c, esi); // [WF] MAIN 0x1D90CF
  setU32(m, m.g.x214b0c, ecx); // [WF] MAIN 0x1D90D5 (excluded ISR range, still written)
  setU32(m, m.g.x214b10, ebx); // [WF] MAIN 0x1D90DB
}
// 0x1D9140: post-load setup (map relocation, palette, wind).
function run1D9140(m, ctx, st) {
  // 0x1D7600([0x20938C]): [0x209388] = map + 0xC; the 0x3000 column dwords are relocated in the heap.
  if (m.build.id !== "dd") setU32(m, m.g.x209388, (u32(m, m.g.x20938c) + 0xc) >>> 0); // [WF] MAIN 0x1D7600 (decompile + 0x1D914E call); DD: in 0x1DB620 (run1D92E0Tail)
  // 0x1DBC60 x2: add a base to each 6-byte record between two heap pointers (heap only).
  setU32(m, m.g.x214af8, 0); // [WF] MAIN 0x1D9197
  if (m.u8(m.g.x214b75) === 0) run1C9590(m, ctx); // [WF] MAIN 0x1D918C..0x1D91A1
  run1D7680(m); // [WF] MAIN 0x1D91A6
  // 0x2001D7(0x12): video mode + INT 33h ranges; 0x200266(0): VGA latches. No region bytes.
  let name;
  if (m.u8(m.g.x214b75) !== 0) { // network game: a fixed palette, sprintf(buf, "data/hpal01.dat") ([STATIC] DD 0x1DB32F..0x1DB339)
    if (m.build.id !== "dd") throw new Unported(0x1d91c9, "network palette name");
    name = cstring(m, m.dg.d207aa4);
  } else {
    const pal = m.u8(m.g.x2081a0 + m.u16(m.g.x214b5e)); // [WF] MAIN 0x1D91DD..0x1D91EB
    name = `data/hpal${String(pal).padStart(2, "0")}.dat`; // [WF] MAIN 0x1D91FB sprintf("data/hpal%02d.dat") into dead stack
  }
  load1CF1D0(m, ctx, st, name, u32(m, m.g.x2093a8)); // [WF] MAIN 0x1D920F
  // 0x200223([0x209398], 0): clears the heap screen; 0x200166: DAC upload. No region bytes.
  setU32(m, m.g.x209354, (u32(m, m.g.x209338) + 6) >>> 0); // [WF] MAIN 0x1D9234..0x1D9241
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1D9246
  m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1D924C
  m.setU8(m.g.x214b80, 0); // [WF] MAIN 0x1D9252
  run1D9050(m); // [WF] MAIN 0x1D9258
  for (let a = m.g.x215c1c; a < m.g.x215c1c + 0x200; a += 2) m.setU8(a, 0); // [WF] MAIN 0x1EC7C0..0x1EC808
  m.setU8(m.g.x233ca7, 0x10); // [WF] MAIN 0x1D9274 wind strength
  m.setU8(m.g.x233ca6, 0x14); // [WF] MAIN 0x1D927A
  m.setU8(m.g.x233ca9, 0x01); // [WF] MAIN 0x1D927F
  m.setU8(m.g.x233ca8, 0x10); // [WF] MAIN 0x1D928C wind direction
  m.setU16(m.g.x233ca4, 0xd48); // [WF] MAIN 0x1D9295
  m.setU16(m.g.x233ca0, ((m.i16(m.g.x20ebb0) << 4) >> 8) & 0xffff); // [WF] MAIN 0x1D9285..0x1D92A1
  m.setU8(m.g.x233caa, 0x28); // [WF] MAIN 0x1D92B3
  m.setU8(m.g.x233cab, 0x0a); // [WF] MAIN 0x1D92BC
  m.setU16(m.g.x233ca2, ((m.i16(m.g.x20edb0) << 4) >> 8) & 0xffff); // [WF] MAIN 0x1D92A7..0x1D92C2
  if (m.i16(m.g.x233e64) < 0x12) m.setU16(m.g.x233e64, 0x12); // [WF] MAIN 0x1D926D / 0x1D92C8..0x1D92CE (signed)
  if (m.build.id === "dd") run1DB43D(m);
}
// DD 0x1DB590(x, y): free every thing linked in map cell (x, y): grid word level+6 + 2*(x + 128*y)
// (0x2219BE), chain through each thing's +0 link (things at level+0x8006, 0x2299BE); the next link is
// read before 0x1DFB40 (= base 0x1DD2A0 freeObject) unlinks it.
function clearCell1DB590(m, x, y) {
  const level = m.level;
  let link = level.u16(6 + 2 * (s16(x) + (s16(y) << 7))); // [WF] DD 0x1DB591..0x1DB5A0
  while (link !== 0) { // [WF] DD 0x1DB5A8 / 0x1DB5C3
    const t = 0x8006 + link; // [WF] DD 0x1DB5AF..0x1DB5B2
    link = level.u16(t); // [WF] DD 0x1DB5B8
    freeObject(level, t); // [WF] DD 0x1DB5BB (0x1DFB40)
  }
}
// DD 0x1DB43D..0x1DB4A3: the tail DD added to 0x1DB2F0 (base 0x1D9140 has none).
function run1DB43D(m) {
  const mission = m.u16(m.g.x214b5e);
  // [WF] DD 0x1DB43D..0x1DB473: missions 8 and 0x1A free the objects on fixed map tiles (0x1DB590 -> 0x1DFB40)
  if (mission === 8) { clearCell1DB590(m, 0x59, 0x41); clearCell1DB590(m, 0x52, 0x39); } // [WF] DD 0x1DB43D..0x1DB45C
  if (mission === 0x1a) clearCell1DB590(m, 5, 0x47); // [WF] DD 0x1DB45F..0x1DB472
  m.setU16(m.dg.d20cba8, 0); // [WF] DD 0x1DB475..0x1DB47C
  m.setU16(m.dg.d20cbaa, 0); // [WF] DD 0x1DB482
  for (let w = m.g.x2296a0; w < m.g.x22dea0; w += 0x24) // [WF] DD 0x1DB477..0x1DB4A3 objects 0x232F20..0x237720, stride 0x24
    if (m.u8(w + 0x19) === 2) m.setU8(w + 0x19, 5); // [WF] DD 0x1DB490..0x1DB496
}

// ------------------------------------------------------------ agents
// 0x1D9490(x, y, z): first free object record (+0x18 == 0 or >= 6 signed).
function alloc1D9490(m, x, y, z) {
  for (let w = m.g.x2296a0; w < m.g.x22dea0; w += 0x24) { // [WF] MAIN 0x1D9491..0x1D94F5
    const k = s8(m.u8(w + 0x18));
    if (k !== 0 && k < 6) continue; // [WF] MAIN 0x1D949E..0x1D94A8 (JL signed)
    memset203A81(m, w, 0, 0x24); // [WF] MAIN 0x1D94AA..0x1D94AF
    m.setU16(w + 4, x & 0xffff); // [WF] MAIN 0x1D94BB
    m.setU16(w + 6, y & 0xffff); // [WF] MAIN 0x1D94C3
    m.setU16(w + 8, z & 0xffff); // [WF] MAIN 0x1D94CB
    m.setU8(w + 0x18, 4); // [WF] MAIN 0x1D94DC
    placeObject(m.level, w - m.level.address, s16(m.u16(w + 4)), s16(m.u16(w + 6)), s16(z)); // [WF] MAIN 0x1D94CF..0x1D94E0 (0x1DD700)
    return w;
  }
  return 0; // [WF] MAIN 0x1D94F7
}
// 0x1EDF40(weapon, ped): append the weapon to the ped's carried list.
function carry1EDF40(m, w, ped) {
  m.setU16(w + 0x1c, 0); // [WF] MAIN 0x1EDF4D
  const di = m.u16(ped + 0x3a); // [WF] MAIN 0x1EDF51
  if (di) {
    let eax = m.g.x22013e + di; // [WF] MAIN 0x1EDF5A..0x1EDF5F
    let n = 0;
    while (m.u16(eax + 0x1c) !== 0) { eax = m.g.x22013e + m.u16(eax + 0x1c); n++; } // [WF] MAIN 0x1EDF64..0x1EDF7F
    if ((n & 0xffff) >= 7) return; // [WF] MAIN 0x1EDF81..0x1EDF89 (list full: not linked)
    m.setU16(w + 0x1e, (eax - m.g.x22013e) & 0xffff); // [WF] MAIN 0x1EDF8B..0x1EDF93
    m.setU16(eax + 0x1c, (w - m.g.x22013e) & 0xffff); // [WF] MAIN 0x1EDF97..0x1EDF9F
  } else {
    m.setU16(w + 0x1e, (ped - m.g.x22013e) & 0xffff); // [WF] MAIN 0x1EDFA5..0x1EDFAC
    m.setU16(ped + 0x3a, (w - m.g.x22013e) & 0xffff); // [WF] MAIN 0x1EDFB0..0x1EDFB7
  }
  m.setU8(w + 0xa, m.u8(w + 0xa) | 1); // [WF] MAIN 0x1EDFBB..0x1EDFCB
  m.setU16(w + 0x20, (ped - m.g.x22013e) & 0xffff); // [WF] MAIN 0x1EDFBE..0x1EDFC7
}
// 0x1D8F90(ped, type, ammo): create a weapon at the ped and give it.
function give1D8F90(m, ped, type, ammo) {
  const w = alloc1D9490(m, m.i16(ped + 4), m.i16(ped + 6), m.i16(ped + 8)); // [WF] MAIN 0x1D8F96..0x1D8FA5 (MOVSX)
  if (!w) return 0; // [WF] MAIN 0x1D8FAF
  m.setU16(w + 0x12, 0xffff); // [WF] MAIN 0x1D8FB3
  m.setU8(w + 0x1a, 0); // [WF] MAIN 0x1D8FB9
  m.setU16(w + 0xe, 0); // [WF] MAIN 0x1D8FC1
  m.setU8(w + 0x19, type & 0xff); // [WF] MAIN 0x1D8FBD / 0x1D8FC8
  m.setU16(w + 0x14, ammo & 0xffff); // [WF] MAIN 0x1D8FCB..0x1D8FD0
  carry1EDF40(m, w, ped); // [WF] MAIN 0x1D8FD4
  return w;
}
function freeCarried(m, ped) {
  let di = m.u16(ped + 0x3a); // [WF] MAIN 0x1D8D6D / 0x1D8F39
  while (di) {
    const o = m.g.x22013e + di; // [WF] MAIN 0x1D8D76..0x1D8D7B
    di = m.u16(o + 0x1c); // [WF] MAIN 0x1D8D81 (next read before the free)
    freeObject(m.level, o - m.level.address); // [WF] MAIN 0x1D8D85 (0x1DD2A0)
  }
}
// 0x1D8CB0(p, flags): build player p's agents from the team table at
// 0x2125EA + 0x28k + 0x417p (k < 0x12) and remove the unused agent slots.
export function run1D8CB0(m, ctx, p, arg) {
  const flag = new Uint16Array(8); // [WF] MAIN 0x1D8CB7..0x1D8CC9 (stack words)
  for (let s = 0; s < 4; s++) for (let a = 0; a < 8; a++) setU32(m, m.g.x211cec + 32 * s + 4 * a, 0); // [WF] MAIN 0x1D8CCB..0x1D8CF3
  const pr = playerRec(m, p);
  for (let k = 0; k < 0x12; k++) { // [WF] MAIN 0x1D8CF5..0x1D8EDC
    const rec = pr + 0x28 * k;
    const b = m.u8(rec + 0x124); // 0x2125F0 [WF] MAIN 0x1D8D39
    if (!b) continue; // [WF] MAIN 0x1D8D3F
    if (b > 8) throw new Unported(0x1d8d68, `agent index ${b} writes past the 8-word stack flags`);
    const ped = m.g.x220140 + PED_SIZE * ((m.u8(pr + 0xb5) + b - 1) | 0); // 0x212581 [WF] MAIN 0x1D8D47..0x1D8D66
    flag[b - 1] = 1; // [WF] MAIN 0x1D8D68
    freeCarried(m, ped); // [WF] MAIN 0x1D8D6D..0x1D8D90
    m.setU16(ped + 0x3a, 0); // [WF] MAIN 0x1D8DCB
    m.setU16(ped + 0x3c, m.u16(rec + 0x120)); // 0x2125EC [WF] MAIN 0x1D8DD1..0x1D8DD8
    m.setU16(ped + 0x14, m.u16(rec + 0x11e)); // 0x2125EA [WF] MAIN 0x1D8DDC..0x1D8DE3
    m.setU16(ped + 0x1c, (arg | 0x400) & 0xffff); // [WF] MAIN 0x1D8DE7..0x1D8DEF
    const di = m.u16(ped + 0xa) & 0xfef6; // [WF] MAIN 0x1D8DF3 / 0x1D8DFB
    m.setU8(ped + 0x19, 0); // [WF] MAIN 0x1D8E05
    m.setU16(ped + 0xc, 0); // [WF] MAIN 0x1D8E0E
    m.setU16(ped + 0xa, di); // [WF] MAIN 0x1D8E16
    if (m.build.id === "dd") {
      m.setU16(ped + 0x20, 0); // [WF] DD 0x1DAEFB
      for (let o = 0x47; o <= 0x52; o++) m.setU8(ped + o, (o - 0x47) % 4 === 3 ? 0 : 0x80); // [WF] DD 0x1DAF01..0x1DAF25, 0x1DAF31, 0x1DAF43
      if (m.u8(m.g.x214b75) !== 0) { // network: agent b placed on a 2x4 grid of half tiles around the thing after
        // the team (ped b5 + 4, EBP set at DD 0x1DAE03..0x1DAE2C), 0x1DFE00(ped, x, y, z) ([STATIC] DD 0x1DAF58..0x1DAFA4)
        const base = m.g.x220140 + PED_SIZE * (m.u8(pr + 0xb5) + 4);
        const s16 = (v) => (v << 16) >> 16;
        const x = s16((m.i16(base + 4) & 0xff00) + (((b - 1) >> 1) << 7) + 0x40); // [STATIC] DD 0x1DAF7E..0x1DAFA1 (CWDE)
        const y = s16((m.u16(base + 6) & 0xff00) + (((b - 1) & 1) << 7) + 0x40); // [STATIC] DD 0x1DAF5F..0x1DAF7B (MOVSX DX)
        placeRecord(new TailMem(m.level), ped, x, y, m.i16(base + 8)); // [STATIC] DD 0x1DAF58 z = MOVSX [EBP+8]
      }
    }
    const sel = (m.u16(ped + 0x3c) & 6) >> 1; // [WF] MAIN 0x1D8DF7..0x1D8E14
    const t = jumpTarget(ctx, 0x1d8ca0, sel); // [WF] MAIN 0x1D8E1F (DD 0x1DAFC0, table 0x1DADA4 via tools/data/dd-code-map.json)
    const v = { 0x1d8e27: 0x28, 0x1d8e31: 0x30, 0x1d8e3b: 0x38, 0x1d8e45: 0x40 }[t];
    if (v === undefined) throw new Unported(t, "0x1D8CA0 jump target");
    m.setU8(ped + 0x56, v); // [WF] MAIN 0x1D8E27..0x1D8E49
    m.setU8(ped + 0x55, v);
    for (let j = 0; j < 8; j++) { // [WF] MAIN 0x1D8E4D..0x1D8ECD
      const e = rec + 4 * j;
      const type = m.u16(e + 0x127); // 0x2125F3 [WF] MAIN 0x1D8E96
      if (type === 0) continue; // [WF] MAIN 0x1D8E9E JBE
      const ammo = m.i16(e + 0x125); // 0x2125F1 MOVSX [WF] MAIN 0x1D8EA0
      setU32(m, m.g.x211cec + 32 * k + 4 * j, give1D8F90(m, ped, type, ammo)); // [WF] MAIN 0x1D8EB9..0x1D8EC1
    }
  }
  if (arg === 0x1002) return; // [WF] MAIN 0x1D8EE2
  for (let k = 0; k < 8; k++) { // [WF] MAIN 0x1D8EF6..0x1D8F76
    if (flag[k]) continue; // [WF] MAIN 0x1D8EFB
    const ped = m.g.x220140 + PED_SIZE * (k + m.u8(pr + 0xb5)); // [WF] MAIN 0x1D8F02..0x1D8F37
    if (m.build.id === "dd" && m.u8(m.g.x214b75) !== 0) { // network: the unused agent stays as a corpse ([STATIC] DD 0x1DB0C0..0x1DB0E3)
      m.setU8(ped + 0x19, 0x1a); // [STATIC] DD 0x1DB0D0
      m.setU16(ped + 0x1c, 0); // [STATIC] DD 0x1DB0D7
      m.setU8(ped + 0xa, m.u8(ped + 0xa) | 1); // [STATIC] DD 0x1DB0D4..0x1DB0E0
      continue;
    }
    freeCarried(m, ped); // [WF] MAIN 0x1D8F39..0x1D8F59
    freeObject(m.level, ped - m.level.address); // [WF] MAIN 0x1D8F5C
    memset203A81(m, ped, 0, 0x5c); // [WF] MAIN 0x1D8F64..0x1D8F69
  }
}

// ------------------------------------------------------------ 0x1E0670
// 0x1D2330(x, y): set the view (clamped, even low byte), redraw everything.
function view1D2330(m, ctx, x, y) {
  setU32(m, m.g.x214ae8, 0); // [WF] MAIN 0x1D233D
  setU32(m, m.g.x214ae4, 0); // [WF] MAIN 0x1D2343
  let bx = s16(x), ax = s16(y);
  if (bx > m.i16(m.g.x233e66)) bx = m.i16(m.g.x233e66); // [WF] MAIN 0x1D2349..0x1D2355 (JLE signed)
  if (ax > m.i16(m.g.x233e68)) ax = m.i16(m.g.x233e68); // [WF] MAIN 0x1D2357..0x1D2363
  if (bx < m.i16(m.g.x233e62)) bx = m.i16(m.g.x233e62); // [WF] MAIN 0x1D2365..0x1D2371
  if (ax < m.i16(m.g.x233e64)) ax = m.i16(m.g.x233e64); // [WF] MAIN 0x1D2373..0x1D237F
  m.setU16(m.g.x218030, bx & 0xfe); // [WF] MAIN 0x1D2381..0x1D238A (AND BL,0xFE; XOR BH,BH)
  m.setU16(m.g.x218032, ax & 0xfe); // [WF] MAIN 0x1D2384..0x1D2391
  for (let r = 0; r < 0x19; r++) // [WF] MAIN 0x1D23A0..0x1D23D0: 0x1FC872 row strips (heap tile buffer only, see scroll.js)
    ctx.screen?.rowStrip?.(s16(m.u16(m.g.x218030) + r), s16(m.u16(m.g.x218032) + r), 0x10, u32(m, m.g.x214ae8), r);
  for (let c = 0; c < 0x10; c++) for (let r = 0; r < 0x19; r++) m.setU8(m.g.x211b5c + r * 16 + c, 1); // [WF] MAIN 0x1D23D2 0x1D11B0
  m.setU8(m.g.x214b7f, 1); // [WF] MAIN 0x1D11EF
}
// 0x1E24D0(list): button animation (same rules as src/engine/sim/panel.js animateButtons).
function buttons1E24D0(m, ctx, list) {
  for (let r = list; m.i16(r) !== -0x63; r += 0x12) { // [WF] MAIN 0x1E24D6 / 0x1E2560
    if (!m.u8(r + 0xa)) continue; // [WF] MAIN 0x1E24E1
    m.setU8(r + 0xa, (m.u8(r + 0xa) - 1) & 0xff); // [WF] MAIN 0x1E24EB
    const state = m.u16(r);
    let add = 0;
    if (state <= 4) { // [WF] MAIN 0x1E24F3
      const t = jumpTarget(ctx, 0x1e24b0, state);
      add = { 0x1e2519: 0, 0x1e2506: 1, 0x1e250d: 2, 0x1e2514: 3 }[t];
      if (add === undefined) throw new Unported(0x1e24fe, `jump target 0x${t.toString(16)}`);
    }
    const id = (0xd4 + m.u16(r + 0x10) + add) & 0xffff; // [WF] MAIN 0x1E2519..0x1E2526
    if (id !== m.u16(r + 0xe)) { m.setU16(r + 0xc, ctx.anim.start(id)); m.setU16(r + 0xe, id); } // [WF] MAIN 0x1E2528..0x1E2540
    const frame = m.u16(r + 0xc);
    if (frame * 8 + 8 > ctx.fra.length) throw new Unported(0x1d20a2, `FRA[${frame}]`);
    const snd = ctx.fra[frame * 8 + 4];
    if (snd) { // [WF] MAIN 0x1D20A2..0x1D20B0 -> 0x1EC810(id, 0x7F)
      if (snd * 32 + 0x1f > ctx.sounds.length) throw new Unported(0x1ec826, `sound ${snd}`);
      if (ctx.sounds[snd * 32 + 0x1e]) {
        const a = m.g.x215c1c + snd * 2;
        if (!(m.u8(a) && !(0x7f > m.u8(a + 1)))) { m.setU8(a + 1, 0x7f); m.setU8(a, 1); }
      }
    }
  }
}
// 0x1E0670: panel/button reset and initial view on the first live agent.
export function run1E0670(m, ctx) {
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E0679
  memset203A81(m, m.g.x211f78, 0, 0x38); // [WF] MAIN 0x1E0673..0x1E068E
  for (const [src0, dst0] of [[m.g.x2090a0, m.g.x2090c4], [m.g.x2090e8, m.g.x209142], [m.g.x20919c, m.g.x2091c0]]) {
    // [WF] MAIN 0x1E0693..0x1E06BA / 0x1E06C1..0x1E06EA / 0x1E06F1..0x1E071A: copy 0x12-byte
    // records from the template while the destination record's first word is >= 0.
    let src = src0, dst = dst0;
    while (m.i16(dst) >= 0) { memcpy203AC3(m, src, dst, 0x12); dst += 0x12; src += 0x12; }
  }
  // 0x1E2D50: panel button records 0x209286 + 18c from 0x2091E4, flags 0x211FA6 + c.
  for (let c = 0; c < 8; c++) { // [WF] MAIN 0x1E2D53..0x1E2DBC
    const o = 18 * c;
    m.setU16(m.g.x209286 + o, m.u16(m.g.x2091e4 + o));
    m.setU8(m.g.x209290 + o, m.u8(m.g.x2091ee + o));
    m.setU16(m.g.x209292 + o, m.u16(m.g.x2091f0 + o));
    m.setU16(m.g.x209294 + o, m.u16(m.g.x2091f2 + o));
    m.setU16(m.g.x209296 + o, m.u16(m.g.x2091f4 + o));
    m.setU8(m.g.x211fa6 + c, 0);
  }
  m.setU16(m.g.x21214c, 0); // [WF] MAIN 0x1E2DC0
  const first = m.u8(playerRec(m, m.i16(m.g.x214b46)) + 0xb5); // [WF] MAIN 0x1E0721..0x1E074C
  m.setU16(m.g.x21214c, 0); // [WF] MAIN 0x1E075B
  m.setU16(m.g.x212150, 1); // [WF] MAIN 0x1E0762
  m.setU16(m.g.x212154, 1); // [WF] MAIN 0x1E0769
  for (let ped = m.g.x220140 + PED_SIZE * first; ped < m.g.x220140 + PED_SIZE * (m.u8(playerRec(m, m.i16(m.g.x214b46)) + 0xb5) + 4); ped += PED_SIZE) { // [WF] MAIN 0x1E07D1..0x1E0809
    if (m.u8(ped + 0x1d) & 4) { // [WF] MAIN 0x1E0779
      const z = m.i16(ped + 8);
      const y = s16((m.i16(ped + 6) - 0x200 - z) >> 7); // [WF] MAIN 0x1E077F..0x1E0792
      const x = s16((m.i16(ped + 4) - 0xa00 - z) >> 7); // [WF] MAIN 0x1E0796..0x1E07A5
      view1D2330(m, ctx, x, y); // [WF] MAIN 0x1E07AE
      m.setU16(m.g.x212142, 1); // [WF] MAIN 0x1E07B6
      break;
    }
    m.setU16(m.g.x212154, (m.u16(m.g.x212154) + 1) & 0xffff); // [WF] MAIN 0x1E07BF..0x1E07CA
  }
  buttons1E24D0(m, ctx, m.g.x2090c4); // [WF] MAIN 0x1E080F..0x1E0814
  setU32(m, m.g.x2093b0, 0); setU32(m, m.g.x2093b4, 0); setU32(m, m.g.x2093b8, 0x280); setU32(m, m.g.x2093bc, 0x190); // [WF] MAIN 0x1E081C..0x1E082A 0x1CF3A0 clip
  // 0x1F679B(0, 0x110, 0x80, 0x80, 8): blit to the heap screen, no region bytes.
  for (let i = 0; i < 400; i++) m.setU8(m.g.x211fb0 + i, 1); // [WF] MAIN 0x1E084D..0x1E08A4
}

// ------------------------------------------------------------ pass head tail
// 0x1DBDE0: click latches 2 -> 0, 1 -> 2.
function run1DBDE0(m) {
  for (const a of [m.g.x214b6f, m.g.x214b6e]) { // [WF] MAIN 0x1DBDE0..0x1DBE2E
    if (m.u8(a) > 1) m.setU8(a, 0);
    if (m.u8(a) === 1) m.setU8(a, 2);
  }
}
// 0x1EF8D0(song): music selection.
function music1EF8D0(m, ctx, song) {
  const cur = m.u8(m.g.x20fc1c);
  if (m.u8(m.g.x214b79) && m.u8(m.g.x214b7d)) { // [WF] MAIN 0x1EF8D4..0x1EF8E4
    if (cur === (song & 0xff)) return; // [WF] MAIN 0x1EF8EA..0x1EF8F1
    if (s8(cur) >= 0) ctx.ail?.stopSequence?.(s8(cur)); // [WF] MAIN 0x1EF8F3..0x1EF909 (AIL 0x1F04AB)
    m.setU8(m.g.x20fc1c, song & 0xff); // [WF] MAIN 0x1EF915
    ctx.ail?.startSequence?.(s8(song)); // [WF] MAIN 0x1EF92C (AIL 0x1F04A1)
    return;
  }
  if (s8(cur) < 0) return; // [WF] MAIN 0x1EF939..0x1EF941
  ctx.ail?.stopSequence?.(s8(cur)); // [WF] MAIN 0x1EF955
  m.setU8(m.g.x20fc1c, 0xff); // [WF] MAIN 0x1EF95F
}
// 0x1EFA40: 1 when the current song [0x20FC1C] is playing (AIL sequence status == 1, read at 0x1EFA5C).
// The status is real-time driver state: ctx.ail.sequenceStatus() (recorded per pass in traces).
function seq1EFA40(m, ctx, at) {
  const f = ctx.ail?.sequenceStatus;
  if (!f) throw new Unported(0x1efa5c, `music sequence status not supplied (ctx.ail.sequenceStatus, from 0x${at.toString(16).toUpperCase()})`);
  const v = f(s8(m.u8(m.g.x20fc1c)));
  if (v >>> 0 > 0xffff) throw new Unported(0x1efa62, "sequence status >= 0x10000 leaves EAX's upper half set"); // SETZ AL; XOR AH,AH keeps EAX[31:16]
  return v === 1 ? 1 : 0; // [WF] MAIN 0x1EFA5F..0x1EFA65
}
// 0x1C4040: mission music (combat when an enemy agent is within 0x1000).
export function run1C4040(m, ctx) {
  const flags = m.u8(m.g.x214b2c);
  // drafts/ai2: mission-end songs 3 (lost, [0x214B2C] & 4) / 4 (won, & 2) while [0x210384] == 1;
  // [0x210384] = 0 once 0x1EFA40 reports the song no longer playing.
  for (const [bit, song, at] of [[4, 3, 0x1c4059], [2, 4, 0x1c408c]]) {
    if (!(flags & bit) || u32(m, m.g.x210384) !== 1) continue; // [WF] MAIN 0x1C4047..0x1C4057 / 0x1C407A..0x1C408A
    music1EF8D0(m, ctx, song); // [WF] MAIN 0x1C4059..0x1C405B / 0x1C408C..0x1C408E
    if (!seq1EFA40(m, ctx, at)) setU32(m, m.g.x210384, 0); // [WF] MAIN 0x1C4063..0x1C4070 / 0x1C4096..0x1C40A3 (EAX = 0)
    return; // [WF] MAIN 0x1C4075 / 0x1C40A8
  }
  let combat = 0; // [WF] MAIN 0x1C40B0..0x1C40B2
  const me = m.i16(m.g.x214b46);
  const pr = playerRec(m, me);
  const esi = m.g.x220140 + PED_SIZE * ((s8(m.u8(pr + 0xb6)) + m.u8(pr + 0xb5)) | 0); // [WF] MAIN 0x1C40B5..0x1C40F1
  if (m.u8(esi + 0x1d) & 4 && !(m.u8(esi + 0xb) & 1)) { // [WF] MAIN 0x1C40F3..0x1C4101
    for (let p = 0; p < 8; p++) { // [WF] MAIN 0x1C4107..0x1C41DD
      if (p === me) continue; // [WF] MAIN 0x1C411A
      const base = m.u8(playerRec(m, p) + 0xb5);
      for (let e = m.g.x220140 + PED_SIZE * base; e < m.g.x220140 + PED_SIZE * (m.u8(playerRec(m, p) + 0xb5) + 8); e += PED_SIZE) { // [WF] MAIN 0x1C419C..0x1C41D2
        if (!(m.u8(e + 0x1d) & 4) || m.u8(e + 0xb) & 1 || m.u16(e + 0x20) !== 0) continue; // [WF] MAIN 0x1C414E..0x1C415F
        const dy = s16(m.u16(esi + 6) - m.u16(e + 6)); // [WF] MAIN 0x1C4161..0x1C4169
        const dx = s16(m.u16(esi + 4) - m.u16(e + 4)); // [WF] MAIN 0x1C416F..0x1C4175
        if ((dist1CB540(ctx.exe, dx, dy) & 0xffff) < 0x1000) { // [WF] MAIN 0x1C4177..0x1C4183 (JNC)
          music1EF8D0(m, ctx, 1); // [WF] MAIN 0x1C4185..0x1C4187
          combat = 1; // [WF] MAIN 0x1C4194
          break; // [WF] MAIN 0x1C4197 -> next player
        }
      }
    }
  }
  if (!combat) music1EF8D0(m, ctx, 0); // [WF] MAIN 0x1C41E3..0x1C41EC
}

// ------------------------------------------------------------ entry
// inputs: ctx.missionStart (no default: these are per-run environment values;
// check.mjs attaches START1_INPUTS for game/traces/start1).
// DD network game, pass-0 head after the exchange (0x1DBA00 -> 0x1DBD50 for slots 0..7), from the
// local player's slot `me` on: order code 1 with the network flag ([STATIC] DD 0x1DBDC2..0x1DBEBE):
// the mission load 0x1DB620 ran (startload.js run1D92EB, mission word from record 0 +0xB7), then for
// every k < 8: k < n players ([0x20C8C2], 0x1E11C0) rebuild team k (0x1DADC0(k, 2)) and record k +0xF
// := k; other k set +0xA bit 0 on the 8 peds of team k. Then 0x1E34D0, code := 0, the slots after me
// (0x1DBD50), and the rest of the DD network head (no 0x1C9B40; world update while [0x214B2C] & 1).
export function missionStartNet(machine, ctx, me) {
  const m = machine;
  const inputs = ctx.missionStart;
  if (!inputs) throw new Unported(0x1d9362, "mission-start inputs not supplied (ctx.missionStart)");
  const st = { inputs, alloc: 0, dos: 0, lastBuf: null };
  const code = m.g.x214604 + m.build.order.stride * me + m.build.order.code;
  if (m.u8(code) !== 1) throw new Unported(0x1dbd97, `slot ${me} order code ${m.u8(code)}, expected 1`);
  for (const e of inputs.mouse ?? []) mouseEvent(m, { mask: e.mask, x: e.x ?? m.u16(m.g.x2093c0), y: e.y ?? m.u16(m.g.x2093c2) });
  run1D92E0Tail(m, ctx, st);
  if (st.alloc > 0) {
    if (!inputs.heapGlobals) throw new Unported(0x1f136c, "nmalloc state not supplied (inputs.heapGlobals)");
    for (const [a, v] of Object.entries(inputs.heapGlobals)) setU32(m, Number(a), v);
  }
  const n = m.i16(m.dg.d20c8c2); // [STATIC] DD 0x1DBDC2 0x1E11C0, CWDE
  for (let k = 0; k < 8; k++) { // [STATIC] DD 0x1DBDF3..0x1DBE76 (word k, unsigned bound 8)
    if (k < n) {
      run1D8CB0(m, ctx, k, 2); // [STATIC] DD 0x1DBE02..0x1DBE0B (0x1DADC0)
      m.setU8(m.g.x2124cc + m.build.player.stride * k + 0xf, k); // [STATIC] DD 0x1DBE13..0x1DBE17 [0x21B4DB + 0x42D k]
    } else for (let p = m.g.x220140 + PED_SIZE * 8 * k; p < m.g.x220140 + PED_SIZE * (8 * k + 8); p += PED_SIZE) m.setU8(p + 0xa, m.u8(p + 0xa) | 1); // [STATIC] DD 0x1DBE1F..0x1DBE65
  }
  run1E0670(m, ctx); // [STATIC] DD 0x1DBEA3..0x1DBEB9 (slot == me)
  m.setU8(code, 0); // [STATIC] DD 0x1DBEBE
  for (let p = me + 1; p < 8; p++) { // [STATIC] DD 0x1DBA6D..0x1DBA82 remaining slots
    const c = m.g.x214604 + m.build.order.stride * p + m.build.order.code;
    if (m.u8(c) === 1) m.setU8(c, 0); // code 1 on another player's slot only clears it (DD 0x1DBDBA -> 0x1DBEA3 -> 0x1DD6CC)
    else order1D9A40(m, ctx, p);
  }
  if (m.u8(m.g.x214b2c) & 1) worldUpdate(m, ctx, { loop: 0 }); // [WF] DD 0x1C5AC4..0x1C5ACD
  run1DBDE0(m); // 0x1C4279
  run1C4040(m, ctx); // 0x1C4288 (EBX = 0)
}
export function missionStart(machine, ctx) {
  const m = machine;
  const inputs = ctx.missionStart;
  if (!inputs) throw new Unported(0x1d9362, "mission-start inputs not supplied (ctx.missionStart)");
  const st = { inputs, alloc: 0, dos: 0, lastBuf: null };
  const slot = 0; // order slot executing code 1 (0x217DAC on the stack in dump 1)
  const dd = m.build.id === "dd";
  const order = m.g.x214604 + m.build.order.stride * slot; // [WF] DD 0x1DBD5E..0x1DBD7B (25-byte records at 0x21DA64)
  const code = order + m.build.order.code; // [WF] MAIN 0x1D9A82 (+0xD); DD 0x1DBD88 (+8)
  if (m.u8(code) !== 1) throw new Unported(dd ? 0x1dbd97 : 0x1d9a97, `slot ${slot} order code ${m.u8(code)}, expected 1`);
  // Base tests the player count [0x214B3C] > 1; DD tests the network flag ([WF] DD 0x1DBD9F..0x1DBDA6 -> 0x1DBE7B).
  if (dd ? m.u8(m.g.x214b75) !== 0 : m.i16(m.g.x214b3c) > 1) throw new Unported(dd ? 0x1dbdac : 0x1d9aad, "multi-player mission start");
  // Mouse driver events that arrived while the mission loaded (asynchronous callback).
  for (const e of inputs.mouse ?? []) mouseEvent(m, { mask: e.mask, x: e.x ?? m.u16(m.g.x2093c0), y: e.y ?? m.u16(m.g.x2093c2) });
  run1D92E0Tail(m, ctx, st); // returns to 0x1D9B3D
  // Watcom nmalloc bookkeeping after the last allocation (input, see header).
  if (st.alloc > 0) {
    if (!inputs.heapGlobals) throw new Unported(0x1f136c, "nmalloc state not supplied (inputs.heapGlobals)");
    for (const [a, v] of Object.entries(inputs.heapGlobals)) setU32(m, Number(a), v);
  }
  run1D8CB0(m, ctx, slot, 2); // [WF] MAIN 0x1D9B40..0x1D9B48; DD 0x1DBE91..0x1DBE9B (0x1DADC0)
  if (slot === m.i16(m.g.x214b46)) run1E0670(m, ctx); // [WF] MAIN 0x1D9B50..0x1D9B64; DD 0x1DBEA3..0x1DBEB9 (0x1E34D0: base modulo stride)
  m.setU8(code, 0); // [WF] MAIN 0x1D9B69; DD 0x1DBEBE
  run1D9590(m, ctx); // remaining slots of 0x1D9590 (slot 0 is now code 0, a plain clear)
  run1C9B40(m, ctx); // 0x1C426F
  worldUpdate(m, ctx, { loop: 0 }); // 0x1C4274 (EBX = 0, see 0x1C4288 below)
  run1DBDE0(m); // 0x1C4279
  run1C4040(m, ctx); // 0x1C4288 (EBX = 0: 0x1EC920 skipped)
}
