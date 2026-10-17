// [WF] DRAFT: MAIN's data region at 0x1DB9CD (main 0x1DB4D0 about to call the
// game 0x1C4210), built from MAIN.EXE's initial image. Subagent draft, not
// integrated; rules cite the disassembly (ndisasm over game/flat/MAIN.canon.bin).
//
// bootState(exeImage, ctx, inputs) -> Machine
//   exeImage  MAIN.EXE file bytes (flattened here at the [PROVEN] canonical
//             bases), or a flatten() result { low, memory }.
//   ctx       ctx.files: Map("data/hpal01.dat" -> raw file bytes), as in
//             tools/replay-start.js. Nothing else is read.
//   inputs    environment values (see DEFAULT_INPUTS and NOTES.md):
//     args          argv[1..] strings (canonical: /c0 /iirq7 /idma1 /iio220)
//     env           [{ at, bytes, why }] raw ranges main does not compute:
//                   Watcom startup (argv buffer, stack bounds, file table),
//                   AIL driver/timer state, Watcom heap, dead stack, the
//                   object-2 page gap. Applied FIRST, so every ported write
//                   below overrides it and is still tested.
//     int10Regs     28 bytes: int386 output REGS of INT 10h AH=0Fh (main's
//                   stack, [esp+0x64]); byte 0 = current video mode (AL).
//     alloc         malloc results for the 0x208DCC list, in record order
//                   (*, hpal01, hpointer.tab, hpointer.dat, hreq).
//     rncTail       4 heap bytes after the last unpacked stream (hreq.dat),
//                   prefetched by the unpacker (see missionstart.js).
//     int9Vector    { offset, selector } returned by getvect(9) (0x1F1B21).
//     mouse         false if INT 33h reset reports no driver; else
//                   { cursorAlloc } = malloc(0x14B0) result.
//     drivers       { sound, music }: return bytes of 0x1EC5F0 / 0x1EF5E0.
//     timerSlot     0x1EFF0D result (AIL path) or { int8: { offset, selector } }.
//     keys          optional: keyboard ISR stores (AL at 0x1DBCF9) that arrived after
//                   the ISR install and before the boot stop (a key held over from the intro).
//     esp           ESP in main after its prologue (0x217DC4 on the canonical boot).
import { gate } from "./verdicts.js";
import { flatten } from "../../decoders/le.js";
import { MAIN_BASES } from "../exe.js";
import { Machine, DATA_ADDRESS, DATA_END } from "../sim/machine.js";
import { unpack1F0AD4 } from "../sim/rncstate.js";
import { Unported } from "./brackets.js";

import { base, buildOf } from "../builds.js";
export const BOOT_ESP = base.g.x217dc4; // main's ESP at 0x1DB9CD on the canonical boot (live regs.json 1db9cd)
export const CANONICAL_ARGS = ["/c0", "/iirq7", "/idma1", "/iio220"];
// Main's live frame at 0x1DB9CD: what each byte is (for exclusions / checks).
export const MAIN_FRAME = [
  { from: 0x00, to: 0x64, what: "intro command buffer (string ported; bytes after its NUL are older stack)" },
  { from: 0x64, to: 0x80, what: "int386 REGS of INT 10h AH=0Fh (input int10Regs)" },
  { from: 0x80, to: 0x84, what: "argument counter dword (= argc after the loop)" },
  { from: 0x84, to: 0x85, what: "saved video mode byte (bytes +0x85..+0x87 older stack)" },
  { from: 0x88, to: 0x94, what: "saved EDI/ESI/EBX of __CMain (env)" },
  { from: 0x94, to: 0xa0, what: "return 0x1F3914, argc, argv (env, Watcom startup)" },
];

const u32 = (m, a) => (m.u16(a) | (m.u16(a + 2) << 16)) >>> 0;
const setU32 = (m, a, v) => { m.setU16(a, v & 0xffff); m.setU16(a + 2, (v >>> 16) & 0xffff); };
const cstring = (m, a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; };

// ---------------------------------------------------------------- loader
const isRnc = (b) => b[0] === 0x52 && b[1] === 0x4e && b[2] === 0x43 && b[3] === 1; // [WF] MAIN 0x1CF24B..0x1CF2A9
const size1CF240 = (b) => (isRnc(b) ? ((b[4] << 24) | (b[5] << 16) | (b[6] << 8) | b[7]) >>> 0 : b.length); // [WF] MAIN 0x1CF2AB..0x1CF2D8
function bus(m, heap) {
  const at = (a) => (a >= heap.base && a < heap.base + heap.bytes.length ? a - heap.base : -1);
  const mem = {
    g: m.g, // global address table (src/engine/builds.js)
    u8: (a) => { const p = at(a); return p >= 0 ? heap.bytes[p] : m.u8(a); },
    setU8: (a, v) => { const p = at(a); if (p >= 0) heap.bytes[p] = v & 0xff; else m.setU8(a, v & 0xff); },
    u16: (a) => mem.u8(a) | (mem.u8(a + 1) << 8),
    setU16: (a, v) => { mem.setU8(a, v); mem.setU8(a + 1, v >>> 8); },
  };
  return mem;
}
const outside = (m, ptr, n) => ptr >= m.build.data[1] || ptr + n <= m.build.data[0];
// 0x1CED40(size): [0x207F20] += size; malloc(size + 0x100) (Watcom 0x1F135C, result = input).
function malloc1CED40(m, st, size, name) {
  setU32(m, m.g.x207f20, (u32(m, m.g.x207f20) + size) >>> 0); // [WF] MAIN 0x1CED44..0x1CED52
  const ptr = st.inputs.alloc?.[st.alloc++]; // [WF] MAIN 0x1CED58
  if (ptr === undefined) throw new Unported(0x1ced58, `malloc result for ${name} not supplied (inputs.alloc)`);
  if (ptr === 0) throw new Unported(0x1cee24, "malloc failure path");
  if (!outside(m, ptr, size + 0x100)) throw new Unported(0x1ced58, "heap block overlaps the data region");
  return ptr;
}
// 0x1CEDA0(record) for the boot list: '*' records and plain heap files only.
function load1CEDA0(m, ctx, st, rec, last) {
  const name = cstring(m, rec);
  const slot = u32(m, rec + 0x1c), end = u32(m, rec + 0x20);
  if (m.u8(rec + 0x28) & 1) throw new Unported(name[0] === "*" ? 0x1cedbe : 0x1cef1d, "DOS-memory (flag 1) record at boot");
  if (u32(m, slot) !== 0) throw new Unported(name[0] === "*" ? 0x1cee9c : 0x1cf00d, "free of an already loaded record");
  if (name[0] === "*") { // [WF] MAIN 0x1CEDAB / 0x1CEE93..0x1CEEED
    const size = u32(m, rec + 0x24); // preset size
    const ptr = malloc1CED40(m, st, size, name); // [WF] MAIN 0x1CEEB2..0x1CEEC2
    setU32(m, slot, ptr); // [WF] MAIN 0x1CEEC8..0x1CEECB
    if (end) setU32(m, end, (ptr + size) >>> 0); // [WF] MAIN 0x1CEECD..0x1CEED9
    // [WF] MAIN 0x1CEEE0..0x1CEEEB zero fill of the heap block (outside the region)
    return;
  }
  const raw = ctx.files?.get(name.toLowerCase()); // [WF] MAIN 0x1CEEFA..0x1CEF0D open (0x1CF110)
  if (!raw) throw new Unported(0x1cf0b9, `file ${name} not supplied in ctx.files`);
  const size = size1CF240(raw); // [WF] MAIN 0x1CF023..0x1CF024
  setU32(m, rec + 0x24, size); // [WF] MAIN 0x1CF02D
  const ptr = malloc1CED40(m, st, size, name); // [WF] MAIN 0x1CF030
  setU32(m, slot, ptr); // [WF] MAIN 0x1CF03E..0x1CF041
  if (end) setU32(m, end, (ptr + size) >>> 0); // [WF] MAIN 0x1CF043..0x1CF04F
  // [WF] MAIN 0x1CF069..0x1CF08E: read(size) into the heap buffer; a short read (packed file) -> unpack in place.
  const heap = { base: ptr, bytes: new Uint8Array(Math.max(size, raw.length) + 0x200) };
  heap.bytes.set(raw.subarray(0, Math.min(raw.length, size)), 0);
  if (Math.min(raw.length, size) === size) return; // [WF] MAIN 0x1CF07A JZ
  if (last && st.inputs.rncTail && isRnc(raw)) heap.bytes.set(st.inputs.rncTail, size + raw[0x10]);
  unpack1F0AD4(bus(m, heap), ptr, ptr); // [WF] MAIN 0x1CF08E CALL 0x1F0AD4
}
function load1CEC20(m, ctx, st, table) {
  const recs = [];
  for (let rec = table; u32(m, rec + 0x1c) !== 0; rec += 0x2c) recs.push(rec); // [WF] MAIN 0x1CEC27..0x1CECA0
  recs.forEach((rec, i) => load1CEDA0(m, ctx, st, rec, i === recs.length - 1));
}

// ---------------------------------------------------------------- argv helpers
// 0x1F0E0E Watcom atoi: skip ctype&2 (space), optional sign, digits (ctype&0x20).
function atoi1F0E0E(m, s) {
  const ctype = (c) => m.u8(m.g.x207de0 + ((c + 1) & 0xff)); // [WF] MAIN 0x1F0E15..0x1F0E1C
  let i = 0;
  const ch = (k) => (k < s.length ? s.charCodeAt(k) & 0xff : 0);
  while (ctype(ch(i)) & 2) i++; // [WF] MAIN 0x1F0E23..0x1F0E26
  const sign = ch(i);
  if (sign === 0x2b || sign === 0x2d) i++; // [WF] MAIN 0x1F0E28..0x1F0E34
  let v = 0;
  while (ctype(ch(i)) & 0x20) { v = (Math.imul(v, 10) + ch(i) - 0x30) | 0; i++; } // [WF] MAIN 0x1F0E37..0x1F0E53
  return sign === 0x2d ? -v | 0 : v; // [WF] MAIN 0x1F0E55..0x1F0E5A
}
// 0x1DB3F0: hex digits 0-9 / A-F (upper case only) from the right; other
// characters still advance the shift.
function hex1DB3F0(s) {
  if ((s.length & 0xffff) === 0) return 0; // [WF] MAIN 0x1DB3F8..0x1DB409
  let eax = 0, sh = 0;
  for (let bx = s.length - 1; bx >= 0; bx--, sh += 4) { // [WF] MAIN 0x1DB410..0x1DB4C2
    const c = (s.charCodeAt(bx) - 0x30) & 0xff; // [WF] MAIN 0x1DB423..0x1DB426
    if (c > 0x16) continue; // [WF] MAIN 0x1DB429..0x1DB42C JA 0x1DB4BB
    const v = c <= 9 ? c : c >= 0x11 ? c - 7 : -1; // jump table 0x1DB390
    if (v < 0) continue;
    eax = (eax | (v << (sh & 31))) >>> 0; // [WF] MAIN 0x1DB4B4..0x1DB4B9
  }
  return eax;
}

// ---------------------------------------------------------------- main 0x1DB4D0
function stackString(m, at, s) { for (let i = 0; i < s.length; i++) m.setU8(at + i, s.charCodeAt(i) & 0xff); m.setU8(at + s.length, 0); }

// exeImage: MAIN.EXE bytes (build identified by SHA-256) or an image already
// flattened at the base build's bases.
export function bootState(exeImage, ctx, inputs) {
  const build = exeImage?.memory ? base : buildOf(exeImage);
  gate(build, 0x1db4d0); // [WF] build verdict (verdicts.js)
  const image = exeImage?.memory ? exeImage : flatten(exeImage, build.bases);
  const bytes = image.memory.slice(build.data[0] - image.low, build.data[1] - image.low);
  const m = new Machine(bytes, { build });
  for (const { at, bytes: b } of inputs.env ?? []) for (let i = 0; i < b.length; i++) m.setU8(at + i, b[i]);
  const args = inputs.args ?? CANONICAL_ARGS;
  const esp = inputs.esp ?? m.g.x217dc4;
  // [WF] DD main 0x1DDD60 (American Revolt): frame 0x84 bytes (DD 0x1DDD63 SUB ESP,0x84; base 0x88),
  // the saved video mode at [esp+0x80] (DD 0x1DDDA1; base +0x84), the option counter in SI (DD 0x1DDECB
  // MOV ESI,EDI .. 0x1DE014 INC ESI; base dword [esp+0x80]).
  const dd = build.id === "dd";
  const MODE = dd ? 0x80 : 0x84;

  // 0x1DB4E0..0x1DB518: INT 10h AH=0Fh via int386 (0x1F169A), REGS at [esp+0x64].
  m.setU8(esp + 0x65, 0x0f); // [WF] MAIN 0x1DB4E0
  if (!inputs.int10Regs) throw new Unported(0x1db4f6, "INT 10h output registers not supplied (inputs.int10Regs)");
  inputs.int10Regs.forEach((v, i) => m.setU8(esp + 0x64 + i, v)); // int386 stores the out REGS
  const mode = m.u8(esp + 0x64); // [WF] MAIN 0x1DB503
  // 0x1DB4ED..0x1DB510: MOVSD x3 copies the 12 bytes "intro >nul:\0" from 0x20758C to [esp].
  for (let i = 0; i < 12; i++) m.setU8(esp + i, m.u8(m.g.x20758c + i));
  m.setU8(esp + MODE, mode); // [WF] MAIN 0x1DB511, DD 0x1DDDA1
  m.setU8(m.g.x214b68, mode); // [WF] MAIN 0x1DB518
  // 0x1DB522..0x1DB586: strcat(buf, " "), strcat(buf, argv[i]) for i = 1..argc-1.
  let cmd = cstring(m, esp);
  for (const a of args) { cmd += cstring(m, m.g.x207598) + a; stackString(m, esp, cmd); }
  if (cmd.length + 1 > 0x64) throw new Unported(0x1db55d, "intro command line overruns the 0x64-byte stack buffer");
  // 0x1DB590 system(cmd): INTRO.EXE runs; its effect on the region is not modelled (env).
  m.setU16(m.g.x214b5e, 1); // [WF] MAIN 0x1DB59C
  m.setU16(m.g.x233e60, 1); // [WF] MAIN 0x1DB5A3
  m.setU8(m.g.x218135, 2); // [WF] MAIN 0x1DB5AE
  for (const a of [m.g.x214b75, m.g.x214b72, m.g.x214b74, m.g.x214b6b]) m.setU8(a, 0); // [WF] MAIN 0x1DB5B4..0x1DB5C6
  m.setU8(m.g.x214b6a, 1); // [WF] MAIN 0x1DB5CC
  m.setU8(m.g.x214b7c, 0); // [WF] MAIN 0x1DB5D2
  m.setU8(m.g.x214b77, 1); // [WF] MAIN 0x1DB5D8
  m.setU8(m.g.x214b73, 0); // [WF] MAIN 0x1DB5DE
  m.setU8(m.g.x214b7a, 1); // [WF] MAIN 0x1DB5E4
  m.setU8(m.g.x214b79, 1); // [WF] MAIN 0x1DB5EA
  m.setU8(m.g.x2093ca, 0); // [WF] MAIN 0x1DB5F0
  setU32(m, m.g.x214b08, 0); // [WF] MAIN 0x1DB5F8 (later advanced by the timer ISR: excluded)
  for (const a of [m.g.x214b81, m.g.x20e53d, m.g.x214b83, m.g.x214b82, m.g.x214b78]) m.setU8(a, 0); // [WF] MAIN 0x1DB5FE..0x1DB616 (DD 0x1DDE98..0x1DDEB6)
  if (dd) net1E11D0(m, m.g.x218138, m.g.x234662 - m.g.x218138, inputs); // [WF] DD 0x1DDE8E..0x1DDEBC (no base counterpart)
  // Option loop 0x1DB633..0x1DB797, counter dword [esp+0x80] (DD: register SI, no stack write).
  if (!dd) setU32(m, esp + 0x80, 1); // [WF] MAIN 0x1DB623
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const c0 = a.charCodeAt(0);
    if (c0 === 0x2f || c0 === 0x2d) { // [WF] MAIN 0x1DB640..0x1DB648
      const c = a.charCodeAt(1) & 0xff; // [WF] MAIN 0x1DB659
      const tail = (k) => a.slice(k);
      switch (c) { // compare tree 0x1DB65C..0x1DB711
        case 0x43: case 0x63: { // c: language [WF] MAIN 0x1DB716..0x1DB742
          let v = atoi1F0E0E(m, tail(2)) & 0xff;
          m.setU8(m.g.x20e53d, v);
          if (v >= 3) m.setU8(m.g.x20e53d, 0);
          break;
        }
        case 0x44: case 0x64: m.setU8(m.g.x214b7c, 1); break; // [WF] MAIN 0x1DB747
        case 0x50: case 0x70: { // [WF] MAIN 0x1DB753..0x1DB777
          const v = atoi1F0E0E(m, tail(2)) & 0xff;
          m.setU8(m.g.x214b83, v > 0x10 ? 0x10 : v);
          break;
        }
        case 0x48: case 0x68: m.setU8(m.g.x218135, 2); break; // [WF] MAIN 0x1DB7B6
        case 0x4c: case 0x6c: m.setU8(m.g.x218135, 4); break; // [WF] MAIN 0x1DB853
        case 0x53: case 0x73: m.setU8(m.g.x214b7a, 0); m.setU8(m.g.x214b79, 0); break; // [WF] MAIN 0x1DB85F..0x1DB867
        case 0x49: case 0x69: { // [WF] MAIN 0x1DB7BF..0x1DB84E (case-sensitive sub-keys)
          if (tail(2).startsWith("irq")) m.setU16(m.g.x208dc4, atoi1F0E0E(m, tail(5)) & 0xffff);
          if (tail(2).startsWith("dma")) m.setU16(m.g.x208dc6, atoi1F0E0E(m, tail(5)) & 0xffff);
          if (tail(2).startsWith("io")) m.setU16(m.g.x208dc8, hex1DB3F0(tail(4)) & 0xffff);
          break;
        }
        case 0x4e: case 0x6e: stackString(m, m.g.x209074, tail(2)); break; // [WF] MAIN 0x1DB89C..0x1DB8CC strcpy
        case 0x3f: throw new Unported(0x1db872, "/? help + exit(1)");
        default: throw new Unported(0x1db8d2, `invalid option ${a}: printf + exit(1)`);
      }
    }
    if (!dd) setU32(m, esp + 0x80, (u32(m, esp + 0x80) + 1) >>> 0); // [WF] MAIN 0x1DB77E..0x1DB78D (DD 0x1DE014 INC ESI)
  }
  // Asset list 0x1DB79D..0x1DB90A.
  const st = { inputs, alloc: 0 };
  const res = m.u8(m.g.x218135);
  if (res & 2) load1CEC20(m, ctx, st, m.g.x208dcc); // [WF] MAIN 0x1DB7A3..0x1DB7AC / 0x1DB905
  else if (res & 4) { m.setU8(m.g.x214b72, 0); load1CEC20(m, ctx, st, m.g.x208ed4); } // [WF] MAIN 0x1DB8F3..0x1DB905
  // 0x1DBC90([0x209338], [0x20933C], [0x209340]): relocates HPOINTER.TAB in the heap only. [WF] MAIN 0x1DB90D..0x1DB922
  setU32(m, m.g.x209354, (u32(m, m.g.x209338) + 6) >>> 0); // [WF] MAIN 0x1DB927..0x1DB92F
  m.setU16(m.g.x20909c, 1); // [WF] MAIN 0x1DB934..0x1DB93C
  // 0x1DBC20 -> 0x1DBD90 keyboard install.
  for (let i = 0; i < 0x80; i++) m.setU8(m.g.x2122b4 + i, 0); // [WF] MAIN 0x1DBDA0..0x1DBDB0
  if (!inputs.int9Vector) throw new Unported(0x1dbdb4, "old INT 9 vector not supplied (inputs.int9Vector)");
  setU32(m, m.g.x211f3e, inputs.int9Vector.offset); // [WF] MAIN 0x1DBDCB
  m.setU16(m.g.x211f42, inputs.int9Vector.selector); // [WF] MAIN 0x1DBDC4
  // 0x1DBC25 -> 0x1DF470 mouse install (INT 33h; callback 0x1DF2C0).
  if (inputs.mouse !== false) { // [WF] MAIN 0x1DF4C1..0x1DF4C6 (reset returned AX = -1)
    const want = res < 1 ? 0x1090 : res === 1 ? 0x1100 : res === 2 ? 0x14b0 : 0x1090; // [WF] MAIN 0x1DF538..0x1DF55A
    const p = inputs.mouse?.cursorAlloc;
    if (p === undefined) throw new Unported(0x1df55f, `cursor backup malloc(0x${want.toString(16)}) result not supplied (inputs.mouse.cursorAlloc)`);
    setU32(m, m.g.x211f6c, p); // [WF] MAIN 0x1DF567
    if (p === 0) throw new Unported(0x1df598, "cursor malloc failure path");
  }
  // 0x1EB510: RET. Drivers (AIL; their state is env):
  if (m.u8(m.g.x214b7a)) { if (inputs.drivers?.sound === undefined) throw new Unported(0x1db970, "sound driver result not supplied (inputs.drivers.sound)"); m.setU8(m.g.x214b7a, inputs.drivers.sound); } // [WF] MAIN 0x1DB94C..0x1DB978
  if (m.u8(m.g.x214b79)) { if (inputs.drivers?.music === undefined) throw new Unported(0x1db9ab, "music driver result not supplied (inputs.drivers.music)"); m.setU8(m.g.x214b79, inputs.drivers.music); } // [WF] MAIN 0x1DB97D..0x1DB9B3
  if (m.u8(m.g.x214b72)) throw new Unported(0x1db9c1, "0x214B72 path (0x1D2A50)");
  // 0x1DB9C8 CALL 0x1DBB20 timer install.
  if (m.u8(m.g.x214b7a) || m.u8(m.g.x214b79)) { // [WF] MAIN 0x1DBB21..0x1DBB31
    const slot = inputs.timerSlot;
    if (typeof slot !== "number") throw new Unported(0x1dbb38, "AIL timer slot not supplied (inputs.timerSlot)");
    setU32(m, m.g.x211f2c, slot); // [WF] MAIN 0x1DBB40
    // 0x1F012E(slot, 72) / 0x1F002F(slot): AIL timer tables 0x20FC20..0x20FD2A (env, ISR-owned)
  } else {
    const v = inputs.timerSlot?.int8;
    if (!v) throw new Unported(0x1dbb68, "old INT 8 vector not supplied (inputs.timerSlot.int8)");
    m.setU16(m.g.x211f3c, v.selector); // [WF] MAIN 0x1DBB74
    setU32(m, m.g.x211f38, v.offset); // [WF] MAIN 0x1DBB7B
  }
  // The CALL 0x1DBB20 at 0x1DB9C8 left its return address 0x1DB9CD just below ESP
  // (DD: CALL 0x1DE3C0 at 0x1DE212, return 0x1DE217).
  setU32(m, esp - 4, dd ? 0x1de217 : 0x1db9cd);
  for (const sc of inputs.keys ?? []) { // keyboard ISR 0x1DBCE0 (title.js keyEvent), environment timing
    m.setU8(m.g.x2093ae, sc); // [WF] MAIN 0x1DBCF9
    m.setU8(m.g.x2122b4 + (sc & 0x7f), sc > 0x7f ? 0 : 1); // [WF] MAIN 0x1DBD03..0x1DBD24
  }
  return m;
}

// [WF] DD 0x1E11D0(buf, size): network (IPX) buffer setup, called by DD main at
// 0x1DDEBC; base main has no counterpart. Stores the buffer and, when the word
// [0x20C8C0] is -1, clears the network flag and probes the driver (0x1E1250(0x800)).
// The probe's outcome is environment: inputs.net = { dosBlock: { offset, selector }
// (DPMI 0x100 result of 0x1E13C0, stored by 0x1E1250 at 0x1E126F/0x1E1276),
// result } (0x1E1250's AX: -1 = no network). Only the no-network outcome is ported.
function net1E11D0(m, buf, size, inputs) {
  setU32(m, m.dg.d20c8c4, buf); // [WF] DD 0x1E11D0..0x1E11D4
  setU32(m, m.dg.d20c8c8, size >>> 0); // [WF] DD 0x1E11D9..0x1E11DD
  if (m.u16(m.dg.d20c8c0) !== 0xffff) return; // [WF] DD 0x1E11E2..0x1E11EC (MOVSX, CMP -1)
  m.setU8(m.dg.d20c8be, 0); // [WF] DD 0x1E11EE..0x1E11F5
  // 0x1E1250(0x800): returns 0 at once when a DOS block is already held. [WF] DD 0x1E1252..0x1E1263
  if (u32(m, m.dg.d20c8a8) !== 0 || m.u16(m.dg.d20c8ac) !== 0) throw new Unported(0x1e1265, "network probe with a DOS block already held");
  const net = inputs.net;
  if (!net?.dosBlock || net.result === undefined) throw new Unported(0x1e126a, "network probe outcome not supplied (inputs.net)");
  m.setU16(m.dg.d20c8ac, net.dosBlock.selector); // [WF] DD 0x1E126F (DX of 0x1E13C0)
  setU32(m, m.dg.d20c8a8, net.dosBlock.offset); // [WF] DD 0x1E1276 (EAX of 0x1E13C0)
  // 0x1E1288 0x1E1470 IPX check (INT 21h/35h vector 0x5C, DOS-memory ECB, int386x): no data-region
  // writes besides the dead stack; a successful probe goes on to 0x1E1297 (socket opens, 0x21A7EC table).
  if ((net.result << 16 >> 16) === -1) return; // [WF] DD 0x1E1200..0x1E1207: AX = -1 -> 0x1E1211 (the PUSH of a message is dead: ADD ESP,4, RET)
  // Driver present ([PROVEN] dd-netboot1: Novell NetBIOS over IPX). [STATIC] DD 0x1E1297..0x1E130A:
  // two DOS buffers of `size` bytes through 0x1E1F60 (DPMI 0x100; the descriptor gets the real-mode
  // segment at +0, offset 0 at +2, the selector at +6; the DOS block itself is zeroed, outside the
  // region), then 8 DOS blocks through 0x1E13C0 into the 6-byte table 0x21A7EC (offset, selector).
  // The DPMI results are environment: inputs.net.buffers [{ segment, selector }] (for 0x21A7E0,
  // 0x21A7D4) and inputs.net.blocks [{ offset, selector }] x 8.
  const BUF = [m.dg.d21a7e0, m.dg.d21a7d4]; // [STATIC] DD 0x1E129F / 0x1E12B2
  for (let k = 0; k < 2; k++) {
    const b = net.buffers?.[k];
    if (!b) throw new Unported(0x1e1f60, "network buffer DPMI result not supplied (inputs.net.buffers)");
    m.setU16(BUF[k], b.segment); // [STATIC] DD 0x1E1FD0..0x1E1FD4 (AX of the DPMI call)
    m.setU16(BUF[k] + 6, b.selector); // [STATIC] DD 0x1E1FD7..0x1E1FDB (DX)
    setU32(m, BUF[k] + 2, 0); // [STATIC] DD 0x1E1FDF (ECX = 0 on success)
  }
  for (let si = 0; si < 8; si++) { // [STATIC] DD 0x1E12C4..0x1E1304
    const b = net.blocks?.[si];
    if (!b) throw new Unported(0x1e12c6, "network DOS block not supplied (inputs.net.blocks)");
    m.setU16(m.dg.d21a7ec + 4 + 6 * si, b.selector); // [STATIC] DD 0x1E12DD (CX = DX of 0x1E13C0)
    setU32(m, m.dg.d21a7ec + 6 * si, b.offset >>> 0); // [STATIC] DD 0x1E12E5 (EBX = EAX)
    if (b.offset === 0 && b.selector === 0) throw new Unported(0x1e1315, "network DOS block allocation failed");
  }
  m.setU16(m.dg.d21a9c0, 0x800); // [STATIC] DD 0x1E1306..0x1E130A (the size argument)
  m.setU8(m.dg.d20c8be, 1); // [STATIC] DD 0x1E1209
}

// Segment 0x1DB9CD -> 0x1C4217: CALL 0x1C4210 pushes the return address, then
// PUSH EBX / PUSH EBP (0x1C4210..0x1C4211), then 0x1D78B0. Registers from
// ctx.regs (the 1db9cd.regs.json of the trace).
export function enterGame(m, ctx) {
  gate(m, 0x1c4210); // [WF] build verdict (verdicts.js)
  const esp = ctx?.regs?.esp ?? m.g.x217dc4;
  if (m.build.id === "dd") { // [WF] DD 0x1C5A60: PUSH EBX, PUSH EDI (base EBX, EBP); CALL at 0x1DE217 returns to 0x1DE21C
    if (ctx?.regs?.ebx === undefined || ctx?.regs?.edi === undefined) throw new Unported(0x1c5a60, "EBX/EDI at 0x1DE217 not supplied (ctx.regs)");
    setU32(m, esp - 4, 0x1de21c);
    setU32(m, esp - 8, ctx.regs.ebx >>> 0); // [WF] DD 0x1C5A60 PUSH EBX
    setU32(m, esp - 12, ctx.regs.edi >>> 0); // [WF] DD 0x1C5A61 PUSH EDI
    return;
  }
  setU32(m, esp - 4, 0x1db9d2); // CALL at 0x1DB9CD
  if (ctx?.regs?.ebx === undefined || ctx?.regs?.ebp === undefined) throw new Unported(0x1c4210, "EBX/EBP at 0x1DB9CD not supplied (ctx.regs)");
  setU32(m, esp - 8, ctx.regs.ebx >>> 0); // [WF] MAIN 0x1C4210 PUSH EBX
  setU32(m, esp - 12, ctx.regs.ebp >>> 0); // [WF] MAIN 0x1C4211 PUSH EBP
}

// Segment 0x1DB9CD -> 0x1C4217 in one call (needs ctx.regs.ebx/ebp, see enterGame).
// For the 0x1C4212 -> 0x1C4217 segment use newGame (newgame.js) alone.
import { newGame } from "./newgame.js";
export function bootToNewGame(m, ctx) {
  enterGame(m, ctx);
  newGame(m, ctx);
}
