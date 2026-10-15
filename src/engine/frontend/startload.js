// [WF] DRAFT: mission-start level load, MAIN 0x1D92EB (inside 0x1D92E0, right
// after its prologue loaded ESI = name buffer, BX = mission number) up to the
// return of the level-file load at 0x1D9362, where src/engine/sim/missionstart.js
// (missionStart) continues. Subagent draft, not integrated; every rule cites
// the disassembly it was read from.
//
// Executed path (game/traces/boot2, mission 1 started from the team screen):
//   0x1D92EB CALL 0x1D8FF0  memset(0x218138, 0, 0x234662 - 0x218138) via 0x203A81
//   0x1D92F0 [0x214B5E] = BX
//   0x1D92F7..0x1D9323      two decimal digits of BX into name[9], name[10]
//   0x1D931D..0x1D9329      [0x218135] == 2, else 0x1D93D9 (not ported)
//   0x1D932F..0x1D9357      [0x20939C] = 0xA0C80, [0x2093A4] = [0x209398] + 0x1F408,
//                           [0x2093A0] = [0x209398] + 0x1F418
//   0x1D935D CALL 0x1CF1D0(name, 0x218138): open, read min(file, unpacked size)
//                           bytes, RNC unpack in place (0x1F0AD4, rncstate.js).
// The video mode switch, HPAL load and the 0x1CEC20 file tables are all after
// 0x1D9362 (0x1D9140 / 0x1D93A5), i.e. already in missionStart.
//
// Environment input (ctx.startLoad, see NOTES.md):
//   rncTail  bytes at 0x234662.. (just past MAIN's data object). The level block
//            is the last thing in the object and GAMEnn.DAT unpacks to exactly
//            0x1C52A bytes with leeway 0, so 0x1F0AD4 moves the packed body to
//            end at 0x234662 and its bit reader prefetches words past it
//            (0x1F0CF6 / 0x1F0C1B). Those bytes are not in the region; their
//            effect survives only in the bit-reader words 0x20FFEC/0x20FFEE.
import { unpack1F0AD4 } from "../sim/rncstate.js";
import { gate } from "./verdicts.js";

// LEVEL = g.x218138, REGION_END = g.x234662
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
const cstring = (m, a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; };

export class Unported extends Error {
  constructor(address, what = "") {
    super(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
    this.address = address;
  }
}

// Bus for the unpacker: the data region, plus a scratch window above its end
// (memory the original owns outside MAIN's data object) seeded with rncTail.
function bus(m, tail) {
  const above = new Uint8Array(0x10000);
  above.set(tail ?? []);
  const mem = {
    g: m.g, // global address table (src/engine/builds.js)
    u8(a) { return a >= mem.g.x234662 ? (a - mem.g.x234662 < above.length ? above[a - mem.g.x234662] : 0) : m.u8(a); },
    setU8(a, v) {
      if (a >= mem.g.x234662) { if (a - mem.g.x234662 >= above.length) throw new Unported(0x1f0b3c, "write far past the data region"); above[a - mem.g.x234662] = v & 0xff; }
      else m.setU8(a, v & 0xff);
    },
    u16(a) { return mem.u8(a) | (mem.u8(a + 1) << 8); },
    setU16(a, v) { mem.setU8(a, v); mem.setU8(a + 1, v >>> 8); },
  };
  return { mem, above };
}

const isRnc = (b) => b[0] === 0x52 && b[1] === 0x4e && b[2] === 0x43 && b[3] === 1;
// 0x1CF240(name): unpacked size from an "RNC\1" header, else the file length.
const size1CF240 = (b) => (isRnc(b) ? ((b[4] << 24) | (b[5] << 16) | (b[6] << 8) | b[7]) >>> 0 : b.length); // [WF] MAIN 0x1CF24B..0x1CF2D8

// 0x1CF1D0(name, dst): open, read the whole (packed) file to dst, unpack(dst, dst).
function load1CF1D0(m, ctx, name, dst, tail) {
  const raw = ctx.files?.get(name.toLowerCase());
  if (!raw) throw new Unported(0x1cf1e2, `file ${name} not supplied in ctx.files`); // open failure path 0x1CF22C not ported
  const size = size1CF240(raw); // [WF] MAIN 0x1CF1F4
  const n = Math.min(raw.length, size); // 0x1CF190 read(handle, dst, size): short read at EOF
  const { mem } = bus(m, tail);
  if (dst + n > mem.g.x234662 + 0x10000) throw new Unported(0x1cf1ff, "read past the scratch window");
  for (let i = 0; i < n; i++) mem.setU8(dst + i, raw[i]); // [WF] MAIN 0x1CF1FC..0x1CF1FF
  const r = unpack1F0AD4(mem, dst, dst); // [WF] MAIN 0x1CF207..0x1CF209 (returns 0 for non-RNC: no state written)
  if ((r | 0) < 0) throw new Unported(0x1cf215, "unpack error message path"); // [WF] MAIN 0x1CF211..0x1CF213
  return r;
}

export function run1D92EB(machine, ctx) {
  gate(machine, 0x1d92e0); // [WF] build verdict (verdicts.js)
  const m = machine;
  const esi = ctx.regs?.esi ?? m.g.x20429c; // [WF] MAIN 0x1D92E2 name buffer ([ESP+0xC]); 0x1D9ACA / 0x1D9B33 pass 0x20429C
  const bx = (ctx.regs?.ebx ?? m.u16(m.g.x214b5e)) & 0xffff; // [WF] MAIN 0x1D92E6 mission number ([ESP+0x10])
  // 0x1D8FF0: memset(0x218138, 0, 0x1C52A); count & 3 == 2 -> REP STOSB of all bytes.
  for (let a = m.g.x218138; a < m.g.x234662; a++) m.setU8(a, 0); // [WF] MAIN 0x1D8FF0..0x1D9002, 0x203A91..0x203A9F
  m.setU16(m.g.x214b5e, bx); // [WF] MAIN 0x1D92F0
  m.setU8(esi + 9, (Math.trunc(bx / 10) + 0x30) & 0xff); // [WF] MAIN 0x1D92F7..0x1D9313 (IDIV 10, +'0')
  m.setU8(esi + 10, ((bx % 10) + 0x30) & 0xff); // [WF] MAIN 0x1D9316..0x1D9323
  if (m.u8(m.g.x218135) !== 2) throw new Unported(m.build.id === "dd" ? 0x1db747 : 0x1d93d9, `level mode ${m.u8(m.g.x218135)} (only 2 ported)`); // [WF] MAIN 0x1D931D..0x1D9329
  const screen = u32(m, m.g.x209398); // [WF] MAIN 0x1D9334
  setU32(m, m.g.x20939c, 0xa0c80); // [WF] MAIN 0x1D932F / 0x1D9345
  setU32(m, m.g.x2093a4, (screen + 0x1f408) >>> 0); // [WF] MAIN 0x1D933F / 0x1D9352
  setU32(m, m.g.x2093a0, (screen + 0x1f418) >>> 0); // [WF] MAIN 0x1D934C / 0x1D9357
  load1CF1D0(m, ctx, cstring(m, esi), m.g.x218138, ctx.startLoad?.rncTail); // [WF] MAIN 0x1D933A..0x1D935D
}
