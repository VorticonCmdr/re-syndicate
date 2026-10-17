// Port of MAIN 0x1E8140 (pedestrian update, second call of the world update
// 0x1DD280) and the callees reached on the traced paths. Drafted by a subagent
// from disassembly ([WF] tags); fields are promoted in the ledger only where
// tools/replay.js shows 0 mismatches against oracle traces. Heap inputs are
// [PROVEN] copies of HFRA-0.ANI, HSTA-0.ANI, MAPnn.DAT (from byte 12) and COL01.DAT.
//
// Addresses are canonical-boot linear addresses. Level-block memory is accessed
// through Mem with linear addresses (level offset = linear - 0x218138), so the
// citations read like the disassembly. Every read or write OUTSIDE the block
// goes through `ctx` (see NOTES.md, "Outside-block dependencies").
//
// Paths not ported throw Unported(<address of the first unported instruction>),
// before writing anything for that ped, so a replay reports them loudly.

import { LEVEL_SIZE } from "./level.js";
import { solid1C6180 } from "./tail/shot.js";
import { allocEffect, playSound } from "./objects.js";
import { run1E30E0net, run1E0310 } from "./passhead.js";
// The original loops forever at `address` (a game bug reachable with test input); thrown instead of
// hanging the host. Not Unported: the port is faithful up to this point.
export class OriginalHang extends Error {
  constructor(address, what) { super(`the original hangs at MAIN 0x${address.toString(16).toUpperCase()}: ${what}`); this.name = "OriginalHang"; this.address = address; }
}

export class Unported extends Error {
  constructor(address, what = "") {
    super(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
    this.address = address;
  }
}

// ---------------------------------------------------------------- constants
// PED_BASE = g.x220140 // [WF] MAIN 0x1E8148 first record; 0x1E58CC base of cursor index
export const PED_STRIDE = 0x5c; // [WF] MAIN 0x1E851A, 0x1E58C6
// PED_LIMIT = g.x225d40 // [WF] MAIN 0x1D9052 / 0x1D9094: one past ped 255
// THING_BASE = g.x22013e // [WF] MAIN 0x1E5998 etc.: link words are (thing - 0x22013E)
// WEAPON_BASE = g.x2296a0 // [WF] MAIN 0x1EE10F / 0x1EE13F: +0x44 links below this are "no weapon"
// GRID_BASE = g.x21813e // [WF] MAIN 0x1E7E3A / 0x1DD5E7: 128x128 u16 thing-list heads (level offset 6)
// CURSOR = g.x21813a // [WF] MAIN 0x1E58BF / 0x1E5DF0: u16 scan cursor (level offset 2)

// ----------------------------------------------------------- integer helpers
const s8 = (v) => (v << 24) >> 24;
const s16 = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const u8 = (v) => v & 0xff;
const sign = (v) => (v < 0 ? -1 : v > 0 ? 1 : 0); // TEST/JGE/-1 : SETG pattern
// Watcom signed divide by 2^n: SAR 31; SHL n; SBB; SAR n  == truncation toward 0
const tdiv2 = (v, n) => Math.trunc((v | 0) / 2 ** n);
const idiv = (a, b) => {
  if (b === 0) throw new Unported(0, "divide by zero (#DE in the original)");
  return Math.trunc((a | 0) / (b | 0)) | 0;
};
const irem = (a, b) => (a | 0) % (b | 0) | 0; // IDIV remainder, sign of dividend

// ---------------------------------------------------------- level-block memory
export class Mem {
  constructor(level) {
    this.bytes = level.bytes;
    this.view = level.view;
    this.base = level.address; // linear address of the level block (per build)
    this.g = level.g; // global address table (src/engine/builds.js)
    this.build = level.build;
    this.level = level;
    this.written = new Set(); // level offsets written by the draft (owned bytes)
  }
  off(address, length) {
    const o = address - this.base;
    if (!(o >= 0 && o + length <= LEVEL_SIZE)) // also rejects NaN (an undefined g name)
      throw new Unported(address, "access outside the level block is not modelled");
    return o;
  }
  u8(a) { return this.bytes[this.off(a, 1)]; }
  u16(a) { return this.view.getUint16(this.off(a, 2), true); }
  s16(a) { return this.view.getInt16(this.off(a, 2), true); }
  w8(a, v) { const o = this.off(a, 1); this.bytes[o] = v & 0xff; this.written.add(o); }
  w16(a, v) {
    const o = this.off(a, 2);
    this.view.setUint16(o, v & 0xffff, true);
    this.written.add(o).add(o + 1);
  }
}

// ---------------------------------------------------------------- context
// exe: mainImage() accessor (constant tables in MAIN.EXE objects 1/2).
// frames: Uint8Array of the table [0x209368] points to (8-byte records).
// starts: Uint8Array of the table [0x209378] points to (u16 per anim index).
// map: { bytes, columnPointer(idx) } standing in for [0x209388] (u32 per column).
// col: Uint8Array(256) standing in for [0x214AF0] (tile class per tile byte).
export function createContext({ exe, frames, starts, map, col, g = {} }) {
  const dv = (a) => new DataView(a.buffer, a.byteOffset, a.byteLength);
  return {
    exe,
    frames: frames && dv(frames),
    starts: starts && dv(starts),
    map,
    col,
    tables: decodeJumpTables(exe),
    // Outside-block globals (see NOTES.md). Values the trace cannot show are
    // left undefined and only touched when a path needs them.
    g: {
      g209330: undefined, // u16, 0x1E814D zeroed per call, set by 0x1E483B
      g21215C: undefined, // u16, 0x1E8165 zeroed per ped; gates 0x1D0D40
      g209332: g.g209332, // u8 cooldown, 0x1E5869..0x1E587F, 0x1E5C1C
      g214B58: 0, g214B5A: 0, g214B5C: 0, // i16 scratch x/y/z, 0x1E8178..0x1E818D
      g212158: undefined, // u16 height delta, 0x1E3E29
      pedEnd: g.pedEnd, // u32 [0x214B10]
      // [0x2146A4 + 4i] u16 thing link, [0x2146A6 + 4i] u16 flags; count [0x214B18]
      list: g.list ?? { links: new Uint16Array(257), flags: new Uint16Array(257), count: 0 },
    },
  };
}

function decodeJumpTables(exe) {
  const table = (address, n) => Array.from({ length: n }, (_, i) => exe.u16(address + 4 * i) + exe.u16(address + 4 * i + 2) * 0x10000);
  return {
    t8140: table(0x1e8084, 45), // [WF] MAIN 0x1E81BC
    t5860: table(0x1e57a4, 45), // [WF] MAIN 0x1E591C
    t5370: table(0x1e5274, 45), // [WF] MAIN 0x1E5387
    t5370cls: table(0x1e5328, 17), // [WF] MAIN 0x1E540F
    t0d40: table(0x1d0c84, 45), // [WF] MAIN 0x1D0D56
    t39c0: table(0x1e39b0, 4), // [WF] MAIN 0x1E39F8
    t3d50: table(0x1e3d10, 16), // [WF] MAIN 0x1E3DEB
    t6430: table(0x1c63e0, 17), // [WF] MAIN 0x1C64DE
    t6620: table(0x1c65d0, 17), // [WF] MAIN 0x1C66D0
    t3ea0: table(0x1e3e5c, 16), // [WF] MAIN 0x1E3F3B
    t5ff0: table(0x1e5fbc, exe.build?.id === "dd" ? 12 : 11), // [WF] MAIN 0x1E6033; DD 0x1E8E2C has 12 entries (DD-only 12th reads as 0xDD...: throws)
    tE3C0: table(0x1ee370, 19), // [WF] MAIN 0x1EE406
    t8650o: table(0x1c8598, 0x2b), // [WF] MAIN 0x1C8A8A (type-5 things by state, 0..0x2A)
  };
}

// [WF] derived from MAIN 0x1D9050..0x1D90DB (writer of [0x214B10] at level setup,
// with [0x214B72] == 0): one past the highest ped whose +0x18 is non-zero.
// 0x1E42D0 (persuasion test) stores back the value it read, unchanged. With [0x214B72] != 0 the
// writer stores 0x225D40 instead; the in-block effect of 0x1E8140 is the same
// because records above it have +0x18 == 0 and are skipped (0x1E816C).
export function derivePedEnd(mem) {
  let end = mem.g.x225d40;
  for (let p = mem.g.x225d40 - PED_STRIDE; p >= mem.g.x220140; p -= PED_STRIDE) {
    if (mem.u8(p + 0x18) !== 0) break; // [WF] MAIN 0x1D907C
    end = p; // [WF] MAIN 0x1D9082
  }
  return end;
}

// ===================================================================== 0x1E8140
export function pedUpdate(mem, ctx) {
  const g = ctx.g;
  scan1E5860(mem, ctx); // [WF] MAIN 0x1E8141
  g.g209330 = 0; // [WF] MAIN 0x1E814D
  if (g.pedEnd === undefined) throw new Unported(0x1e8154, "[0x214B10] not supplied");
  for (let p = mem.g.x220140; p >>> 0 < g.pedEnd >>> 0; p += PED_STRIDE) { // [WF] MAIN 0x1E8154 / 0x1E8514..0x1E851F
    g.g21215C = 0; // [WF] MAIN 0x1E8165 (before the active test)
    if (mem.u8(p + 0x18) === 0) continue; // [WF] MAIN 0x1E816C
    g.g214B58 = mem.s16(p + 4); // [WF] MAIN 0x1E8174
    g.g214B5A = mem.s16(p + 6); // [WF] MAIN 0x1E817E
    g.g214B5C = mem.s16(p + 8); // [WF] MAIN 0x1E8188
    terrain1E5370(mem, ctx, p); // [WF] MAIN 0x1E8193
    if (mem.u8(p + 0x1c) & 2) ipa1E3B10(mem, p); // [WF] MAIN 0x1E8198..0x1E81A4
    const state = mem.u8(p + 0x19); // [WF] MAIN 0x1E81AC
    const h = state <= 0x2c ? dispatch8140(mem, ctx, p, state) : undefined; // [WF] MAIN 0x1E81AF JA 0x1E84D2
    let eax = list1E5E20(mem, ctx, p); // [WF] MAIN 0x1E84D3 (EAX: drafts/ai2, undefined = left unchanged)
    if (eax === undefined && h && typeof h === "object") eax = h.eax; // EAX left by the state handler (state 1 only)
    const dl = mem.u8(p + 0x46); // [WF] MAIN 0x1E84D8
    if (dl !== 0) mem.w8(p + 0x46, dl - 1); // [WF] MAIN 0x1E84DE..0x1E84E6 (JBE after TEST: skip when 0)
    // DD does this countdown in AL/AH (DD 0x1EB3E5 MOV AL,[EBX+0x46]; 0x1EB3EF..0x1EB3F1 MOV AH,AL; DEC AH),
    // so the AX that 0x1D25F0 may read is AL = +0x46 and, when it was non-zero, AH = +0x46 - 1.
    if (ctx.data.build.id === "dd") {
      if (dl !== 0) eax = (((eax ?? 0) & ~0xffff) | (((dl - 1) & 0xff) << 8) | dl) >>> 0; // [WF] DD 0x1EB3E5..0x1EB3F1 (AX fully defined)
      else if (eax !== undefined) eax = (eax & ~0xff) >>> 0; // [WF] DD 0x1EB3E5: AL = 0, AH kept
    }
    if (mem.u8(p + 0x1c) & 2) { // [WF] MAIN 0x1E84E9
      eax = weaponNegative1EE130(mem, p) ? 1 : 0; // [WF] MAIN 0x1EE14D / 0x1EE153 (EAX = 1 / 0)
      if (eax) mem.w8(p + 0x46, 0); // [WF] MAIN 0x1E84F0..0x1E84FD
    }
    if (u16(g.g21215C) === 0) anim1D0D40(mem, ctx, p, eax); // [WF] MAIN 0x1E8501..0x1E850C
  }
}

// Jump table 0x1E8084. Only the handlers seen in the traces are ported.
function dispatch8140(mem, ctx, p, state) {
  const target = ctx.tables.t8140[state];
  const clear8 = () => mem.w8(p + 0x1d, mem.u8(p + 0x1d) & 0xf7);
  switch (target) {
    case 0x1e81c4: // states 0: [WF] MAIN 0x1E81C4..0x1E81CE
      clear8();
      return idle1E5F90(mem, ctx, p);
    case 0x1e81eb: // states 2,3: [WF] MAIN 0x1E81EB..0x1E81F5
      clear8();
      return walk1E6160(mem, ctx, p);
    case 0x1e81d8: // state 1: [WF] MAIN 0x1E81D8..0x1E81E1
      clear8();
      return { eax: script1E5FF0(mem, ctx, p) }; // drafts/ai2: EAX at return (undefined = not modelled), read by 0x1D0D40 via 0x1E850C
    case 0x1e82ba: // state 14: [WF] MAIN 0x1E82BA..0x1E82BB PUSH EBX; CALL 0x1E6960 (no +0x1D clear)
      return avoid1E6960(mem, ctx, p, -0x40, 0x1e6960);
    case 0x1e82c5: // state 15: [WF] MAIN 0x1E82C5..0x1E82C6 PUSH EBX; CALL 0x1E6AD0 (no +0x1D clear)
      return avoid1E6960(mem, ctx, p, 0x40, 0x1e6ad0);
    case 0x1e83cc: // state 29: [WF] MAIN 0x1E83CC..0x1E83D6
      clear8();
      return roam1E7260(mem, ctx, p);
    case 0x1e848f: // state 40: [WF] MAIN 0x1E848F..0x1E8498
      clear8();
      return wander1E7DF0(mem, ctx, p);
    case 0x1e8306: // state 18: [WF] MAIN 0x1E8306..0x1E8310 +0x1D |= 8; PUSH EBX; CALL 0x1E6F30
      mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8);
      return hit1E6F30(mem, ctx, p);
    case 0x1e8342: // state 22: [WF] MAIN 0x1E8342..0x1E834B +0x1D |= 8; PUSH EBX; CALL 0x1E6DF0
      mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8);
      return knock1E6DF0(mem, ctx, p);
    case 0x1e82a6: // state 13: [WF] MAIN 0x1E82A6..0x1E82B0 (+0x1D &= 0xF7; CALL 0x1E6910)
      clear8();
      return wait1E6910(mem, ctx, p);
    case 0x1e831a: { // state 19: [WF] MAIN 0x1E831A..0x1E8324 (+0x1D |= 8; PUSH EBX; CALL 0x1E6F90); DD 0x1EB226 -> 0x1E9E30
      mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8);
      // 0x1E6F90: knocked down by a blast: state 22, speed 0xA0 along +0x5B, health loss by armour level.
      mem.w8(p + 0x19, 0x16); // [WF] MAIN 0x1E6F95 (DD 0x1E9E34)
      mem.w8(p + 0x54, 0xa0); // [WF] MAIN 0x1E6F9C (DD 0x1E9E38)
      mem.w8(p + 0x1a, mem.u8(p + 0x5b)); // [WF] MAIN 0x1E6F99..0x1E6FA0 (DD 0x1E9E3C..0x1E9E46)
      if (ctx.data.build.id === "dd") mem.w16(p + 0x14, 0xffff); // [WF] DD 0x1E9E3F: unconditional, no +0x3C armour test
      else {
        const lvl = mem.u8(p + 0x1d) & 0x10 ? 0 : (mem.u16(p + 0x3c) & 0x60) >> 5; // [WF] MAIN 0x1E6FA3..0x1E6FBD
        if (lvl < 2) mem.w16(p + 0x14, 0xffff); // [WF] MAIN 0x1E6FC4 / 0x1E6FD0
        else if (lvl === 2) mem.w16(p + 0x14, mem.u16(p + 0x14) - 8); // [WF] MAIN 0x1E6FC6 / 0x1E6FD8
        else mem.w16(p + 0x14, mem.u16(p + 0x14) - 4); // [WF] MAIN 0x1E6FC8..0x1E6FCC / 0x1E6FDF (lvl 3; 0x60>>5 <= 3)
      }
      return knock1E6DF0(mem, ctx, p); // [WF] MAIN 0x1E6FE4..0x1E6FE5 (DD 0x1E9E49 -> 0x1E9C90, the state-22 handler)
    }
    case 0x1e832e: { // state 17: [WF] MAIN 0x1E832E..0x1E8338 (+0x1D |= 8; CALL 0x1E6FF0); DD 0x1EB23A -> 0x1E9E60, same code
      mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8);
      // 0x1E6FF0: when the hit animation ends, take damage by armour level; die (state 25) or stop.
      if (!(frame1DD2C0(mem, ctx, p) & 0xffff)) return; // [WF] MAIN 0x1E6FF7..0x1E7005
      const lvl = mem.u8(p + 0x1d) & 0x10 ? 0 : (mem.u16(p + 0x3c) & 0x60) >> 5; // [WF] MAIN 0x1E6FFD / 0x1E700B..0x1E7021
      if (lvl < 2) mem.w16(p + 0x14, 0xffff); // [WF] MAIN 0x1E7027 / 0x1E7033 (then straight to 0x1E704E)
      else if (lvl === 2) mem.w16(p + 0x14, mem.u16(p + 0x14) - 8); // [WF] MAIN 0x1E7029 / 0x1E703B
      else mem.w16(p + 0x14, mem.u16(p + 0x14) - 4); // [WF] MAIN 0x1E702B..0x1E702F / 0x1E7042 (lvl 3)
      if (mem.s16(p + 0x14) < 0) { // [WF] MAIN 0x1E7047..0x1E704C
        mem.w8(p + 0x19, 0x19); // [WF] MAIN 0x1E7052
        mem.w16(p + 0xa, mem.u16(p + 0xa) | 0x109); // [WF] MAIN 0x1E704E..0x1E705B
        return;
      }
      mem.w16(p + 0xa, mem.u16(p + 0xa) & 0xfdf7); // [WF] MAIN 0x1E7063..0x1E706E
      stop1E4280(mem, p); // [WF] MAIN 0x1E7072
      return;
    }
    case 0x1e822f: // state 7: [WF] MAIN 0x1E822F..0x1E8239 (+0x1D &= 0xF7; PUSH EBX; CALL 0x1E64B0); DD 0x1EB13B / 0x1E9380 same code
      clear8();
      return leave1E64B0(mem, p);
    case 0x1e8292: { // state 12: [WF] MAIN 0x1E8292..0x1E829C (+0x1D &= 0xF7; PUSH EBX; CALL 0x1E68C0); DD 0x1EB19F / 0x1E9780 same code
      clear8();
      // 0x1E68C0: reached the target thing's cell (+0x2C link) -> state 13 with a 20-tick wait.
      mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E68CB
      const t = mem.g.x22013e + mem.u16(p + 0x2c); // [WF] MAIN 0x1E68C5..0x1E68CF (DD 0x1E978F: 0x2299BE)
      if (mem.s16(p + 4) >> 8 === mem.s16(t + 4) >> 8 && mem.s16(p + 6) >> 8 === mem.s16(t + 6) >> 8) { // [WF] MAIN 0x1E68D4..0x1E68F6
        mem.w8(p + 0x19, 0xd); // [WF] MAIN 0x1E68F8
        mem.w16(p + 0x2c, 0x14); // [WF] MAIN 0x1E68FC
      }
      const v = order1E4630(mem, ctx, p); // [WF] MAIN 0x1E6902..0x1E6903
      mem.w8(p + 0x19, v); // [WF] MAIN 0x1E690B
      return { eax: v }; // EAX = 0x1E4630's, as state 42
    }
    case 0x1e8408: // state 34: [WF] MAIN 0x1E8408..0x1E8411 (+0x1D |= 8; CALL 0x1E7770)
      mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8);
      return face1E7770(mem, ctx, p);
    case 0x1e841b: // state 32: [WF] MAIN 0x1E841B..0x1E8425 (+0x1D |= 8; CALL 0x1E77E0)
      mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8);
      return flee1E77E0(mem, ctx, p);
    case 0x1e8369: // state 24: [WF] MAIN 0x1E8369..0x1E8373 (+0x1D &= 0xF7; PUSH EBX; CALL 0x1E7080)
      clear8();
      return dying1E7080(mem, ctx, p);
    case 0x1e8391: // state 26: [WF] MAIN 0x1E8391..0x1E839B (+0x1D &= 0xF7; PUSH EBX; CALL 0x1E7100)
      clear8();
      return dead1E7100(mem, ctx, p);
    case 0x1e84c1: // state 43: [WF] MAIN 0x1E84C1..0x1E84C7 PUSH EBX; CALL 0x1E7FE0 (no +0x1D clear)
      return fire1E7FE0(mem, ctx, p);
    case 0x1e81ff: // state 5: [WF] MAIN 0x1E81FF..0x1E8211 (+0x1D bit 8 = led; CALL 0x1E61F0) (drafts/missions)
      if (mem.u16(p + 0x20) !== 0) mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8); else clear8();
      return follow1E61F0(mem, ctx, p);
    case 0x1e821b: // state 6: [WF] MAIN 0x1E821B..0x1E8225 (+0x1D |= 8; CALL 0x1E6330) (drafts/missions)
      mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8);
      return board1E6330(mem, ctx, p);
    case 0x1e82f2: // state 21: [WF] MAIN 0x1E82F2..0x1E82FC (+0x1D |= 8; CALL 0x1E6ED0) (drafts/missions)
      mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8);
      return blown1E6ED0(mem, ctx, p);
    case 0x1e849f: // state 41: [WF] MAIN 0x1E849F..0x1E84A9 (+0x1D &= 0xF7; CALL 0x1E7E90) (drafts/missions)
      clear8();
      return await1E7E90(mem, ctx, p);
    case 0x1e8243: // state 8: [WF] MAIN 0x1E8243..0x1E824C (+0x1D &= 0xF7; CALL 0x1E6590) (drafts/missions)
      clear8();
      return ride1E6590(mem, ctx, p);
    case 0x1e82de: // state 20: [WF] MAIN 0x1E82DE..0x1E82E8 (+0x1D |= 8; CALL 0x1E6D10) (drafts/missions)
      mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8);
      return ignite1E6D10(mem, ctx, p);
    case 0x1e8355: // state 23: [WF] MAIN 0x1E8355..0x1E835F (+0x1D |= 8; CALL 0x1E6C40) (drafts/missions)
      mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8);
      return burn1E6C40(mem, ctx, p);
    case 0x1e842f: // state 33: [WF] MAIN 0x1E842F..0x1E8439 (+0x1D &= 0xF7; CALL 0x1E7B70) (drafts/missions)
      clear8();
      mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E7B76
      if (frame1DD2C0(mem, ctx, p) & 0xffff) { mem.w8(p + 0x19, 0x1a); mem.w8(p + 0xa, mem.u8(p + 0xa) | 1); } // [WF] MAIN 0x1E7B7A..0x1E7B91
      return;
    case 0x1e846d: { // state 38 (drafts/ai2): [WF] MAIN 0x1E846D..0x1E8477 (+0x1D &= 0xF7; CALL 0x1E7BB0)
      clear8();
      // 0x1E7BB0: wait at the roadside while a car comes along the cell one step ahead; then stop.
      const g = ctx.g, dir = mem.u8(p + 0x1a);
      const x = s16(s16(g.g214B58) + cosT(ctx, dir)); // [WF] MAIN 0x1E7BDD..0x1E7BF4 (SHL 8; SAR 8; CWDE)
      const y = s16(s16(g.g214B5A) + sinT(ctx, dir)); // [WF] MAIN 0x1E7BBD..0x1E7BD9
      if (!(traffic1EA760(mem, ctx, x, y, s16(g.g214B5C)) & 0xffff)) { // [WF] MAIN 0x1E7BB5..0x1E7C01
        mem.w8(p + 0xa, mem.u8(p + 0xa) & 0xf7); // [WF] MAIN 0x1E7C03..0x1E7C0A
        stop1E4280(mem, p); // [WF] MAIN 0x1E7C0D
      }
      mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E7C15..0x1E7C1E
      return;
    }
    case 0x1e84b0: { // state 42 (drafts/ai2): [WF] MAIN 0x1E84B0..0x1E84BA (+0x1D &= 0xF7; CALL 0x1E7FA0)
      clear8();
      const dx = mem.u16(p + 0x2c); // [WF] MAIN 0x1E7FA6
      mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E7FAA
      if (dx === 0 || dx > 0x1f4) { mem.w16(p + 0x2c, 0x32); mem.w8(p + 0x19, 0xd); } // [WF] MAIN 0x1E7FAE..0x1E7FC0 (JBE unsigned)
      else mem.w16(p + 0x2c, dx - 1); // [WF] MAIN 0x1E7FC6..0x1E7FC9
      const v = order1E4630(mem, ctx, p); // [WF] MAIN 0x1E7FCD..0x1E7FCE
      mem.w8(p + 0x19, v); // [WF] MAIN 0x1E7FD6
      return { eax: v }; // EAX = 0x1E4630's (constant, or AX = state with AH = 0; upper half not needed)
    }
    case 0x1e847e: // state 39: [WF] MAIN 0x1E847E..0x1E8488 (+0x1D &= 0xF7; CALL 0x1E7C30) (drafts/missions)
      clear8();
      return offroad1E7C30(mem, ctx, p);
    case 0x1e837d: // state 25: [WF] MAIN 0x1E837D..0x1E8387 (+0x1D &= 0xF7; CALL 0x1E70C0) (drafts/missions)
      clear8();
      mem.w8(p + 0xa, mem.u8(p + 0xa) | 8); // [WF] MAIN 0x1E70C5..0x1E70CC
      unequip1EE330(mem, p); // [WF] MAIN 0x1E70CF
      if (frame1DD2C0(mem, ctx, p) & 0xffff) { // [WF] MAIN 0x1E70D8..0x1E70E3
        mem.w8(p + 0x19, 0x1b); mem.w16(p + 0x42, 0x64); // [WF] MAIN 0x1E70E5..0x1E70EA
        kill1E5610(mem, ctx, p); // [WF] MAIN 0x1E70F0
      }
      return;
    case 0x1e83a5: { // state 27: [WF] MAIN 0x1E83A5..0x1E83AF (+0x1D &= 0xF7; CALL 0x1E7120) (drafts/missions)
      clear8();
      mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E7128
      const dx = (mem.u16(p + 0x42) - 1) & 0xffff; // [WF] MAIN 0x1E7124..0x1E712C
      mem.w16(p + 0x42, dx); // [WF] MAIN 0x1E712E
      if (ctx.data.build.id === "dd") mem.w16(p + 0x20, 0); // [WF] DD 0x1E9FAC (DD 0x1E9FA0 also clears +0x20)
      if (dx === 0) mem.w8(p + 0x19, 0x23); // [WF] MAIN 0x1E7132..0x1E7134
      mem.w16(p + 0xa, mem.u16(p + 0xa) | 0x108); // [WF] MAIN 0x1E7138..0x1E7143
      frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E7147
      return;
    }
    case 0x1e83f4: // state 31: [WF] MAIN 0x1E83F4..0x1E83FE (+0x1D |= 8; CALL 0x1E7690) (drafts/missions)
      mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8);
      return run1E7690(mem, ctx, p);
    case 0x1e8443: case 0x1e8452: case 0x1e8461: // [WF] MAIN 0x1E8443 / 0x1E8452 / 0x1E8461: +0x1D &= 0xF7 only (drafts/missions)
    case 0x1e82d0: // state 16: [WF] MAIN 0x1E82D0..0x1E82D9 +0x1D &= 0xF7, no call (DD 0x1EB1DC same)
      return clear8();
    case 0x1e8256: // state 9: [WF] MAIN 0x1E8256..0x1E8260 (+0x1D &= 0xF7; CALL 0x1E6750); DD 0x1EB163 -> 0x1E9610 same code
      clear8();
      return pickup1E6750(mem, ctx, p);
    case 0x1e826a: // state 10: [WF] MAIN 0x1E826A..0x1E8274 (+0x1D &= 0xF7; CALL 0x1E6870); DD 0x1EB177 -> 0x1E9730 same code
      clear8();
      mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E6876
      drop1EE160(mem, p); // [WF] MAIN 0x1E6875..0x1E687A
      if (frame1DD2C0(mem, ctx, p) & 0xffff) { // [WF] MAIN 0x1E6882..0x1E688E
        mem.w8(p + 0x1a, 0x20); // [WF] MAIN 0x1E6891
        stop1E4280(mem, p); // [WF] MAIN 0x1E6895
      }
      return;
    case 0x1e827e: // state 11: [WF] MAIN 0x1E827E..0x1E8288 (+0x1D &= 0xF7; CALL 0x1E68A0); DD 0x1EB18B -> 0x1E9760 same code
      clear8();
      mem.w16(p + 0x44, mem.u16(p + 0x2c)); // [WF] MAIN 0x1E68A4..0x1E68A9 (hold the item +0x2C)
      return stop1E4280(mem, p); // [WF] MAIN 0x1E68AD
    case 0x1e83b9: // state 28: [WF] MAIN 0x1E83B9..0x1E83C2 (+0x1D &= 0xF7; CALL 0x1E7150); DD 0x1EB2C5 -> 0x1E9FE0
      clear8();
      return autofire1E7150(mem, ctx, p);
    case 0x1e83e0: // state 30: [WF] MAIN 0x1E83E0..0x1E83EA (+0x1D |= 8; CALL 0x1E73A0); DD 0x1EB2ED -> 0x1EA240
      mem.w8(p + 0x1d, mem.u8(p + 0x1d) | 8);
      return follower1E73A0(mem, ctx, p);
    case 0x1e84c9: // state 44: [WF] MAIN 0x1E84C9..0x1E84CA (CALL 0x1E8060, no +0x1D change); DD 0x1EB3D6 -> 0x1EAF30 same code
      mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E8066 (just persuaded: stand while the animation runs)
      if (frame1DD2C0(mem, ctx, p) & 0xffff) stop1E4280(mem, p); // [WF] MAIN 0x1E806A..0x1E8078
      return;
    default:
      throw new Unported(target, `0x1E8140 handler for ped state ${state}`);
  }
}

// ===================================================================== 0x1E5860
// Scans up to 8 qualifying peds from the cursor at level offset 2, reacting to
// the list built by 0x1E5E20 during the previous 0x1E8140 call.
export function scan1E5860(mem, ctx) {
  const g = ctx.g;
  const L = g.list;
  if (g.g209332 !== undefined && g.g209332 > 0) g.g209332 = u8(g.g209332 - 1); // [WF] MAIN 0x1E5869..0x1E587F
  let processed = 0; // [ESP+8]  [WF] MAIN 0x1E586F
  let attempts = 0; // [ESP+4]   [WF] MAIN 0x1E5873
  L.links[L.count] = 0; // [WF] MAIN 0x1E5885..0x1E5890 word [0x2146A4 + count*4] = 0 (terminator)
  if (u16(processed) < 8) { // [WF] MAIN 0x1E5898
    do {
      if (u16(attempts) >= 0x100) break; // [WF] MAIN 0x1E58A6
      if (L.count === 0) break; // [WF] MAIN 0x1E58B0
      const p = mem.g.x220140 + mem.u16(mem.g.x21813a) * PED_STRIDE; // [WF] MAIN 0x1E58BF..0x1E58CC
      attempts++; // [WF] MAIN 0x1E58CB..0x1E58D2
      if (
        mem.u8(p + 0x18) === 1 && // [WF] MAIN 0x1E58D6
        !(mem.u8(p + 0x1c) & 0x30) && // [WF] MAIN 0x1E58E0
        mem.u16(p + 0x24) === 0 && // [WF] MAIN 0x1E58EA
        !(mem.u16(p + 0xa) & 0x109) && // [WF] MAIN 0x1E58F5
        mem.u16(p + 0x20) === 0 // [WF] MAIN 0x1E5901
      ) {
        const state = mem.u8(p + 0x19); // [WF] MAIN 0x1E590C
        if (state <= 0x2c) { // [WF] MAIN 0x1E590F
          const t = ctx.tables.t5860[state];
          if (t === 0x1e5924) { // [WF] MAIN 0x1E5924: only agents fall through
            if (mem.u8(p + 0x1c) & 2) react592E(mem, ctx, p);
          } else if (t === 0x1e592e) react592E(mem, ctx, p);
          else if (t !== 0x1e5de3) throw new Unported(t, "0x1E5860 table target");
        }
        processed++; // [WF] MAIN 0x1E5DE3
      }
      mem.w16(mem.g.x21813a, (mem.u16(mem.g.x21813a) + 1) & 0xff); // [WF] MAIN 0x1E5DE7..0x1E5DF0 (INC; XOR AH,AH)
    } while (u16(processed) < 8); // [WF] MAIN 0x1E5DF6
  }
  L.count = 0; // [WF] MAIN 0x1E5E04
}

const thingIndexGroup = (mem, addr) => {
  // [WF] MAIN 0x1E596D..0x1E5989 / 0x1E5A00..0x1E5A1E: idiv by 0x5C, then signed /8 (truncating)
  const q = idiv(addr - mem.g.x220140, PED_STRIDE);
  return tdiv2(q, 3);
};

function isqrtDist(mem, ctx, other, p) {
  const dy = s16(mem.u16(other + 6) - mem.u16(p + 6)); // [WF] MAIN 0x1E59BF..0x1E59C7 (16-bit SUB, CWDE)
  const dx = s16(mem.u16(other + 4) - mem.u16(p + 4)); // [WF] MAIN 0x1E59C8..0x1E59D3
  return dist1CB540(ctx.exe, dx, dy) & 0xffff; // [WF] MAIN 0x1E59D7, MOV SI,AX
}

function react592E(mem, ctx, p) {
  const L = ctx.g.list;
  const entries = function* () {
    for (let i = 0; L.links[i] !== 0 && i < L.links.length; i++) yield i; // list walk until a zero link
  };
  if ((mem.u8(p + 0x1c) & 2) && !(mem.u8(p + 0x1d) & 0x10)) { // [WF] MAIN 0x1E592E..0x1E593C
    const r = s16(ipaRatio(mem, p, 0x4d, 0x4c, 100)); // [WF] MAIN 0x1E5942 call 0x1E40F0(p,100)
    if (r <= 0) return; // [WF] MAIN 0x1E5950 JLE
    if (L.links[0] === 0) return; // [WF] MAIN 0x1E5956..0x1E5965
    const myGroup = thingIndexGroup(mem, p);
    for (const i of entries()) {
      const other = mem.g.x22013e + L.links[i]; // [WF] MAIN 0x1E5991..0x1E5998
      if (L.flags[i] & 0x80) { // [WF] MAIN 0x1E599E (byte [EBP+2])
        mem.w8(p + 0x19, 0x1f); mem.w16(p + 0x2a, L.links[i]); // [WF] MAIN 0x1E59A3..0x1E59AB
        return;
      }
      if (mem.u16(other + 0x20) !== 0) continue; // [WF] MAIN 0x1E59B4
      const d = isqrtDist(mem, ctx, other, p);
      if (d >= 0xe00) continue; // [WF] MAIN 0x1E59E2 (unsigned)
      if (other === p) continue; // [WF] MAIN 0x1E59EE
      if (!(L.flags[i] & 0x11)) continue; // [WF] MAIN 0x1E59F6
      if (thingIndexGroup(mem, other) === myGroup) continue; // [WF] MAIN 0x1E5A21
      // [WF] MAIN 0x1E5A2A..0x1E5AFD (DD 0x1E887A.., same code): draw a weapon that reaches d,
      // then shoot back (state 0x1C, auto-fire) when a shot would reach the threat, or flee
      // (state 0x1F) when unarmed; the list walk goes on either way (0x1E5B01).
      const held = mem.g.x22013e + mem.u16(p + 0x44); // [WF] MAIN 0x1E5A2A..0x1E5A30
      if (held >>> 0 < mem.g.x2296a0 || mem.s16(held + 0x14) < 0) mem.w16(p + 0x44, pickWeapon1EE3C0(mem, ctx, p, d)); // [WF] MAIN 0x1E5A35..0x1E5A52
      if (mem.u16(p + 0x44) === 0) mem.w16(p + 0x44, pickWeapon1EE3C0(mem, ctx, p, d)); // [WF] MAIN 0x1E5A56..0x1E5A6C
      if (mem.u16(p + 0x44) === 0) continue; // [WF] MAIN 0x1E5A70..0x1E5A75
      const type = mem.u8(mem.g.x22013e + mem.u16(p + 0x44) + 0x19); // [WF] MAIN 0x1E5A7B..0x1E5A86
      const range = s16(ipaRatio(mem, p, 0x51, 0x50, weaponRange(ctx, type))); // [WF] MAIN 0x1E5A89..0x1E5AA3 (0x1E4090; CWDE)
      if ((range >>> 0) <= d) continue; // [WF] MAIN 0x1E5AA7..0x1E5AA9 (CMP EAX,ESI; JBE unsigned)
      if (los1E4EE0(mem, ctx, p, other, range) === other) { // [WF] MAIN 0x1E5AAB..0x1E5AB9
        mem.w8(p + 0x46, 0); // [WF] MAIN 0x1E5ABB
        mem.w16(p + 0x42, 3); // [WF] MAIN 0x1E5ABF
        const dy = s16(mem.u16(other + 6) - mem.u16(p + 6)); // [WF] MAIN 0x1E5AC5..0x1E5ACF
        const dx = s16(mem.u16(other + 4) - mem.u16(p + 4)); // [WF] MAIN 0x1E5AD0..0x1E5ADB
        mem.w8(p + 0x19, 0x1c); // [WF] MAIN 0x1E5AE2
        mem.w8(p + 0x1a, dir1DD490(ctx, dx, dy)); // [WF] MAIN 0x1E5ADD / 0x1E5AE9
      } else if (mem.u16(p + 0x3a) === 0) { // [WF] MAIN 0x1E5AEE..0x1E5AF3
        mem.w8(p + 0x19, 0x1f); // [WF] MAIN 0x1E5AF9
        mem.w16(p + 0x2a, L.links[i]); // [WF] MAIN 0x1E5AF5 / 0x1E5AFD
      }
    }
    return;
  }
  const dh = mem.u8(p + 0x1c); // [WF] MAIN 0x1E5B16
  if (dh & 4) { // [WF] MAIN 0x1E5B19
    ipa1E3B10(mem, p); // [WF] MAIN 0x1E5B28
    for (const i of entries()) {
      const other = mem.g.x22013e + L.links[i]; // [WF] MAIN 0x1E5B40..0x1E5B46
      if (L.flags[i] & 0x80) { mem.w8(p + 0x19, 0x1f); mem.w16(p + 0x2a, L.links[i]); return; } // [WF] MAIN 0x1E5B4C..0x1E5B58
      const d = isqrtDist(mem, ctx, other, p); // [WF] MAIN 0x1E5B61..0x1E5B7E
      if (d >= 0xa00) continue; // [WF] MAIN 0x1E5B84
      if (other === p) continue; // [WF] MAIN 0x1E5B90
      if ((L.flags[i] & 0x11) !== 0x11) continue; // [WF] MAIN 0x1E5B98..0x1E5BA4
      const r = s16(ipaRatio(mem, p, 0x51, 0x50, 0xa00)) >>> 0; // [WF] MAIN 0x1E5BB0 CWDE
      if (r < d) continue; // [WF] MAIN 0x1E5BB9 JC (unsigned)
      // [WF] MAIN 0x1E5BBD..0x1E5C2E (DD 0x1E8A0D..0x1E8A7E, same code): draw a weapon and hold
      // position against the threat (state 0x22), or flee (state 0x1F) when there is none; the scan goes on.
      mem.w8(p + 0x46, 0); // [WF] MAIN 0x1E5BC0
      const w = pickWeapon1EE3C0(mem, ctx, p, 0) & 0xffff; // [WF] MAIN 0x1E5BBD..0x1E5BC4
      mem.w16(p + 0x44, w); // [WF] MAIN 0x1E5BCC
      if (w !== 0) { // [WF] MAIN 0x1E5BD0..0x1E5BD3
        mem.w16(p + 0x2a, L.links[i]); // [WF] MAIN 0x1E5BD7..0x1E5BDB
        mem.w16(p + 0x2c, 0x1e - ipaRatio(mem, p, 0x49, 0x48, 0x1e)); // [WF] MAIN 0x1E5BD5..0x1E5BF1 (0x1E4150(ped, 0x1E))
        const a = ipaRatio(mem, p, 0x49, 0x48, 0x32); // [WF] MAIN 0x1E5BEC..0x1E5BF5 (0x1E4150(ped, 0x32))
        mem.w8(p + 0x19, 0x22); // [WF] MAIN 0x1E5C00
        mem.w16(p + 0x42, a); // [WF] MAIN 0x1E5C07
        if ((ctx.g.g209332 & 0xff) === 0) { // [WF] MAIN 0x1E5BFA / 0x1E5C0B..0x1E5C0D
          if (!ctx.outside) throw new Unported(0x1e5c12, "0x1C4390 sound needs ctx.outside");
          playSound(mem.level, ctx, 0x1c, p - mem.base); // [WF] MAIN 0x1E5C0F..0x1E5C12 (0x1C4390(0x1C, ped))
          ctx.g.g209332 = 0xc8; // [WF] MAIN 0x1E5C17..0x1E5C1C
        }
      } else {
        mem.w8(p + 0x19, 0x1f); // [WF] MAIN 0x1E5C26
        mem.w16(p + 0x2a, L.links[i]); // [WF] MAIN 0x1E5C23..0x1E5C2A
      }
    }
    return;
  }
  if (dh & 1) { // [WF] MAIN 0x1E5C43
    ipa1E3B10(mem, p); // [WF] MAIN 0x1E5C52
    for (const i of entries()) {
      const other = mem.g.x22013e + L.links[i]; // [WF] MAIN 0x1E5C6A..0x1E5C72
      if (L.flags[i] & 0x80) { mem.w8(p + 0x19, 0x1f); mem.w16(p + 0x2a, L.links[i]); return; } // [WF] MAIN 0x1E5C78..0x1E5C84
      const d = isqrtDist(mem, ctx, other, p); // [WF] MAIN 0x1E5C8D..0x1E5CB1 (MOVZX EBP,AX)
      const r = s16(ipaRatio(mem, p, 0x51, 0x50, 0xa00)); // [WF] MAIN 0x1E5CB4 CWDE
      if (d >= r) continue; // [WF] MAIN 0x1E5CBD JGE (signed)
      if (other === p) continue; // [WF] MAIN 0x1E5CC1
      if (!(L.flags[i] & 1)) continue; // [WF] MAIN 0x1E5CC5
      mem.w8(p + 0x19, 0x1f); mem.w16(p + 0x2a, L.links[i]); // [WF] MAIN 0x1E5CCB..0x1E5CD2
      return;
    }
    return;
  }
  if (dh & 8) { // [WF] MAIN 0x1E5CEC
    ipa1E3B10(mem, p); // [WF] MAIN 0x1E5CFB
    for (const i of entries()) {
      const other = mem.g.x22013e + L.links[i]; // [WF] MAIN 0x1E5D12..0x1E5D18
      if (L.flags[i] & 0x80) { mem.w8(p + 0x19, 0x1f); mem.w16(p + 0x2a, L.links[i]); return; } // [WF] MAIN 0x1E5D1E..0x1E5D29
      const d = isqrtDist(mem, ctx, other, p); // [WF] MAIN 0x1E5D32..0x1E5D4F
      if (d >= 0xa00) continue; // [WF] MAIN 0x1E5D55
      if (other === p) continue; // [WF] MAIN 0x1E5D61
      if (!(L.flags[i] & 0x10)) continue; // [WF] MAIN 0x1E5D65
      const r = s16(ipaRatio(mem, p, 0x51, 0x50, 0x800)) >>> 0; // [WF] MAIN 0x1E5D71 CWDE
      if (r < d) continue; // [WF] MAIN 0x1E5D7A JC
      // flee reaction [WF] MAIN 0x1E5D7E..0x1E5DD1; the list walk then CONTINUES (JMP 0x1E5DD3)
      mem.w8(p + 0x46, 0); // [WF] MAIN 0x1E5D81
      const w = pickWeapon1EE3C0(mem, ctx, p, 0) & 0xffff; // [WF] MAIN 0x1E5D7E..0x1E5D85 (ped, 0)
      mem.w16(p + 0x44, w); // [WF] MAIN 0x1E5D8D
      if (w !== 0) { // [WF] MAIN 0x1E5D91
        mem.w16(p + 0x2a, L.links[i]); // [WF] MAIN 0x1E5D98..0x1E5D9C
        const a = ipaRatio(mem, p, 0x49, 0x48, 0x1e); // [WF] MAIN 0x1E5DA0 0x1E4150(ped, 0x1E)
        mem.w16(p + 0x2c, 0x1e - a); // [WF] MAIN 0x1E5DA8..0x1E5DB2
        const b = ipaRatio(mem, p, 0x49, 0x48, 0x32); // [WF] MAIN 0x1E5DB6 0x1E4150(ped, 0x32)
        mem.w8(p + 0x19, 0x22); // [WF] MAIN 0x1E5DBB
        mem.w16(p + 0x42, b); // [WF] MAIN 0x1E5DC2
      } else {
        mem.w8(p + 0x19, 0x1f); // [WF] MAIN 0x1E5DCB
        mem.w16(p + 0x2a, L.links[i]); // [WF] MAIN 0x1E5DC8 / 0x1E5DCF
      }
    }
  }
}

// 0x1E40F0 (+0x4D/+0x4C), 0x1E4090 (+0x51/+0x50), 0x1E4150 (+0x49/+0x48):
// identical shape. Returns EAX of the final IDIV (or 0).
function ipaRatio(mem, p, hi, lo, v) {
  const a = mem.u8(p + hi), b = mem.u8(p + lo);
  const d = s16(a - b); // [WF] MAIN 0x1E4103 / 0x1E40A3 / 0x1E4163 SUB DX,BX
  if (d === 0) return 0; // [WF] MAIN 0x1E4106 / 0x1E40A6 / 0x1E4166
  const vv = v & 0xffff; // MOV DX,CX (zero-extended)
  if (d < 0) return idiv(Math.imul(vv, d), b); // [WF] MAIN 0x1E4111..0x1E4141 / 0x1E40B1.. / 0x1E4171..
  return idiv(Math.imul(vv, d), 0xff - b); // [WF] MAIN 0x1E4123..0x1E4141 / 0x1E40C3.. / 0x1E4183..
}

// 0x1CB540: isqrt(dx*dx + dy*dy) via 0x203C7B
export function dist1CB540(exe, dx, dy) {
  const n = (Math.imul(dx, dx) + Math.imul(dy, dy)) >>> 0; // [WF] MAIN 0x1CB548..0x1CB54E
  return isqrt203C7B(exe, n);
}
export function isqrt203C7B(exe, n) {
  n >>>= 0;
  if (n === 0) return 0; // [WF] MAIN 0x203C84
  const b = 31 - Math.clz32(n); // BSR  [WF] MAIN 0x203C88
  let g = exe.u16(0x203cb1 + 2 * b); // [WF] MAIN 0x203C8B seed table
  for (;;) {
    const q = Math.trunc(n / g) >>> 0; // DIV EBX (unsigned)  [WF] MAIN 0x203C97
    if ((q | 0) >= (g | 0)) return g; // CMP EAX,EBX; JGE (signed)  [WF] MAIN 0x203C99
    g = ((g + q) >>> 0) >>> 1; // [WF] MAIN 0x203C9D..0x203C9F
  }
}

// ===================================================================== 0x1E3B10
export function ipa1E3B10(mem, p) {
  const ah = u8(mem.u8(p + 0x53) + 1); // [WF] MAIN 0x1E3B17..0x1E3B1A
  mem.w8(p + 0x53, ah); // [WF] MAIN 0x1E3B1F
  if (mem.u8(p + 0x49) < 10) mem.w8(p + 0x53, ah & 7); // [WF] MAIN 0x1E3B22..0x1E3B2C (JNC: unsigned)
  const dx = mem.s16(p + 0x14); // [WF] MAIN 0x1E3B2F
  if (dx < 0x10 && dx >= 0 && mem.u8(p + 0x1c) & 2) { // [WF] MAIN 0x1E3B33..0x1E3B46
    const sel = (mem.u8(p + 0x3c) & 0x60) >> 5; // [WF] MAIN 0x1E3B48..0x1E3B55
    const mask = sel === 1 ? 0x7f : sel === 2 ? 0x3f : sel === 3 ? 0x1f : 0; // [WF] MAIN 0x1E3B58..0x1E3B89
    if (mask && !(mem.u8(p + 0x53) & mask)) mem.w16(p + 0x14, dx + 1); // [WF] MAIN 0x1E3B6B / 0x1E3B7A / 0x1E3B89
  }
  const bits = mem.u16(p + 0x3c);
  regulate1E39C0(mem, p + 0x49, p + 0x47, p + 0x48, mem.u8(p + 0x4a), mem.u8(p + 0x53), (bits & 0x180) >> 7); // [WF] MAIN 0x1E3B96..0x1E3BC4
  regulate1E39C0(mem, p + 0x4d, p + 0x4b, p + 0x4c, mem.u8(p + 0x4e), mem.u8(p + 0x53), (bits & 0x600) >> 9); // [WF] MAIN 0x1E3BC9..0x1E3BFB
  regulate1E39C0(mem, p + 0x51, p + 0x4f, p + 0x50, mem.u8(p + 0x52), mem.u8(p + 0x53), (bits & 0x1800) >> 11); // [WF] MAIN 0x1E3C00..0x1E3C32
}

// 0x1E39C0(c, s, b, v4, counter, level): ECX=c, ESI=s, EBX=b (byte pointers)
function regulate1E39C0(mem, c, s, b, v4, counter, level) {
  if (v4 !== 0) { // [WF] MAIN 0x1E39DA
    mem.w8(c, v4 + 0x80); // [WF] MAIN 0x1E39DE..0x1E39E2
    mem.w8(b, v4); // [WF] MAIN 0x1E39E4
    return;
  }
  if (level > 3) throw new Unported(0x1e39ee, "EAX/[ESP] undefined for level > 3");
  const [p2, p1] = [[4, 0x14], [8, 0x1c], [0x10, 0x28], [0x28, 0x80]][level]; // [WF] MAIN 0x1E3A00 / 0x1E3A0C / 0x1E3A19 / 0x1E3A29 (table 0x1E39B0)
  if (counter % p1 === 0) { // [WF] MAIN 0x1E3A37..0x1E3A49
    const B = mem.u8(b), C = mem.u8(c), S = mem.u8(s);
    const d = B === C && B === S ? sign(0x80 - B) : sign(C - B); // [WF] MAIN 0x1E3A4B..0x1E3A93
    mem.w8(b, B + d); // [WF] MAIN 0x1E3A98..0x1E3A9E
  }
  if (counter % p2 === 0) { // [WF] MAIN 0x1E3AA0..0x1E3AB3
    const d = sign(mem.u8(c) - mem.u8(s)); // [WF] MAIN 0x1E3AB5..0x1E3AD0
    if (d !== 0) { mem.w8(s, mem.u8(s) + d); return; } // [WF] MAIN 0x1E3AD4 / 0x1E3B01..0x1E3B04
    const d2 = sign(mem.u8(b) - mem.u8(c)); // [WF] MAIN 0x1E3AD9..0x1E3AF1
    mem.w8(s, mem.u8(s) + d2); // [WF] MAIN 0x1E3AF6
    mem.w8(c, mem.u8(c) + d2); // [WF] MAIN 0x1E3AF8
  }
}

// ===================================================================== 0x1E5E20
export function list1E5E20(mem, ctx, p) {
  const L = ctx.g.list;
  let n = L.count; // [WF] MAIN 0x1E5E22
  if (mem.u8(p + 0xb) & (mem.build?.id === "dd" ? 0x41 : 1)) return; // [WF] MAIN 0x1E5E2C (count stored back unchanged at 0x1E5EE0); DD 0x1E8C7C tests 0x41
  if (n >>> 0 >= 0x100) return; // [WF] MAIN 0x1E5E36 (EAX unchanged: undefined)
  if (!(mem.u8(p + 0x1c) & 0xe)) return; // [WF] MAIN 0x1E5E42
  if (mem.u16(p + 0x20) !== 0) return; // [WF] MAIN 0x1E5E4C..0x1E5E53
  L.flags[n] = 0; // [WF] MAIN 0x1E5E5A
  const armed = weaponClass1EE100(ctx, mem, p); // [WF] MAIN 0x1E5E62
  n = L.count; // [WF] MAIN 0x1E5E67
  if (armed & 0xffff) { // [WF] MAIN 0x1E5E70
    L.flags[n] |= 1; // [WF] MAIN 0x1E5E7C..0x1E5E85
    if (mem.u8(p + 0x46) !== 0) L.flags[n] |= 8; // [WF] MAIN 0x1E5E8B..0x1E5E96
  }
  if (mem.u8(p + 0x1d) & 0x10) L.flags[n] |= 0x20; // [WF] MAIN 0x1E5E9C..0x1E5EAB
  else if (mem.u8(p + 0x1c) & 2) L.flags[n] |= 0x10; // [WF] MAIN 0x1E5EB4..0x1E5EBA
  if (L.flags[n] !== 0) { // [WF] MAIN 0x1E5EC8
    L.links[n] = p - mem.g.x22013e; // [WF] MAIN 0x1E5ED2..0x1E5ED9
  }
  const eax = (4 * n) >>> 0; // [WF] MAIN 0x1E5EC1 LEA EAX,[ESI*4] (old count; drafts/ai2: EAX at return)
  if (L.flags[n] !== 0) n++; // [WF] MAIN 0x1E5ED8
  L.count = n; // [WF] MAIN 0x1E5EE0
  return eax;
}

// 0x1EE100: class byte of the held weapon, 0 when +0x44 does not reach the weapon area
function weaponClass1EE100(ctx, mem, p) {
  const w = mem.g.x22013e + mem.u16(p + 0x44); // [WF] MAIN 0x1EE106..0x1EE10A
  if (w >>> 0 < mem.g.x2296a0) return 0; // [WF] MAIN 0x1EE10F / 0x1EE0F7
  return ctx.exe.u8(ctx.exe.g.x20e6b6 + mem.u8(w + 0x19)); // [WF] MAIN 0x1EE116..0x1EE124
}
// 0x1EE3C0(ped, range): choose a usable carried item (chain +0x3A, next +0x1C)
// by type via the jump table 0x1EE370 (type - 1, 19 entries). An item is taken
// when the current rank BX <= its rank (CMP BX,n; JA skip), its +0x14 >= 0
// and range <= its limit (CMP SI,lim; JA skip, unsigned). Returns AX: the
// item's link, else the ped's +0x44 unless that thing's +0x14 < 0 (then 0).
const PICK_RULES = { // target -> [rank, range limit]  [WF] MAIN 0x1EE40E..0x1EE557
  0x1ee40e: [4, 0x500], 0x1ee43b: [5, 0x400], 0x1ee46b: [7, 0x700], 0x1ee49b: [8, 0x900],
  0x1ee4cb: [9, 0x1000], 0x1ee4fb: [6, 0x200], 0x1ee51f: [5, 0x1800], 0x1ee543: [1, 0x1400],
};
export function pickWeapon1EE3C0(mem, ctx, p, range) {
  let bx = 1, edx = 0; // [WF] MAIN 0x1EE3CB / 0x1EE3D4
  let ax = mem.u16(p + 0x3a); // [WF] MAIN 0x1EE3D0
  let guard = 0;
  while (ax !== 0) { // [WF] MAIN 0x1EE3DF
    if (++guard > 0x10000) throw new Unported(0x1ee3df, "item chain does not terminate");
    const t = mem.g.x22013e + ax; // [WF] MAIN 0x1EE3E8..0x1EE3ED
    const k = u8(mem.u8(t + 0x19) - 1); // [WF] MAIN 0x1EE3F2..0x1EE3F5
    const target = k <= 0x12 ? ctx.tables.tE3C0[k] : 0x1ee55e; // [WF] MAIN 0x1EE3F7..0x1EE406
    // DD 0x1F13CE..0x1F13ED: type 2 has rank 0 and range limit 0 (TEST BX,BX / TEST SI,SI; MOV BX,0)
    const rule = target === 0x1ee40e && ctx.data.build.id === "dd" ? [0, 0] : PICK_RULES[target]; // [WF] DD 0x1F1380 (= 0x1EE3C0)
    if (rule === undefined && target !== 0x1ee55e) throw new Unported(target, "0x1EE3C0 table target");
    if (rule && bx <= rule[0] && mem.s16(t + 0x14) >= 0 && (range & 0xffff) <= rule[1]) {
      bx = rule[0]; edx = t; // [WF] MAIN e.g. 0x1EE42E..0x1EE433
    }
    ax = mem.u16(t + 0x1c); // [WF] MAIN 0x1EE55E
  }
  if (edx !== 0) return u16(edx - mem.g.x22013e); // [WF] MAIN 0x1EE58B..0x1EE58D
  const w = mem.g.x22013e + mem.u16(p + 0x44); // [WF] MAIN 0x1EE56B..0x1EE571
  return mem.s16(w + 0x14) < 0 ? 0 : mem.u16(p + 0x44); // [WF] MAIN 0x1EE576..0x1EE583
}

// 0x1EE130
function weaponNegative1EE130(mem, p) {
  const w = mem.g.x22013e + mem.u16(p + 0x44); // [WF] MAIN 0x1EE136..0x1EE13A
  return w >>> 0 >= mem.g.x2296a0 && mem.s16(w + 0x14) < 0 ? 1 : 0; // [WF] MAIN 0x1EE13F..0x1EE14D
}

// ===================================================================== 0x1E5370
function mapTile(ctx, x, y, zLayer, at) {
  // [WF] MAIN 0x1E538F..0x1E53EE (same shape 0x1E3D73.., 0x1C6441..)
  const yr = irem(y, 0x6000); // IDIV remainder
  const yt = tdiv2(yr, 8);
  const xt = tdiv2(x & 0xff00, 8);
  const idx = (yt << 7) + xt;
  const ptr = ctx.map.columnPointer(idx, at); // dword [ [0x209388] + idx*4 ]
  return ctx.map.byte(ptr + zLayer, at);
}

// [WF] MAIN 0x1EA8A0(x, y, z) (drafts/missions): 1 if the tile class at layer z/128 is 6..9 or 11 (road).
function road1EA8A0(ctx, x, y, z) {
  const cls = ctx.col[mapTile(ctx, s16(x), s16(y), tdiv2(s16(z), 7), 0x1ea902)]; // [WF] MAIN 0x1EA8A1..0x1EA90F
  return (cls >= 6 && cls <= 9) || cls === 0xb ? 1 : 0; // [WF] MAIN 0x1EA912..0x1EA925
}
// [WF] MAIN 0x1EA470 / 0x1EA520 / 0x1EA5E0 / 0x1EA6A0 (drafts/missions): a driven car (+0x1C
// driver with speed > 0) heading `dir` in one of 6 cells along a line, in the z band of z.
function carOnLine(mem, cells, z, dir) {
  for (const cell of cells) {
    let ax = mem.u16(mem.g.x21813e + 2 * cell); // e.g. [WF] MAIN 0x1EA4A3
    while (ax !== 0) {
      const t = mem.g.x22013e + ax; // e.g. [WF] MAIN 0x1EA4B0..0x1EA4B5
      if (mem.u8(t + 0x18) === 2 && (mem.s16(t + 8) & 0xff00) === (s16(z) & 0xff00) && mem.u16(t + 0x1c) !== 0 &&
        mem.u8(t + 0x1a) === dir && mem.u8(mem.g.x22013e + mem.u16(t + 0x1c) + 0x54) > 0) return 1; // e.g. [WF] MAIN 0x1EA4BA..0x1EA4F6
      ax = mem.u16(t); // e.g. [WF] MAIN 0x1EA4FD
    }
  }
  return 0;
}
const cellOf = (x, y) => (((s16(x) >> 8) & 0x7f) | ((y & 0x7f00) >> 1)); // (y & 0x7F00) is non-negative after AND AH,0x7F
function cars1EA470(mem, x, y, z) { // [WF] MAIN 0x1EA476..0x1EA510: cells x-0x100 .. x+0x400, cars heading 0xC0
  return carOnLine(mem, [0, 1, 2, 3, 4, 5].map((k) => cellOf((x - 0x100 + 0x100 * k) | 0, y)), z, 0xc0);
}
function cars1EA520(mem, x, y, z) { // [WF] MAIN 0x1EA523..0x1EA5C8: x+0x100 down to x-0x400 (16-bit word), heading 0x40
  return carOnLine(mem, [0, 1, 2, 3, 4, 5].map((k) => cellOf(s16(x + 0x100 - 0x100 * k), y)), z, 0x40);
}
function cars1EA5E0(mem, x, y, z) { // [WF] MAIN 0x1EA5E3..0x1EA689: y+0x100 down to y-0x400 (16-bit word), heading 0
  return carOnLine(mem, [0, 1, 2, 3, 4, 5].map((k) => cellOf(x, s16(y + 0x100 - 0x100 * k))), z, 0);
}
function cars1EA6A0(mem, x, y, z) { // [WF] MAIN 0x1EA6A3..0x1EA73B: y-0x100 .. y+0x400, heading 0x80
  return carOnLine(mem, [0, 1, 2, 3, 4, 5].map((k) => cellOf(x, (y - 0x100 + 0x100 * k) | 0)), z, 0x80);
}
// [WF] MAIN 0x1EA760(x, y, z) (drafts/missions): traffic test by road tile class (table 0x1EA748).
function traffic1EA760(mem, ctx, x, y, z) {
  const cls = ctx.col[mapTile(ctx, s16(x), s16(y), tdiv2(s16(z) - 1, 7), 0x1ea7c9)]; // [WF] MAIN 0x1EA763..0x1EA7D6
  const k = (cls - 6) & 0xff; // [WF] MAIN 0x1EA7D9
  if (k > 5) return 0; // [WF] MAIN 0x1EA7DB..0x1EA7DD
  const t = ctx.exe.u16(0x1ea748 + 4 * k) + ctx.exe.u16(0x1ea74a + 4 * k) * 0x10000; // [WF] MAIN 0x1EA7E8
  switch (t) {
    case 0x1ea7f0: return cars1EA470(mem, x, y, z);
    case 0x1ea7ff: return cars1EA520(mem, x, y, z);
    case 0x1ea80e: return cars1EA5E0(mem, x, y, z);
    case 0x1ea81d: return cars1EA6A0(mem, x, y, z);
    case 0x1ea890: return 0;
    case 0x1ea82c: // [WF] MAIN 0x1EA82C..0x1EA885
      return cars1EA470(mem, x, y, z) || cars1EA520(mem, x, y, z) || cars1EA5E0(mem, x, y, z) || cars1EA6A0(mem, x, y, z) ? 1 : 0;
    default: throw new Unported(t, "0x1EA748 jump target");
  }
}

function terrain1E5370(mem, ctx, p) {
  const state = mem.u8(p + 0x19);
  if (state > 0x2c) return; // [WF] MAIN 0x1E5378
  const t = ctx.tables.t5370[state]; // [WF] MAIN 0x1E5387
  if (t === 0x1e5608) return;
  if (t !== 0x1e538f) throw new Unported(t, "0x1E5370 table");
  const x = mem.s16(p + 4), y = mem.s16(p + 6);
  const zl = tdiv2(mem.s16(p + 8) - 1, 7); // [WF] MAIN 0x1E53DA..0x1E53E9
  const cls = ctx.col[mapTile(ctx, x, y, zl, 0x1e53ee)]; // [WF] MAIN 0x1E53F0..0x1E53FD [0x214AF0]
  if (cls > 0x10) return; // [WF] MAIN 0x1E53FF
  const tc = ctx.tables.t5370cls[cls]; // [WF] MAIN 0x1E540F
  if (tc === 0x1e5608) return;
  if (tc === 0x1e5417) {
    if (mem.u8(p + 0xa) & 1) return; // [WF] MAIN 0x1E5417
    mem.w8(p + 0x19, 0x21); // [WF] MAIN 0x1E5421
    mem.w16(p + 0x14, 0xffff); // [WF] MAIN 0x1E5429
    mem.w16(p + 0xa, mem.u16(p + 0xa) | 0x108); // [WF] MAIN 0x1E5425..0x1E5435
    return;
  }
  if (tc === 0x1e543e) {
    if (mem.u16(p + 0x24) !== 0) return; // [WF] MAIN 0x1E543E
    if (mem.u16(p + 0xa) & 0x108) return; // [WF] MAIN 0x1E5449
    if (mem.u8(p + 0x19) === 0x27) return; // [WF] MAIN 0x1E5455
    // [WF] MAIN 0x1E545F..0x1E5605 (drafts/missions): a car is coming along this road
    // tile -> step aside (state 0x27) towards a non-road neighbour.
    if (!(traffic1EA760(mem, ctx, x, y, mem.s16(p + 8)) & 0xffff)) return; // [WF] MAIN 0x1E545F..0x1E5479
    const z1 = s16(mem.u16(p + 8) - 1); // [WF] MAIN 0x1E5490..0x1E5495 (DEC; CWDE)
    const road = (xx, yy) => road1EA8A0(ctx, xx, yy, z1);
    const X = mem.u16(p + 4), Y = mem.u16(p + 6);
    let d = 0; // [WF] MAIN 0x1E5483..0x1E5487
    const ex = (lo) => { // [WF] MAIN 0x1E548A..0x1E553B: probe x-0x100 / x+0x100 (order by the low byte of x)
      const a = lo ? [s16(X - 0x100), 0xc0, s16(X + 0x100), 0x40] : [s16(X + 0x100), 0x40, s16(X - 0x100), 0xc0];
      if (!road(a[0], y)) { d = a[1]; return true; }
      if (!road(a[2], y)) { d = a[3]; return true; }
      return false;
    };
    if (!ex((X & 0xff) < 0x80)) { // [WF] MAIN 0x1E548A JGE (low byte signed vs 0x80)
      if ((Y & 0xff) < 0x80) { // [WF] MAIN 0x1E554A..0x1E5554
        if (!road(x, s16(Y - 0x100))) d = 0x80; // [WF] MAIN 0x1E5556..0x1E5579 -> 0x1E55F4
        else road(x, s16(Y + 0x100)); // [WF] MAIN 0x1E557F..0x1E55A2 (both outcomes leave d = 0; pure probe)
      } else {
        if (!road(x, s16(Y + 0x100))) d = 0; // [WF] MAIN 0x1E55A7..0x1E55CA
        else if (!road(x, s16(Y - 0x100))) d = 0x80; // [WF] MAIN 0x1E55CF..0x1E55F4
      }
    }
    mem.w8(p + 0x19, 0x27); // [WF] MAIN 0x1E55F8
    mem.w8(p + 0x5b, mem.u8(p + 0x1a)); // [WF] MAIN 0x1E55FC..0x1E55FF
    mem.w8(p + 0x1a, d); // [WF] MAIN 0x1E5602..0x1E5605
    return;
  }
  throw new Unported(tc, "0x1E5370 class table");
}

// ===================================================================== handlers
// 0x1E5F90 (state 0)
function idle1E5F90(mem, ctx, p) {
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E5F98
  mem.w8(p + 0xa, mem.u8(p + 0xa) & 0xf7); // [WF] MAIN 0x1E5F95..0x1E5FA0
  frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E5FA3
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E5FAC..0x1E5FB4
}

// 0x1DD2C0: +0x10 = frames[+0x10].next ([0x209368], 8-byte records, +6)
function frame1DD2C0(mem, ctx, p) {
  if (!ctx.frames) throw new Unported(0x1dd2cb, "[0x209368] frame table not supplied");
  const f = mem.u16(p + 0x10) * 8; // [WF] MAIN 0x1DD2C7..0x1DD2D8
  mem.w16(p + 0x10, ctx.frames.getUint16(f + 6, true)); // [WF] MAIN 0x1DD2DA..0x1DD2DE
  return ctx.frames.getUint8(mem.u16(p + 0x10) * 8 + 5) & 1; // [WF] MAIN 0x1DD2E2..0x1DD2F4 (unused by callers here)
}

// 0x1E7FE0 (state 43): firing pose; leave it when an order arrives, when the
// frame flag is set, or when the held weapon's class byte (0x1EE0D0) is 0.
function fire1E7FE0(mem, ctx, p) {
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E7FE8
  mem.w8(p + 0xa, mem.u8(p + 0xa) & 0xf7); // [WF] MAIN 0x1E7FE5 / 0x1E7FEC / 0x1E7FF0
  const r = order1E4630(mem, ctx, p); // [WF] MAIN 0x1E7FF3 (ECX = EAX)
  if ((r & 0xffff) !== mem.u8(p + 0x19)) { // [WF] MAIN 0x1E7FFA..0x1E8009 (EDX = byte +0x19, EAX & 0xFFFF)
    mem.w8(p + 0x19, r); // [WF] MAIN 0x1E800B MOV [EBX+0x19],CL
    return;
  }
  if ((frame1DD2C0(mem, ctx, p) & 0xffff) === 0) { // [WF] MAIN 0x1E8011..0x1E801C
    if ((weaponFire1EE0D0(ctx, mem, p) & 0xffff) === 0) { // [WF] MAIN 0x1E801F..0x1E802A
      mem.w8(p + 0xa, mem.u8(p + 0xa) | 8); // [WF] MAIN 0x1E804C
      return;
    }
  }
  anim1D0D40(mem, ctx, p); // [WF] MAIN 0x1E802D
  stop1E4280(mem, p); // [WF] MAIN 0x1E8036
  ctx.g.g21215C = 1; // [WF] MAIN 0x1E803B..0x1E8043 word [0x21215C] = 1
}

// 0x1EE0D0: byte [0x20E71A + type of the held weapon], 0 without a weapon
function weaponFire1EE0D0(ctx, mem, p) {
  const w = mem.g.x22013e + mem.u16(p + 0x44); // [WF] MAIN 0x1EE0D4..0x1EE0DA
  if (w >>> 0 < mem.g.x2296a0) return 0; // [WF] MAIN 0x1EE0DF..0x1EE0E4 JC -> 0x1EE0F7
  // table byte read at its original address in MAIN's data object (ctx.data, set by step.js runPeds)
  return ctx.data.u8(ctx.data.g.x20e71a + mem.u8(w + 0x19)); // [WF] MAIN 0x1EE0E6..0x1EE0F4 (AH cleared)
}

// 0x1E4630: consume pending order bits in +0xC, return new state (AL)
export function order1E4630(mem, ctx, p) {
  const dx = mem.u16(p + 0xc); // [WF] MAIN 0x1E4635
  if (dx === 0) return mem.u8(p + 0x19); // [WF] MAIN 0x1E463C / 0x1E46F4
  mem.w16(p + 0xc, 0); // [WF] MAIN 0x1E4644
  const dl = dx & 0xff, dh = dx >> 8;
  const set8 = () => mem.w8(p + 0xa, mem.u8(p + 0xa) | 8);
  if (dl & 0x80) { set8(); return 0x15; } // [WF] MAIN 0x1E464A..0x1E4653
  if (dl & 0x08) { set8(); return 0x14; } // [WF] MAIN 0x1E465A..0x1E4665
  if (dl & 0x40) { set8(); return 0x12; } // [WF] MAIN 0x1E466F..0x1E467A
  if (dl & 0x01) { set8(); return 0x13; } // [WF] MAIN 0x1E4684..0x1E468F
  if (dl & 0x10) { set8(); return 0x11; } // [WF] MAIN 0x1E4699..0x1E46A4
  if (dh & 0x04) { // [WF] MAIN 0x1E46AE..0x1E46B1: persuadertron hit by the thing +0x16 (DD 0x1E74BE, same code)
    if (persuade1E42D0(mem, ctx, mem.g.x22013e + mem.u16(p + 0x16), p) & 0xffff) { // [WF] MAIN 0x1E46B3..0x1E46CB
      mem.w8(p + 0x58, 0x1e); // [WF] MAIN 0x1E46D0 (resume as a follower, state 30)
      mem.w8(p + 0xa, mem.u8(p + 0xa) | 8); // [WF] MAIN 0x1E46CD..0x1E46D7
      mem.w16(p + 0x20, mem.u16(p + 0x16)); // [WF] MAIN 0x1E46DB..0x1E46E1 (led by the persuader)
      sound1C4390(mem, ctx, 0xe, p); // [WF] MAIN 0x1E46DA..0x1E46E5 (0x1C4390(0xE, ped))
      return 0x2c; // [WF] MAIN 0x1E46EA (state 44)
    }
  }
  return mem.u8(p + 0x19); // [WF] MAIN 0x1E46F4
}

// 0x1C4390(id, thing): positional sound (objects.js playSound), from the ped code.
function sound1C4390(mem, ctx, id, p) {
  if (!ctx.outside) throw new Unported(0x1c4390, "0x1C4390 sound needs ctx.outside");
  playSound(mem.level, ctx, id, p - mem.base);
}

// 0x1E42D0(persuader, victim): 1 if the persuader's group can take the victim over.
// Strength = (followers led by the persuader's group, weighted by class) * (persuader's
// +0x3C bits 9..10 + 1) + 1; an agent victim resists with its own group's strength and
// needs >= 0x20, others need 1 / 2 / 4 / 8 for class bits 1 / 0x10 / 8 / 4. Groups of
// followers are (+0x20 link - 2) / 0x2E0 (unsigned DIV: no leader wraps to 0x590B21).
// DD 0x1E70C0: after the two group tests the victim is replaced by its leader when it has one.
export function persuade1E42D0(mem, ctx, a, v) {
  const end = ctx.g.pedEnd; // [WF] MAIN 0x1E42D7 EBP = [0x214B10] (stored back unchanged at every return)
  if (end === undefined) throw new Unported(0x1e42d7, "[0x214B10] not supplied");
  const aLink = (a - mem.g.x22013e) & 0xffff; // [WF] MAIN 0x1E42DD..0x1E42E6 [ESP+4] (word used)
  const lead = mem.u16(v + 0x20); // [WF] MAIN 0x1E42F0
  if (lead !== 0 && thingIndexGroup(mem, mem.g.x22013e + lead) === thingIndexGroup(mem, a)) return 0; // [WF] MAIN 0x1E42FB..0x1E4353
  if (thingIndexGroup(mem, v) === thingIndexGroup(mem, a)) return 0; // [WF] MAIN 0x1E4359..0x1E43A3
  if (ctx.data.build.id === "dd" && mem.u16(v + 0x20) !== 0) v = mem.g.x22013e + mem.u16(v + 0x20); // [WF] DD 0x1E719D..0x1E71B5
  const grp = (link) => Math.trunc((((link & 0xffff) - 2) >>> 0) / 0x2e0); // [WF] MAIN 0x1E43DE..0x1E43E7 (SUB EAX,2; XOR EDX,EDX; DIV)
  const mods = (t) => ((mem.u16(t + 0x3c) & 0x600) >> 9) + 1; // [WF] MAIN 0x1E449E..0x1E44B5 (AND AH,6; XOR AL,AL; SAR 9; INC)
  let ecx = 0, esi = 0;
  if (mem.u8(v + 0x1c) & 2) { // [WF] MAIN 0x1E43A9..0x1E43B1: an agent victim
    const vLink = (v - mem.g.x22013e) & 0xffff; // [WF] MAIN 0x1E43B7..0x1E43C1 [ESP+8]
    const w = (dh) => (dh & 2 ? 5 : dh & 4 ? 4 : dh & 8 ? 3 : dh & 0x10 ? 2 : dh & 1 ? 1 : 0); // [WF] MAIN 0x1E4405..0x1E4441 / 0x1E445E..0x1E448E
    for (let b = mem.g.x220140; (b >>> 0) < (end >>> 0); b += PED_STRIDE) { // [WF] MAIN 0x1E43BC..0x1E43C7 / 0x1E448F..0x1E4494
      if (mem.u8(b + 0xb) & 1) continue; // [WF] MAIN 0x1E43CD
      const g = grp(mem.u16(b + 0x20)); // [WF] MAIN 0x1E43D7..0x1E43E9
      if (g === grp(vLink)) esi = (esi + w(mem.u8(b + 0x1c))) | 0; // [WF] MAIN 0x1E43EB..0x1E4403
      else if (g === grp(aLink)) ecx = (ecx + w(mem.u8(b + 0x1c))) | 0; // [WF] MAIN 0x1E4444..0x1E445C
    }
    ecx = (Math.imul(ecx & 0xffff, mods(a)) + 1) & 0xffff; // [WF] MAIN 0x1E449A..0x1E44B6 / 0x1E44D8
    esi = (Math.imul(esi & 0xffff, mods(v)) + 1) & 0xffff; // [WF] MAIN 0x1E44B9..0x1E44D5 / 0x1E44D9
    return ecx >= 0x20 && ecx > esi ? 1 : 0; // [WF] MAIN 0x1E44DA..0x1E44ED (JB / JBE, 16-bit)
  }
  for (let b = mem.g.x220140; (b >>> 0) < (end >>> 0); b += PED_STRIDE) { // [WF] MAIN 0x1E4500..0x1E4507 / 0x1E4560..0x1E4565
    if (grp(mem.u16(b + 0x20)) !== grp(aLink) || mem.u8(b + 0xb) & 1) continue; // [WF] MAIN 0x1E4512..0x1E4537
    const al = mem.u8(b + 0x1c); // [WF] MAIN 0x1E4539
    ecx = (ecx + (al & 2 ? 5 : al & 4 ? 2 : al & 8 ? 2 : al & 0x11 ? 1 : 0)) | 0; // [WF] MAIN 0x1E453C..0x1E455F
  }
  ecx = (Math.imul(ecx & 0xffff, mods(a)) + 1) & 0xffff; // [WF] MAIN 0x1E4567..0x1E458D
  const dh = mem.u8(v + 0x1c); // [WF] MAIN 0x1E4586..0x1E458A
  if (dh & 1 && ecx >= 1) return 1; // [WF] MAIN 0x1E458E..0x1E4599
  if (mem.u8(v + 0x1c) & 0x10 && ecx >= 2) return 1; // [WF] MAIN 0x1E45AC..0x1E45BC
  if (mem.u8(v + 0x1c) & 8 && ecx >= 4) return 1; // [WF] MAIN 0x1E45CF..0x1E45DF
  if (mem.u8(v + 0x1c) & 4 && ecx >= 8) return 1; // [WF] MAIN 0x1E45F2..0x1E4602
  return 0; // [WF] MAIN 0x1E4615
}

// 0x1E4280: stop; state from +0x58
export function stop1E4280(mem, p) {
  const dl = mem.u8(p + 0x19), dh = mem.u8(p + 0x58); // [WF] MAIN 0x1E4284..0x1E4287
  if (dl === dh || dh === 0) { // [WF] MAIN 0x1E428A..0x1E4290
    if (mem.u16(p + 0x20) !== 0) mem.w8(p + 0x58, 0x1e); // [WF] MAIN 0x1E4292..0x1E4299
    else if (mem.u8(p + 0xb) & 0x10) mem.w8(p + 0x58, 0x1d); // [WF] MAIN 0x1E429F..0x1E42A5
    else if (mem.u16(p + 0x28) !== 0) mem.w8(p + 0x58, 1); // [WF] MAIN 0x1E42AB..0x1E42B2
    else mem.w8(p + 0x58, 0); // [WF] MAIN 0x1E42B8
  }
  mem.w8(p + 0x19, mem.u8(p + 0x58)); // [WF] MAIN 0x1E42BC..0x1E42BF
}

// 0x1E64B0 (state 7): get out of the vehicle linked at +0x24 (unlink from its
// occupant chain, step to (x+1, y+1, z), then stop). DD 0x1E9380 is the same
// code (thing base 0x2299BE, callees 0x1DFE00 / 0x1E7070).
export function leave1E64B0(mem, p) {
  const v = mem.u16(p + 0x24); // [WF] MAIN 0x1E64B6
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E64BA
  if (v === 0) { // [WF] MAIN 0x1E64BE..0x1E64C1
    mem.w8(p + 0x58, mem.u8(p + 0x19)); // [WF] MAIN 0x1E6571..0x1E6575
    stop1E4280(mem, p); // [WF] MAIN 0x1E6578
    return;
  }
  const car = mem.g.x22013e + v; // [WF] MAIN 0x1E64C7..0x1E64CD
  mem.w16(p + 0xc, 0); // [WF] MAIN 0x1E64D2
  const next = mem.u16(p + 0x22); // [WF] MAIN 0x1E64DE / 0x1E6505
  if (next !== 0) mem.w16(mem.g.x22013e + next + 0x24, v); // [WF] MAIN 0x1E64E4..0x1E64F7 / 0x1E650B..0x1E651E
  // Head of the occupant chain: +0x1C for a type-2 thing, else +0x22.
  mem.w16(car + (mem.u8(car + 0x18) === 2 ? 0x1c : 0x22), next); // [WF] MAIN 0x1E64D8..0x1E64FF / 0x1E6522..0x1E6526
  mem.w8(p + 0x55, mem.u8(p + 0x56)); // [WF] MAIN 0x1E652A..0x1E652D
  const z = mem.s16(p + 8); // [WF] MAIN 0x1E6530
  const y = s16(mem.u16(p + 6) + 1); // [WF] MAIN 0x1E6535..0x1E653A (INC; CWDE)
  const x = s16(mem.u16(p + 4) + 1); // [WF] MAIN 0x1E653C..0x1E654D
  mem.w16(p + 0x24, 0); // [WF] MAIN 0x1E6540
  mem.w16(p + 0x22, 0); // [WF] MAIN 0x1E6547
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E6552
  mem.w8(p + 0xa, mem.u8(p + 0xa) & 0xfe); // [WF] MAIN 0x1E654E..0x1E655A
  place1DD560(mem, p, x, y, z); // [WF] MAIN 0x1E655D
  stop1E4280(mem, p); // [WF] MAIN 0x1E6566
}

// 0x1E7DF0 (state 40): scan one row of a 5-wide window per pass for an agent
function wander1E7DF0(mem, ctx, p) {
  const dx = mem.s16(p + 0x42); // [WF] MAIN 0x1E7DF7
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E7DFB
  if (dx > 5 || dx < 0) mem.w16(p + 0x42, 0); // [WF] MAIN 0x1E7DFF..0x1E7E0A
  else mem.w16(p + 0x42, dx + 1); // [WF] MAIN 0x1E7E12..0x1E7E15
  for (let cx = 0; cx < 5; cx++) { // [WF] MAIN 0x1E7E1E / 0x1E7E79..0x1E7E7E
    const row = mem.s16(p + 0x42) + mem.s16(p + 0x30); // [WF] MAIN 0x1E7E20..0x1E7E2D
    const idx = cx + mem.s16(p + 0x2e) + (row << 7); // [WF] MAIN 0x1E7E2F..0x1E7E38
    let link = mem.u16(mem.g.x21813e + idx * 2); // [WF] MAIN 0x1E7E3A
    while (link !== 0) { // [WF] MAIN 0x1E7E42 / 0x1E7E74
      const t = mem.g.x22013e + link; // [WF] MAIN 0x1E7E47..0x1E7E4C
      if (mem.u8(t + 0x18) === 1 && mem.u8(t + 0x1c) & 2 && mem.u16(t + 8) === mem.u16(p + 0x32)) { // [WF] MAIN 0x1E7E4E..0x1E7E62
        stop1E4280(mem, p); // [WF] MAIN 0x1E7E65
        return;
      }
      link = mem.u16(t); // [WF] MAIN 0x1E7E71
    }
  }
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E7E80..0x1E7E89
}

// 0x1E6160 (states 2, 3): walk towards (+0x2E, +0x30)
function walk1E6160(mem, ctx, p) {
  const v = mem.u16(p + 0x24); // [WF] MAIN 0x1E6165
  if (v !== 0 && mem.u8(mem.g.x22013e + v + 0x18) === 2) { // [WF] MAIN 0x1E616C..0x1E617C
    const g = ctx.g;
    drive1EB140(mem, ctx, p, mem.g.x22013e + v); // [WF] MAIN 0x1E617E..0x1E6180
    place1DD560(mem, p, s16(g.g214B58), s16(g.g214B5A), s16(g.g214B5C)); // [WF] MAIN 0x1E6188..0x1E61A1
    return; // [WF] MAIN 0x1E61A9
  }
  heading1E3C40(mem, ctx, p); // [WF] MAIN 0x1E61AC
  if (step1E3CA0(mem, ctx, p) & 0xffff) // [WF] MAIN 0x1E61B5..0x1E61C0
    path1E47E0(mem, ctx, p, 0x1f4); // [WF] MAIN 0x1E61C2..0x1E61C8
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E61D1..0x1E61DA
  frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E61DD
}

// ======================================== vehicle driving ([WF] drafts/missions)
// Scratch globals 0x214B84/86/88 (target x/y/z) and 0x214B8A/8C/8E (probe
// z/y/x) live in ctx.g (loaded and stored back by step.js runPeds).
const abs1F17C0 = (v) => Math.abs(v | 0) | 0; // [WF] MAIN 0x1F17C0

// 0x1EA930(a, b): move the low byte of a towards b by at most 0x20 (a is MOVSX'd by callers).
function snap1EA930(a, b) {
  const eax = a | 0;
  const edx = ((eax & ~0xff00) - (b | 0)) | 0; // [WF] MAIN 0x1EA935..0x1EA93D (XOR DH,AH)
  const ebx = (eax - edx) | 0; // [WF] MAIN 0x1EA93F..0x1EA941
  const dx = s16(edx);
  if (dx < 0) return dx < -0x20 ? (eax + 0x20) | 0 : ebx; // [WF] MAIN 0x1EA943..0x1EA956
  if (dx > 0) return dx > 0x20 ? (eax - 0x20) | 0 : ebx; // [WF] MAIN 0x1EA957..0x1EA964
  return eax; // [WF] MAIN 0x1EA966
}

// 0x1EAC50(x, y, z, dir): is the tile one step ahead in an axis direction a
// road tile of the matching class (0: 8, 0x40: 7, 0x80: 9, 0xC0: 6)?
function road1EAC50(ctx, x, y, z, dir) {
  const zl = tdiv2(s16(z) - 1, 7); // [WF] MAIN 0x1EACD9..0x1EACEE (DEC; SAR/SBB 7)
  let cls, want;
  dir &= 0xff;
  if (dir === 0) { // [WF] MAIN 0x1EAC94..0x1EAD06
    cls = ctx.col[mapTile(ctx, s16(x), s16(y) + ctx.exe.i16(ctx.exe.g.x20ed90), zl, 0x1eacfe)]; want = 8;
  } else if (dir === 0x80) { // [WF] MAIN 0x1EAD23..0x1EAD98
    cls = ctx.col[mapTile(ctx, s16(x), s16(y) + ctx.exe.i16(ctx.exe.g.x20ee90), zl, 0x1ead8b)]; want = 9;
  } else if (dir === 0x40) { // [WF] MAIN 0x1EADB5..0x1EAE2A
    cls = ctx.col[mapTile(ctx, s16(x) + ctx.exe.i16(ctx.exe.g.x20ec10), s16(y), zl, 0x1eae1d)]; want = 7;
  } else if (dir === 0xc0) { // [WF] MAIN 0x1EAE47..0x1EAEBD
    cls = ctx.col[mapTile(ctx, s16(x) + ctx.exe.i16(ctx.exe.g.x20ed10), s16(y), zl, 0x1eaeb0)]; want = 6;
  } else return 0; // [WF] MAIN 0x1EAED6
  return cls === want ? 1 : 0; // [WF] MAIN 0x1EAD02 / 0x1EAD94 / 0x1EAE26 / 0x1EAEB9
}

// 0x1EAEF0(dir): next heading at a junction, probing from (0x214B8E, 0x214B8C, 0x214B8A).
function turn1EAEF0(ctx, dir) {
  const g = ctx.g, bl = dir & 0xff;
  const probe = (d) => road1EAC50(ctx, g.g214B8E, g.g214B8C, g.g214B8A, d & 0xff);
  if (bl === 0 || bl === 0x80) { // [WF] MAIN 0x1EAEF4..0x1EAEFF
    const ex = s16(g.g214B8E) >> 8, tx = s16(g.g214B84) >> 8; // [WF] MAIN 0x1EAF05..0x1EAF16
    if (ex !== tx) {
      const a = atan203B09(ctx.exe, s16(tx - ex), 0) & 0xff; // [WF] MAIN 0x1EAF1D..0x1EAF28 (args d, 0)
      if (probe(a)) return a; // [WF] MAIN 0x1EAF30..0x1EAF64
    }
  } else if (bl === 0xc0 || bl === 0x40) { // [WF] MAIN 0x1EB016..0x1EB01E
    const ey = s16(g.g214B8C) >> 8, ty = s16(g.g214B86) >> 8; // [WF] MAIN 0x1EB024..0x1EB035
    if (ey !== ty) {
      const a = atan203B09(ctx.exe, 0, s16(ty - ey)) & 0xff; // [WF] MAIN 0x1EB03C..0x1EB047 (args 0, d)
      if (probe(a)) return a; // [WF] MAIN 0x1EB04F..0x1EB085
    }
  } else return bl; // [WF] MAIN 0x1EB135..0x1EB137
  if (probe(bl)) return bl; // [WF] MAIN 0x1EAF65..0x1EAF91 / 0x1EB086..0x1EB0B8
  if (probe(bl - 0x40)) return (bl - 0x40) & 0xff; // [WF] MAIN 0x1EAF96..0x1EAFD2 / 0x1EB0B9..0x1EB0F5
  if (probe(bl + 0x40)) return (bl + 0x40) & 0xff; // [WF] MAIN 0x1EAFD3..0x1EB015 / 0x1EB0F6..0x1EB134
  return bl; // [WF] MAIN 0x1EB137
}

// 0x1EA970(): first car/ped thing in the probe cell at the probe height.
function probe1EA970(mem, ctx) {
  const g = ctx.g;
  const cx = s16(g.g214B8A);
  const idx = ((s16(g.g214B8E) >> 8) & 0x7f) | ((g.g214B8C & 0x7f00) >> 1); // [WF] MAIN 0x1EA971..0x1EA995
  let ax = mem.u16(mem.g.x21813e + 2 * idx); // [WF] MAIN 0x1EA997
  while (ax !== 0) { // [WF] MAIN 0x1EA99F / 0x1EA9E1
    const t = mem.g.x22013e + ax; // [WF] MAIN 0x1EA9A4..0x1EA9A9
    if (!(mem.u8(t + 0xb) & 1) && !(mem.u8(t + 0xa) & 1) && (mem.s16(t + 8) & 0xff00) === (cx & 0xff00)) { // [WF] MAIN 0x1EA9AE..0x1EA9CF
      const k = mem.u8(t + 0x18); // [WF] MAIN 0x1EA9D1
      if (k === 2 || k === 1) return t; // [WF] MAIN 0x1EA9D4..0x1EA9DC
    }
    ax = mem.u16(t); // [WF] MAIN 0x1EA9DE
  }
  return 0; // [WF] MAIN 0x1EA9E6
}

// 0x1EAA00(ped, car, n): follow the car ahead: speed = its driver's speed - n, or 0.
function follow1EAA00(mem, p, car, n) {
  const dx = mem.u16(car + 0x1c); // [WF] MAIN 0x1EAA09
  if (dx !== 0) { // [WF] MAIN 0x1EAA0D
    const bl = mem.u8(mem.g.x22013e + dx + 0x54); // [WF] MAIN 0x1EAA12..0x1EAA28
    if (bl > (n & 0xffff)) { mem.w8(p + 0x54, bl - n); return; } // [WF] MAIN 0x1EAA2B..0x1EAA37
  }
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1EAA3C
}
// 0x1EAA50(ped, n): speed -= n, or 0.
function slow1EAA50(mem, p, n) {
  const bl = mem.u8(p + 0x54); // [WF] MAIN 0x1EAA60
  if (bl > (n & 0xffff)) mem.w8(p + 0x54, bl - n); // [WF] MAIN 0x1EAA63..0x1EAA6B
  else mem.w8(p + 0x54, 0); // [WF] MAIN 0x1EAA70
}

// 0x1EAA80(car, ped, n): look n steps ahead along the road; adjust the driver's speed.
function ahead1EAA80(mem, ctx, car, p, n) {
  const g = ctx.g;
  n &= 0xffff;
  const d0 = mem.u8(car + 0x1a); // [WF] MAIN 0x1EAA93..0x1EAA9B
  let d = d0, si = -1, bx = 0; // [WF] MAIN 0x1EAA8E / 0x1EAA96
  const advance = () => {
    d = turn1EAEF0(ctx, d); // [WF] MAIN 0x1EAAA4..0x1EAAB7 / 0x1EAB7C..0x1EAB8F
    if (d !== d0 && si === -1) si = bx; // [WF] MAIN 0x1EAABA..0x1EAAC6 / 0x1EAB92..0x1EAB9E
    g.g214B8E = s16(g.g214B8E + ctx.exe.i16(ctx.exe.g.x20eb90 + 2 * d)); // [WF] MAIN 0x1EAAC8..0x1EAAE4
    g.g214B8C = s16(g.g214B8C + ctx.exe.i16(ctx.exe.g.x20ed90 + 2 * d)); // [WF] MAIN 0x1EAAEA..0x1EAB03
  };
  let blocked = false;
  for (; bx < n; bx = s16(bx + 1)) { // [WF] MAIN 0x1EAB67..0x1EAB74 (MOVSX BX vs zero-extended n)
    advance();
    if (bx >= 3) continue; // [WF] MAIN 0x1EAB09..0x1EAB0D
    const t = probe1EA970(mem, ctx); // [WF] MAIN 0x1EAB0F
    if (t === 0) continue; // [WF] MAIN 0x1EAB14..0x1EAB16
    if (mem.u8(t + 0x18) === 2) { // [WF] MAIN 0x1EAB18..0x1EAB1C
      if (bx < 1) mem.w8(p + 0x54, 0); // [WF] MAIN 0x1EAB1E..0x1EAB24
      else follow1EAA00(mem, p, t, 8); // [WF] MAIN 0x1EAB2A..0x1EAB2E
    } else {
      if (mem.u8(p + 0x1c) & 2) continue; // [WF] MAIN 0x1EAB40..0x1EAB44
      if (bx < 1) mem.w8(p + 0x54, 0); // [WF] MAIN 0x1EAB46..0x1EAB4C
      else slow1EAA50(mem, p, 0x10); // [WF] MAIN 0x1EAB52..0x1EAB55
    }
    si = 0x3e7; // [WF] MAIN 0x1EAB36 / 0x1EAB5D
    blocked = true;
    break;
  }
  if (blocked) for (; bx < n; ) { advance(); bx = s16(bx + 1); } // [WF] MAIN 0x1EAB7C..0x1EABEE (INC EBX at 0x1EABDB)
  if (si < n && si >= 0) { // [WF] MAIN 0x1EABF0..0x1EABFA
    slow1EAA50(mem, p, 8); // [WF] MAIN 0x1EABFC..0x1EABFF
    const half = mem.u8(p + 0x55) >> 1; // [WF] MAIN 0x1EAC04..0x1EAC10
    if (mem.u8(p + 0x54) < half) mem.w8(p + 0x54, half); // [WF] MAIN 0x1EAC12..0x1EAC1E
  } else if (si === -1) { // [WF] MAIN 0x1EAC23..0x1EAC29
    const bl = (mem.u8(p + 0x54) + 4) & 0xff; // [WF] MAIN 0x1EAC2B..0x1EAC34
    mem.w8(p + 0x54, bl);
    if (bl > mem.u8(p + 0x55)) mem.w8(p + 0x54, mem.u8(p + 0x55)); // [WF] MAIN 0x1EAC37..0x1EAC3B
  }
}

// 0x1EB140(ped, car): the driver ped moves its car one step.
function drive1EB140(mem, ctx, p, car) {
  const g = ctx.g;
  const st = mem.u8(car + 0x19); // [WF] MAIN 0x1EB14E
  if (st === 5 || st === 6) { // [WF] MAIN 0x1EB151..0x1EB159
    const edi = abs1F17C0((mem.s16(p + 0x2e) >> 8) - (s16(g.g214B58) >> 8)); // [WF] MAIN 0x1EB15F..0x1EB178
    const esp0 = abs1F17C0((mem.s16(p + 0x30) >> 8) - (s16(g.g214B5A) >> 8)); // [WF] MAIN 0x1EB17A..0x1EB196
    let ax;
    if (s16(edi) > s16(esp0)) { // [WF] MAIN 0x1EB19D..0x1EB1A1 (CMP DI,[ESP] JLE)
      mem.w8(car + 0x29, atan203B09(ctx.exe, s16(mem.u16(p + 0x2e) - g.g214B58), 0)); // [WF] MAIN 0x1EB1A3..0x1EB1BC
      g.g214B5A = s16(snap1EA930(s16(g.g214B5A), 0x80)); // [WF] MAIN 0x1EB1BF..0x1EB1D4
      ax = edi & 0xffff; // [WF] MAIN 0x1EB1DA
    } else {
      mem.w8(car + 0x29, atan203B09(ctx.exe, 0, s16(mem.u16(p + 0x30) - g.g214B5A))); // [WF] MAIN 0x1EB1DE..0x1EB1F7
      g.g214B58 = s16(snap1EA930(s16(g.g214B58), 0x80)); // [WF] MAIN 0x1EB1FA..0x1EB20F
      ax = esp0 & 0xffff; // [WF] MAIN 0x1EB215
    }
    if (ax === 0) mem.w8(p + 0x54, 0); // [WF] MAIN 0x1EB218..0x1EB231 (JC / TEST AX,AX)
    else if (ax <= 2) { // [WF] MAIN 0x1EB21E..0x1EB222 (JBE)
      const al = (mem.u8(p + 0x54) - 0xc) & 0xff; // [WF] MAIN 0x1EB237..0x1EB23C
      mem.w8(p + 0x54, al < 0xc ? 0xc : al); // [WF] MAIN 0x1EB23F..0x1EB243 (JNC unsigned)
    } else if (ax === 3) mem.w8(p + 0x54, mem.u8(p + 0x55) >> 1); // [WF] MAIN 0x1EB249..0x1EB257
    else { // [WF] MAIN 0x1EB25C..0x1EB26C
      const dl = (mem.u8(p + 0x54) + 4) & 0xff;
      mem.w8(p + 0x54, dl > mem.u8(p + 0x55) ? mem.u8(p + 0x55) : dl);
    }
    if (mem.s16(p + 0x2e) >> 8 === s16(g.g214B58) >> 8 && mem.s16(p + 0x30) >> 8 === s16(g.g214B5A) >> 8) // [WF] MAIN 0x1EB26F..0x1EB297
      stop1E4280(mem, p); // [WF] MAIN 0x1EB299
    move1DD3C0(ctx, mem.u8(p + 0x54), mem.u8(car + 0x29)); // [WF] MAIN 0x1EB2A2..0x1EB2B8
    place1DD560(mem, car, s16(g.g214B58), s16(g.g214B5A), mem.s16(car + 8)); // [WF] MAIN 0x1EB2C0..0x1EB2C4 -> 0x1EB4E3..0x1EB4F5
    return;
  }
  g.g214B8E = g.g214B58; g.g214B8C = g.g214B5A; g.g214B8A = g.g214B5C; // [WF] MAIN 0x1EB2C9..0x1EB2E7
  g.g214B84 = mem.s16(p + 0x2e); g.g214B86 = mem.s16(p + 0x30); g.g214B88 = mem.s16(p + 0x32); // [WF] MAIN 0x1EB2ED..0x1EB309
  ahead1EAA80(mem, ctx, car, p, 6); // [WF] MAIN 0x1EB2F1..0x1EB30F
  const al = mem.u8(car + 0x1a); // [WF] MAIN 0x1EB314
  if (al === 0) g.g214B58 = s16(snap1EA930(s16(g.g214B58), 0xc0)); // [WF] MAIN 0x1EB330..0x1EB332 / 0x1EB36D..0x1EB386
  else if (al === 0x40) g.g214B5A = s16(snap1EA930(s16(g.g214B5A), 0x40)); // [WF] MAIN 0x1EB31E / 0x1EB353..0x1EB365
  else if (al === 0x80) g.g214B58 = s16(snap1EA930(s16(g.g214B58), 0x40)); // [WF] MAIN 0x1EB328 / 0x1EB374..0x1EB386
  else if (al === 0xc0) g.g214B5A = s16(snap1EA930(s16(g.g214B5A), 0xc0)); // [WF] MAIN 0x1EB32A..0x1EB34B
  if (mem.s16(p + 0x34) >> 8 !== s16(g.g214B58) >> 8 || mem.s16(p + 0x36) >> 8 !== s16(g.g214B5A) >> 8) { // [WF] MAIN 0x1EB38C..0x1EB3B4 (EBX = driver; drafts/ai3: was car)
    g.g214B8E = g.g214B58; g.g214B8C = g.g214B5A; g.g214B8A = g.g214B5C; // [WF] MAIN 0x1EB3B6..0x1EB3D4
    mem.w8(car + 0x1a, turn1EAEF0(ctx, mem.u8(car + 0x1a))); // [WF] MAIN 0x1EB3DA..0x1EB3E5
    mem.w16(p + 0x34, g.g214B58); // [WF] MAIN 0x1EB3E8..0x1EB3EE (EBX = driver's last turn cell; drafts/ai3: the car + 0x34 write hit the next car's +0xA)
    mem.w16(p + 0x36, g.g214B5A); // [WF] MAIN 0x1EB3F2..0x1EB3FB (EBX)
  }
  if (!(mem.u8(p + 0x1c) & 2) && mem.u8(car + 0xd) & 2) { // [WF] MAIN 0x1EB3FF..0x1EB409
    mem.w8(p + 0x54, 0); // [WF] MAIN 0x1EB40B
    mem.w8(car + 0xd, mem.u8(car + 0xd) & 0xfd); // [WF] MAIN 0x1EB40F
  }
  if (s16(g.g214B58) >> 8 === mem.s16(p + 0x2e) >> 8 && s16(g.g214B5A) >> 8 === mem.s16(p + 0x30) >> 8) { // [WF] MAIN 0x1EB413..0x1EB443
    const zl = tdiv2(s16(g.g214B5C) - 1, 7); // [WF] MAIN 0x1EB480..0x1EB49B
    if (ctx.col[mapTile(ctx, s16(g.g214B58), s16(g.g214B5A), zl, 0x1eb4a2)] !== 0) stop1E4280(mem, p); // [WF] MAIN 0x1EB445..0x1EB4B0
  }
  const ch = mem.u8(p + 0x54); // [WF] MAIN 0x1EB4B8
  if (ch === 0) return; // [WF] MAIN 0x1EB4BB..0x1EB4BD (JBE)
  move1DD3C0(ctx, ch, mem.u8(car + 0x1a)); // [WF] MAIN 0x1EB4BF..0x1EB4D4
  place1DD560(mem, car, s16(g.g214B58), s16(g.g214B5A), s16(g.g214B5C)); // [WF] MAIN 0x1EB4DC..0x1EB4F5
}

// 0x1E61F0 (state 5, drafts/missions): follow the thing +0x2C (target = its position).
function follow1E61F0(mem, ctx, p) {
  const g = ctx.g;
  const t = mem.g.x22013e + mem.u16(p + 0x2c); // [WF] MAIN 0x1E61F7..0x1E61FD
  if (mem.u8(t + 0xb) & 1) { mem.w8(p + 0x58, mem.u8(p + 0x19)); stop1E4280(mem, p); return; } // [WF] MAIN 0x1E6202..0x1E6214
  if (mem.u16(p + 0x20) !== 0 && mem.u8(p + 0x58) === 6 && mem.u16(mem.g.x22013e + mem.u16(p + 0x20) + 0x24) === 0) { // [WF] MAIN 0x1E6219..0x1E6237
    mem.w8(p + 0x58, mem.u8(p + 0x19)); stop1E4280(mem, p); return; // [WF] MAIN 0x1E6239..0x1E624B
  }
  mem.w16(p + 0x2e, mem.u16(t + 4)); mem.w16(p + 0x30, mem.u16(t + 6)); mem.w16(p + 0x32, mem.u16(t + 8)); // [WF] MAIN 0x1E624C..0x1E6260
  if (mem.u8(t + 0x18) === 2) { // [WF] MAIN 0x1E6264..0x1E6268
    const d = max1DD390(s16(mem.u16(p + 0x2e) - g.g214B58), s16(mem.u16(p + 0x30) - g.g214B5A)); // [WF] MAIN 0x1E626A..0x1E6288 (dx, dy)
    if ((d & 0xffff) < 0x80) { stop1E4280(mem, p); return; } // [WF] MAIN 0x1E6290..0x1E6297 (JNC)
  }
  const v = mem.u16(p + 0x24); // [WF] MAIN 0x1E62A3
  if (v !== 0 && mem.u8(mem.g.x22013e + v + 0x18) === 2) { // [WF] MAIN 0x1E62A8..0x1E62B9
    drive1EB140(mem, ctx, p, mem.g.x22013e + v); // [WF] MAIN 0x1E62BB..0x1E62BD
    place1DD560(mem, p, s16(g.g214B58), s16(g.g214B5A), s16(g.g214B5C)); // [WF] MAIN 0x1E62C5..0x1E62DE
    return;
  }
  heading1E3C40(mem, ctx, p); // [WF] MAIN 0x1E62EA
  if (step1E3CA0(mem, ctx, p) & 0xffff) path1E47E0(mem, ctx, p, 0x1f4); // [WF] MAIN 0x1E62F3..0x1E6307
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E630F..0x1E6319
  frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E631C
}

// 0x1E6330 (state 6, drafts/missions): board the vehicle +0x2C when within 0x80 (xy, z);
// otherwise go back to following it (state 5, resume state 6).
function board1E6330(mem, ctx, p) {
  const fail = () => { mem.w8(p + 0x58, mem.u8(p + 0x19)); stop1E4280(mem, p); }; // [WF] MAIN 0x1E649D..0x1E64A4
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E633B
  const lead = mem.u16(p + 0x20); // [WF] MAIN 0x1E6337
  if (lead !== 0 && mem.u16(mem.g.x22013e + lead + 0x24) === 0) return fail(); // [WF] MAIN 0x1E633F..0x1E6354
  if (mem.u16(p + 0x24) !== 0) return fail(); // [WF] MAIN 0x1E635A..0x1E635F
  const t = mem.g.x22013e + mem.u16(p + 0x2c); // [WF] MAIN 0x1E6365..0x1E636B
  const d = max1DD390(s16(mem.u16(t + 4) - mem.u16(p + 4)), s16(mem.u16(t + 6) - mem.u16(p + 6))); // [WF] MAIN 0x1E6371..0x1E6389
  if ((d & 0xffff) >= 0x80 || Math.abs((mem.s16(p + 8) - mem.s16(t + 8)) | 0) > 0x80) { // [WF] MAIN 0x1E6391..0x1E63AF (JNC; 0x1F17C0; JLE)
    mem.w8(p + 0x19, 5); mem.w8(p + 0x58, 6); return; // [WF] MAIN 0x1E63B1..0x1E63B5
  }
  if (mem.u8(t + 0xb) & 1) return fail(); // [WF] MAIN 0x1E63BD..0x1E63C1
  mem.w16(p + 0xc, 0); // [WF] MAIN 0x1E63C7
  const self = (p - mem.g.x22013e) & 0xffff;
  let ax = mem.u16(t + 0x1c); // [WF] MAIN 0x1E63CD
  if (ax !== 0) { // [WF] MAIN 0x1E63D1..0x1E63D4: append behind the last occupant (chain +0x22)
    let ebx = 0;
    while (ax !== 0) { ebx = mem.g.x22013e + ax; ax = mem.u16(ebx + 0x22); } // [WF] MAIN 0x1E63D6..0x1E63EA
    mem.w16(p + 0x24, ebx - mem.g.x22013e); // [WF] MAIN 0x1E63EC..0x1E63F3
    mem.w16(ebx + 0x22, self); // [WF] MAIN 0x1E63F7..0x1E63FE
    mem.w16(p + 0x22, 0); // [WF] MAIN 0x1E6402
    mem.w8(p + 0x19, 8); mem.w8(p + 0xa, mem.u8(p + 0xa) | 8); // [WF] MAIN 0x1E6408..0x1E6412
  } else { // [WF] MAIN 0x1E6417..0x1E6461: becomes the driver
    mem.w16(p + 0x24, t - mem.g.x22013e); // [WF] MAIN 0x1E6417..0x1E641E
    mem.w16(p + 0x22, 0); // [WF] MAIN 0x1E6424
    mem.w16(t + 0x1c, self); // [WF] MAIN 0x1E642F
    mem.w16(p + 0x22, 0); // [WF] MAIN 0x1E6433
    const dl = mem.u8(t + 0x19); // [WF] MAIN 0x1E6439
    // DD 0x1E9200 tests the vehicle's +0x20 link instead of its state 9/10 ([WF] DD 0x1E9309..0x1E930E)
    if (ctx.data.build.id === "dd" ? mem.u16(t + 0x20) !== 0 : dl === 9 || dl === 0xa) { mem.w8(p + 0x19, 8); mem.w8(p + 0xa, mem.u8(p + 0xa) | 8); } // [WF] MAIN 0x1E643C..0x1E6450
    else { mem.w8(p + 0x55, mem.u8(t + 0x28)); stop1E4280(mem, p); } // [WF] MAIN 0x1E6455..0x1E645C
  }
  mem.w8(p + 0xa, mem.u8(p + 0xa) | 1); // [WF] MAIN 0x1E6464..0x1E646E
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E6467
  mem.w16(p + 0x34, mem.u16(t + 4)); mem.w16(p + 0x36, mem.u16(t + 6)); // [WF] MAIN 0x1E6471..0x1E647D
  place1DD560(mem, p, mem.s16(t + 4), mem.s16(t + 6), mem.s16(p + 8)); // [WF] MAIN 0x1E6481..0x1E6491
}

// 0x1E6ED0 (state 21, drafts/missions): knocked down by a blast: state 0x16, speed 0x8C
// along the hit direction +0x5B, health loss by armour class (+0x3C bits 5..6, none
// when +0x1D & 0x10), then the state-22 handler 0x1E6DF0.
function blown1E6ED0(mem, ctx, p) {
  mem.w8(p + 0x19, 0x16); // [WF] MAIN 0x1E6ED5
  mem.w8(p + 0x54, 0x8c); // [WF] MAIN 0x1E6EDC
  mem.w8(p + 0x1a, mem.u8(p + 0x5b)); // [WF] MAIN 0x1E6ED9..0x1E6EE0
  let dx = 0; // [WF] MAIN 0x1E6EE6
  if (!(mem.u8(p + 0x1d) & 0x10)) dx = (mem.u8(p + 0x3c) & 0x60) >> 5; // [WF] MAIN 0x1E6EE9..0x1E6EFD
  if (dx < 2) mem.w16(p + 0x14, 0xffff); // [WF] MAIN 0x1E6F00..0x1E6F10
  // DD 0x1E9D70 (same code otherwise) takes more: 0xC / 8 instead of 8 / 4 ([WF] DD 0x1E9DB8 / 0x1E9DBF)
  else if (dx === 2) mem.w16(p + 0x14, mem.u16(p + 0x14) - (ctx.data.build.id === "dd" ? 0xc : 8)); // [WF] MAIN 0x1E6F18
  else if (dx === 3) mem.w16(p + 0x14, mem.u16(p + 0x14) - (ctx.data.build.id === "dd" ? 8 : 4)); // [WF] MAIN 0x1E6F1F
  knock1E6DF0(mem, ctx, p); // [WF] MAIN 0x1E6F24..0x1E6F25
}

// 0x1E7E90 (state 41, drafts/missions): wait at a stop for a bus/train car (type 2,
// state 9/10) in the cell ahead whose leading car has no driver or a driver in state
// 0x2A: then target it (+0x2C, resume state 6). Gives up (turns round) when +0x42 runs out.
function await1E7E90(mem, ctx, p) {
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E7E96
  const d = mem.u8(p + 0x1a); // [WF] MAIN 0x1E7E9C
  const y = (mem.s16(p + 6) + ctx.exe.i16(ctx.exe.g.x20ed90 + 2 * d)) | 0; // [WF] MAIN 0x1E7E9F..0x1E7EBF
  const x = (mem.s16(p + 4) + ctx.exe.i16(ctx.exe.g.x20eb90 + 2 * d)) | 0; // [WF] MAIN 0x1E7EAB..0x1E7EC5
  let ax = mem.u16(mem.g.x21813e + 2 * (((x >> 8) & 0x7f) | ((y & 0x7f00) >> 1))); // [WF] MAIN 0x1E7EC7..0x1E7ED7
  // DD 0x1EAD70 tests [EBX + 0x20] instead of the car's state 9/10 ([WF] DD 0x1EADDD), with EBX
  // not set before the first match: it is the caller's EBX, the ped itself (0x1EB010 loop
  // register), and the head car of the last match afterwards ([WF] DD 0x1EADE8..0x1EADF4).
  let ebxDD = p;
  while (ax !== 0) { // [WF] MAIN 0x1E7EDF / 0x1E7F5C
    const t = mem.g.x22013e + ax; // [WF] MAIN 0x1E7EE8..0x1E7EED
    const st = mem.u8(t + 0x19);
    if (mem.u8(t + 0x18) === 2 && (ctx.data.build.id === "dd" ? mem.u16(ebxDD + 0x20) !== 0 : st === 9 || st === 0xa)) { // [WF] MAIN 0x1E7EF3..0x1E7F04
      let head = t; // [WF] MAIN 0x1E7F0A
      for (let dx = mem.u16(t + 0x20); dx !== 0; dx = mem.u16(head + 0x20)) head = mem.g.x22013e + dx; // [WF] MAIN 0x1E7F06..0x1E7F22
      ebxDD = head; // [WF] DD 0x1EADE8..0x1EADFA
      const cx = mem.u16(head + 0x1c); // [WF] MAIN 0x1E7F26
      if (cx === 0 || mem.u8(mem.g.x22013e + cx + 0x19) === 0x2a) { // [WF] MAIN 0x1E7F30..0x1E7F46
        mem.w8(p + 0x58, 6); // [WF] MAIN 0x1E7F48
        mem.w16(p + 0x2c, t - mem.g.x22013e); // [WF] MAIN 0x1E7F24..0x1E7F4D
        stop1E4280(mem, p); // [WF] MAIN 0x1E7F51
      }
    }
    ax = mem.u16(t); // [WF] MAIN 0x1E7F59 (no break: the scan continues)
  }
  const old = mem.u16(p + 0x42); // [WF] MAIN 0x1E7F61
  mem.w16(p + 0x42, old - 1); // [WF] MAIN 0x1E7F65..0x1E7F68
  if (old === 0) { mem.w8(p + 0x1a, mem.u8(p + 0x1a) + 0x80); stop1E4280(mem, p); } // [WF] MAIN 0x1E7F6C..0x1E7F7B
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E7F83..0x1E7F8C
}

// 0x1E6590 (state 8, drafts/missions): riding in the vehicle chain +0x24.
function ride1E6590(mem, ctx, p) {
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E6598
  let ebx = mem.g.x22013e + mem.u16(p + 0x24); // [WF] MAIN 0x1E659C..0x1E65A8
  mem.w16(p + 0xc, 0); // [WF] MAIN 0x1E65A2
  const edi = ebx; // [WF] MAIN 0x1E65B2
  const lead = mem.u16(p + 0x20); // [WF] MAIN 0x1E65AE
  if (lead !== 0 && mem.u16(mem.g.x22013e + lead + 0x24) === 0) { // [WF] MAIN 0x1E65B4..0x1E65CC: the leader got out
    const zl = tdiv2(mem.s16(p + 8), 7); // [WF] MAIN 0x1E6615..0x1E6625
    const tile = ctx.map.byte(ctx.map.columnPointer((tdiv2(irem(mem.s16(p + 6), 0x6000), 8) << 7) + tdiv2(mem.s16(p + 4) & 0xff00, 8), 0x1e6628) + zl, 0x1e662b); // [WF] MAIN 0x1E65CE..0x1E6628 (raw tile byte)
    if (tile !== 2) { // [WF] MAIN 0x1E662B..0x1E662E
      mem.w8(p + 0x19, 7); mem.w8(p + 0x58, 0x1e); mem.w8(p + 0xa, mem.u8(p + 0xa) & 0xf7); return; // [WF] MAIN 0x1E6630..0x1E663E
    }
  }
  const st = mem.u8(edi + 0x19);
  // DD 0x1E9460 tests the vehicle's +0x20 link instead of its state 9/10 ([WF] DD 0x1E9520 / 0x1E95A2)
  const train = ctx.data.build.id === "dd" ? mem.u16(edi + 0x20) !== 0 : st === 9 || st === 0xa;
  if (mem.u8(edi + 0x18) === 2 && train) { // [WF] MAIN 0x1E6646..0x1E6659
    if (mem.u16(p + 0x34) !== mem.u16(ebx + 4) || mem.u16(p + 0x36) !== mem.u16(ebx + 6)) { // [WF] MAIN 0x1E665F..0x1E6671
      let ax = mem.u16(ebx + 0x20); // [WF] MAIN 0x1E6673
      if (ax === 0) throw new Unported(0x1e6690, "0x1E6590 reads [ECX+0x1C] with ECX not set in this function");
      let ecx = 0;
      while (ax !== 0) { ecx = mem.g.x22013e + ax; ax = mem.u16(ecx + 0x20); } // [WF] MAIN 0x1E667C..0x1E668E
      const drv = mem.u16(ecx + 0x1c); // [WF] MAIN 0x1E6690
      if (drv !== 0) {
        const dh = mem.u8(mem.g.x22013e + drv + 0x54); // [WF] MAIN 0x1E6697..0x1E66A2
        if (dh === 0) { // [WF] MAIN 0x1E66A5..0x1E66A7: the train stopped -> get off
          const bl = mem.u8(ecx + 0x1a); // [WF] MAIN 0x1E66A9
          mem.w8(p + 0x1a, bl === 0 || bl === 0x80 ? 0x40 : dh); // [WF] MAIN 0x1E66AC..0x1E66BB
          mem.w8(p + 0x58, 7); stop1E4280(mem, p); return; // [WF] MAIN 0x1E66BE..0x1E66C3
        }
      }
    }
  }
  if (mem.u8(edi + 0x18) === 2 && !train) { // [WF] MAIN 0x1E66D0..0x1E66E1: an ordinary car -> drive
    mem.w8(p + 0x55, mem.u8(ebx + 0x28)); // [WF] MAIN 0x1E66E3..0x1E66E9
    mem.w8(p + 0xa, mem.u8(p + 0xa) & 0xf7); // [WF] MAIN 0x1E66E6..0x1E66F2
    mem.w8(p + 0x58, mem.u8(p + 0x19)); stop1E4280(mem, p); return; // [WF] MAIN 0x1E66EF..0x1E66F9
  }
  let ax = mem.u16(p + 0x24); // [WF] MAIN 0x1E6706: find the vehicle along the +0x24 chain
  // A cyclic chain without a vehicle never ends in the original either ([PROVEN] game/traces/hang48p-c32:
  // the original stops at DD 0x1E95ED after pass 379, the port is exact up to pass 378, whose state holds
  // the cycle). Past 0x10000 steps (more things than exist) the port reports it instead of freezing.
  for (let steps = 0; ax !== 0; steps++) { // [WF] MAIN 0x1E670A / 0x1E6724
    if (steps > 0x10000) throw new OriginalHang(0x1e6724, "cyclic +0x24 chain without a vehicle (the original loops forever here)");
    ebx = mem.g.x22013e + ax; // [WF] MAIN 0x1E670F..0x1E6714
    if (mem.u8(ebx + 0x18) === 2) break; // [WF] MAIN 0x1E671A..0x1E671E
    ax = mem.u16(ebx + 0x24); // [WF] MAIN 0x1E6720
  }
  place1DD560(mem, p, mem.s16(ebx + 4), mem.s16(ebx + 6), mem.s16(ebx + 8)); // [WF] MAIN 0x1E6729..0x1E6739
}

// 0x1E6D10 (state 20, drafts/missions): set on fire. Health loss by armour class
// (table 0x1E6CF4: class 0 -> -1, 1/2/3 -> -8/-4/-2); burn 0x28 passes if that killed,
// else 2; state 23 and the first burning pass.
function ignite1E6D10(mem, ctx, p) {
  let dx = 0; // [WF] MAIN 0x1E6D19
  if (!(mem.u8(p + 0x1d) & 0x10)) dx = (mem.u8(p + 0x3c) & 0x60) >> 5; // [WF] MAIN 0x1E6D1C..0x1E6D30
  const t = ctx.exe.u16(0x1e6cf4 + 4 * dx) + ctx.exe.u16(0x1e6cf6 + 4 * dx) * 0x10000; // [WF] MAIN 0x1E6D43 (dx <= 3 always)
  const loss = { 0x1e6d67: 8, 0x1e6d8d: 4, 0x1e6db3: 2 }[t];
  if (t === 0x1e6d4b) { mem.w16(p + 0x14, 0xffff); mem.w16(p + 0x42, 0x28); } // [WF] MAIN 0x1E6D4B..0x1E6D51
  else if (loss !== undefined) { // [WF] MAIN 0x1E6D67..0x1E6DD9
    const v = s16(mem.u16(p + 0x14) - loss);
    mem.w16(p + 0x14, v);
    mem.w16(p + 0x42, v < 0 ? 0x28 : 2);
  } else throw new Unported(t, "0x1E6CF4 jump target");
  mem.w8(p + 0x19, 0x17); // e.g. [WF] MAIN 0x1E6D58
  burn1E6C40(mem, ctx, p); // e.g. [WF] MAIN 0x1E6D5C
}
// 0x1E6C40 (state 23, drafts/missions): burning: stagger randomly for +0x42 passes,
// then die (state 0x19) or recover.
function burn1E6C40(mem, ctx, p) {
  mem.w8(p + 0xb, mem.u8(p + 0xb) | 2); // [WF] MAIN 0x1E6C45
  const ax = mem.s16(p + 0x42); // [WF] MAIN 0x1E6C49
  mem.w16(p + 0x42, ax - 1); // [WF] MAIN 0x1E6C4D..0x1E6C50
  if (ax < 0) { // [WF] MAIN 0x1E6C54..0x1E6C57
    if (mem.s16(p + 0x14) < 0) { mem.w8(p + 0x19, 0x19); return; } // [WF] MAIN 0x1E6C59..0x1E6C60
    mem.w16(p + 0xa, mem.u16(p + 0xa) & 0xfdf7); // [WF] MAIN 0x1E6C66..0x1E6C71
    stop1E4280(mem, p); return; // [WF] MAIN 0x1E6C75
  }
  const r = random1C4E50(mem, 0xf); // [WF] MAIN 0x1E6C7F..0x1E6C81
  mem.w8(p + 0x1a, mem.u8(p + 0x1a) + ((r - 7) & 0xff)); // [WF] MAIN 0x1E6C86..0x1E6C98
  const b = mem.u8(p + 0x49) + 6; // [WF] MAIN 0x1E6C8F..0x1E6C95
  mem.w8(p + 0x49, b > 0xff ? 0xff : b); // [WF] MAIN 0x1E6C9B..0x1E6CA7
  mem.w8(p + 0x54, speed1E41B0(mem, ctx, p, mem.u8(p + 0x55))); // [WF] MAIN 0x1E6CAA..0x1E6CB7
  move1DD3C0(ctx, mem.u8(p + 0x54), mem.u8(p + 0x1a)); // [WF] MAIN 0x1E6CBA..0x1E6CD3
  step1E3CA0(mem, ctx, p); // [WF] MAIN 0x1E6CDB (result unused)
  frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E6CE4
}

// 0x1EE330(ped) (drafts/missions): drop and free every carried item (chain +0x3A / +0x1C).
function unequip1EE330(mem, p) {
  let bx = mem.u16(p + 0x3a); // [WF] MAIN 0x1EE335
  if (bx === 0) return; // [WF] MAIN 0x1EE339..0x1EE33C
  mem.w16(p + 0x3a, 0); mem.w8(p + 0x46, 0); mem.w16(p + 0x44, 0); // [WF] MAIN 0x1EE33E..0x1EE348
  while (bx !== 0) { // [WF] MAIN 0x1EE34E / 0x1EE369
    const w = mem.g.x22013e + bx; // [WF] MAIN 0x1EE350..0x1EE356
    free1DD2A0(mem, w); // [WF] MAIN 0x1EE35D
    bx = mem.u16(w + 0x1c); // [WF] MAIN 0x1EE365
  }
}
// 0x1DD2A0(thing) (drafts/missions): unlink from its grid cell if linked (0x1DD690), +0x18 = 0.
function free1DD2A0(mem, t) {
  if (mem.u8(t + 0xa) & 4) { // [WF] MAIN 0x1DD695
    const prev = mem.u16(t + 2);
    const cell = mem.g.x21813e + 2 * (((mem.u16(t + 6) & 0x7f00) >> 1) | ((mem.s16(t + 4) >> 8) & 0x7f));
    mem.w16(prev !== 0 ? mem.g.x22013e + prev : cell, mem.u16(t)); // [WF] MAIN 0x1DD69B..0x1DD6D6
    if (mem.u16(t) !== 0) mem.w16(mem.g.x22013e + mem.u16(t) + 2, mem.u16(t + 2)); // [WF] MAIN 0x1DD6D9..0x1DD6F0
    mem.w8(t + 0xa, mem.u8(t + 0xa) & 0xfb); // [WF] MAIN 0x1DD6F4
  }
  mem.w8(t + 0x18, 0); // [WF] MAIN 0x1DD2B1
}
// 0x1E7C30 (state 39, drafts/missions): step off the road (speed 0x20) until off a road
// tile or turned back (state 0x26) when the hit direction +0x5B differs by more than 0x40.
function offroad1E7C30(mem, ctx, p) {
  const g = ctx.g;
  mem.w8(p + 0x54, 0x20); // [WF] MAIN 0x1E7C4E
  if (!(road1EA8A0(ctx, g.g214B58, g.g214B5A, s16(g.g214B5C - 1)) & 0xffff)) { // [WF] MAIN 0x1E7C35..0x1E7C5D
    const dx = g.g214B5A & 0xff, cx = g.g214B58 & 0xff, al = mem.u8(p + 0x1a); // [WF] MAIN 0x1E7C63..0x1E7C7A
    const test = () => { // [WF] e.g. MAIN 0x1E7CAD..0x1E7CE2: |s8(+0x5B) - s8(dir)| (low byte, unsigned) vs 0x40
      const d = Math.abs(s16(((mem.u8(p + 0x5b) << 24) >> 24) - ((al << 24) >> 24))) & 0xff;
      if (d > 0x40) { mem.w8(p + 0x19, 0x26); mem.w8(p + 0x1a, al + 0x80); }
      else { mem.w8(p + 0xa, mem.u8(p + 0xa) & 0xf7); stop1E4280(mem, p); }
    };
    if (al === 0) { if (dx >= 0x40) test(); } // [WF] MAIN 0x1E7C9B..0x1E7CA7
    else if (al === 0x40) { if (cx >= 0x40) test(); } // [WF] MAIN 0x1E7D58..0x1E7D5C
    else if (al === 0x80) { if (dx <= 0xc0) test(); } // [WF] MAIN 0x1E7CE7..0x1E7CEC
    else if (al === 0xc0) { if (cx <= 0xc0) test(); } // [WF] MAIN 0x1E7D29..0x1E7D2E
  }
  move1DD3C0(ctx, mem.u8(p + 0x54), mem.u8(p + 0x1a)); // [WF] MAIN 0x1E7D97..0x1E7DAD
  if (step1E3CA0(mem, ctx, p) & 0xffff) side1E4700(mem, ctx, p, 0xa); // [WF] MAIN 0x1E7DB5..0x1E7DC6
  frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E7DCF
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E7DD8..0x1E7DE0
}

// 0x1E3C40
function heading1E3C40(mem, ctx, p) {
  const g = ctx.g;
  mem.w8(p + 0x54, speed1E41B0(mem, ctx, p, mem.u8(p + 0x55))); // [WF] MAIN 0x1E3C45..0x1E3C52
  const dy = s16(mem.u16(p + 0x30) - g.g214B5A); // [WF] MAIN 0x1E3C55..0x1E3C65
  const dx = s16(mem.u16(p + 0x2e) - g.g214B58); // [WF] MAIN 0x1E3C66..0x1E3C74
  const r = move1DD4B0(ctx, mem.u8(p + 0x54), dx, dy); // [WF] MAIN 0x1E3C76..0x1E3C81
  if (s16(r) >= 0) mem.w8(p + 0x1a, r); // [WF] MAIN 0x1E3C8B..0x1E3C90
  else stop1E4280(mem, p); // [WF] MAIN 0x1E3C96
}

// 0x1E41B0(ped, speed): effective speed (low byte stored by caller)
function speed1E41B0(mem, ctx, p, speed) {
  let si = speed & 0xffff; // ESI = arg (byte zero-extended by caller 0x1E3C47)
  if (mem.u16(p + 0x1c) & 0x1002) { // [WF] MAIN 0x1E41BB
    const lvl = (mem.u8(p + 0x3c) & 0x18) >> 3; // [WF] MAIN 0x1E41C7..0x1E41D4
    let edi = 10000 * lvl + 1000; // [WF] MAIN 0x1E41D7..0x1E41F2 (((5l*8-l)*16+l)*16 = 10000*l)
    edi = (edi - weight1EDFE0(mem, ctx, p)) | 0; // [WF] MAIN 0x1E41F8..0x1E41FD
    if (edi < 0) { // [WF] MAIN 0x1E4204
      const a = Math.abs(edi) | 0; // 0x1F17C0  [WF] MAIN 0x1E4209
      const q = idiv(Math.imul(s16(si), 1000 - a), 1000); // [WF] MAIN 0x1E420E..0x1E4227
      si = s16(q) < 0x10 ? 0x10 : q; // [WF] MAIN 0x1E422C..0x1E4234
    }
    const r = ipaRatio(mem, p, 0x49, 0x48, si & 0xffff); // [WF] MAIN 0x1E4239..0x1E4240 (0x1E4150)
    return s16(r) < 0x10 ? 0x10 : r; // [WF] MAIN 0x1E4248..0x1E424E
  }
  const r = ipaRatio(mem, p, 0x49, 0x48, si & 0xffff); // [WF] MAIN 0x1E4257..0x1E425E
  return s16(r) < 0xc ? 0xc : r; // [WF] MAIN 0x1E4266..0x1E426C
}

// 0x1EDFE0: sum of per-type weights over the carried-item chain (+0x3A, next +0x1C)
function weight1EDFE0(mem, ctx, p) {
  let ax = mem.u16(p + 0x3a), bx = 0; // [WF] MAIN 0x1EDFE5..0x1EDFE9
  while (ax !== 0) { // [WF] MAIN 0x1EDFF0
    const t = mem.g.x22013e + ax; // [WF] MAIN 0x1EDFF5..0x1EDFFA
    bx = (bx + ctx.exe.u16(ctx.exe.g.x20e7e4 + 2 * mem.u8(t + 0x19))) & 0xffff; // [WF] MAIN 0x1EE001..0x1EE010
    ax = mem.u16(t + 0x1c); // [WF] MAIN 0x1EE00C
  }
  return bx; // [WF] MAIN 0x1EE016 MOV AX,BX (zero-extended)
}

// 0x1DD4B0(speed, dx, dy): moves the scratch position [0x214B58]/[0x214B5A]
function move1DD4B0(ctx, speed, dx, dy) {
  const g = ctx.g;
  const dist2 = (Math.imul(dy, dy) + Math.imul(dx, dx)) >>> 0; // [WF] MAIN 0x1DD4B2..0x1DD4C6
  const sp2 = Math.imul(speed & 0xffff, speed & 0xffff) >>> 0; // [WF] MAIN 0x1DD4CA..0x1DD4D1
  if (sp2 > dist2) { // [WF] MAIN 0x1DD4D4 JA (unsigned)
    g.g214B58 = s16(g.g214B58 + dx); // [WF] MAIN 0x1DD52E..0x1DD542
    g.g214B5A = s16(g.g214B5A + dy); // [WF] MAIN 0x1DD535..0x1DD550
    return -1; // [WF] MAIN 0x1DD54B
  }
  const dir = atan203B09(ctx.exe, dx, dy); // [WF] MAIN 0x1DD4D8..0x1DD4E1 (MOV DX,AX)
  const sx = Math.imul(ctx.exe.i16(ctx.exe.g.x20eb90 + 2 * dir), speed & 0xffff) >> 8; // [WF] MAIN 0x1DD4E4..0x1DD4F8 (SAR)
  g.g214B58 = s16(g.g214B58 + sx); // [WF] MAIN 0x1DD4F1..0x1DD4FD
  const sy = Math.imul(ctx.exe.i16(ctx.exe.g.x20ed90 + 2 * dir), speed & 0xffff) >> 8; // [WF] MAIN 0x1DD503..0x1DD517
  g.g214B5A = s16(g.g214B5A + sy); // [WF] MAIN 0x1DD510..0x1DD51F
  return dir; // [WF] MAIN 0x1DD525
}

// 0x203B09(a, b): 8-bit direction from (dx, dy) via the table at 0x20E98E
export function atan203B09(exe, a, b) {
  const T = (q) => exe.u16(exe.g.x20e98e + 2 * q);
  const div = (n, d) => { // DX:AX = n << 8 (DL=AH, AH=AL, AL=0); DIV BX
    if ((d & 0xffff) === 0) throw new Unported(0x203b49, "#DE in atan");
    const q = Math.trunc(((n & 0xffff) * 256) / (d & 0xffff));
    if (q > 0xffff) throw new Unported(0x203b49, "#DE quotient overflow in atan");
    return q;
  };
  let ax = a & 0xffff, bx = b & 0xffff; // [WF] MAIN 0x203B10 / 0x203B19 / 0x203B29
  if (ax === 0 && bx === 0) return 0; // [WF] MAIN 0x203B14..0x203B22
  bx = -bx & 0xffff; // [WF] MAIN 0x203B2D NEG BX
  if (s16(ax) >= 0) {
    if (s16(bx) >= 0) {
      if (s16(ax) < s16(bx)) return (-T(div(ax, bx)) + 0x80) & 0xffff; // [WF] MAIN 0x203B5C..0x203B70
      return (T(div(bx, ax)) + 0x40) & 0xffff; // [WF] MAIN 0x203B41..0x203B54
    }
    bx = -bx & 0xffff; // [WF] MAIN 0x203B78
    if (s16(ax) < s16(bx)) return T(div(ax, bx)); // [WF] MAIN 0x203B9E..0x203BA7
    return (-T(div(bx, ax)) + 0x40) & 0xffff; // [WF] MAIN 0x203B80..0x203B96
  }
  ax = -ax & 0xffff; // [WF] MAIN 0x203BB3
  if (s16(bx) >= 0) {
    if (s16(ax) < s16(bx)) return (T(div(ax, bx)) + 0x80) & 0xffff; // [WF] MAIN 0x203BDE..0x203BEF
    return (-T(div(bx, ax)) + 0xc0) & 0xffff; // [WF] MAIN 0x203BC0..0x203BD6
  }
  bx = -bx & 0xffff; // [WF] MAIN 0x203BF7
  if (s16(ax) < s16(bx)) return (-T(div(ax, bx)) + 0x100) & 0xff; // [WF] MAIN 0x203C1A..0x203C32
  return (T(div(bx, ax)) + 0xc0) & 0xffff; // [WF] MAIN 0x203BFF..0x203C12
}

// 0x1E3CA0: height check, then commit the scratch position. Returns 1 if blocked.
function step1E3CA0(mem, ctx, p) {
  const g = ctx.g;
  if (height1E3D50(mem, ctx, g.g214B58, g.g214B5A, g.g214B5C, p) & 0xffff) { // [WF] MAIN 0x1E3CA5..0x1E3CC9
    g.g214B5C = s16(g.g214B5C + g.g212158); // [WF] MAIN 0x1E3CCB..0x1E3CF3
    place1DD560(mem, p, g.g214B58, g.g214B5A, g.g214B5C); // [WF] MAIN 0x1E3CDD..0x1E3CFA
    return 0; // [WF] MAIN 0x1E3D02
  }
  return 1; // [WF] MAIN 0x1E3D06
}

// 0x1E3D50(x, y, z, ped): 1 if the height step is acceptable; sets [0x212158]
function height1E3D50(mem, ctx, x, y, z, p) {
  let useTerrain = true; // EDI = 0 means 0x1C6370; agents jump straight to 0x1C6300
  if (!(mem.u8(p + 0x1c) & 2) && !(mem.u8(p + 0x1d) & 8)) { // [WF] MAIN 0x1E3D60..0x1E3D6D
    const zl = tdiv2(mem.s16(p + 8) - 1, 7); // [WF] MAIN 0x1E3DBE..0x1E3DCD
    const cls = ctx.col[mapTile(ctx, mem.s16(p + 4), mem.s16(p + 6), zl, 0x1e3dd4)]; // [WF] MAIN 0x1E3D73..0x1E3DDD
    const t = cls <= 0xf ? ctx.tables.t3d50[cls] : 0x1e3df3; // [WF] MAIN 0x1E3DDF..0x1E3DEB
    useTerrain = t === 0x1e3df8; // 0x1E3DF3: TEST DI,DI with EDI = 0 -> 0x1C6370
  }
  const h = useTerrain ? ground1C6300(mem, ctx, x, y, z) : ground1C6370(mem, ctx, x, y, z); // [WF] MAIN 0x1E3DF8..0x1E3E1F
  g_set(ctx, "g212158", u16(h - z)); // [WF] MAIN 0x1E3E24..0x1E3E29
  const d = s16(ctx.g.g212158);
  if (d > 0x20) return 0; // [WF] MAIN 0x1E3E36 JG
  if (d >= -0x20) return 1; // [WF] MAIN 0x1E3E3F
  return mem.u8(p + 0xb) & 2 ? 1 : 0; // [WF] MAIN 0x1E3E44..0x1E3E4A
}
const g_set = (ctx, k, v) => { ctx.g[k] = v; };

// 0x1C6300(x, y, z): ground height below z+0x7F, three layers down (probe 0x1C6430).
// 0x1C6370 is the same shape with probe 0x1C6620 (non-agents, see 0x1E3D50/0x1E3EA0).
function ground1C6300(mem, ctx, x, y, z) {
  return groundWith(mem, ctx, x, y, z, probe1C6430);
}
function ground1C6370(mem, ctx, x, y, z) {
  return groundWith(mem, ctx, x, y, z, probe1C6620); // [WF] MAIN 0x1C6370..0x1C63DF (calls 0x1C6620 at 0x1C638A/0x1C63A3/0x1C63CA)
}
function groundWith(mem, ctx, x, y, z, probe) {
  let ebx = (z + 0x7f) | 0; // [WF] MAIN 0x1C6303..0x1C6307 / 0x1C6373..0x1C6377
  let r = probe(mem, ctx, x, y, s16(ebx)); // [WF] MAIN 0x1C630A..0x1C631A
  if (r & 0xffff) return r; // [WF] MAIN 0x1C6322
  ebx = (ebx - 0x80) | 0; // [WF] MAIN 0x1C6327
  r = probe(mem, ctx, x, y, s16(ebx)); // [WF] MAIN 0x1C632D..0x1C6333
  if (r & 0xffff) return r; // [WF] MAIN 0x1C633B
  ebx = (ebx - 0x80) | 0; // [WF] MAIN 0x1C6340
  if (s16(ebx) < 0) return ((ebx + 1) & ~0x7f) | 0; // [WF] MAIN 0x1C6346..0x1C634E (INC; AND AL,0x80)
  r = probe(mem, ctx, x, y, s16(ebx)); // [WF] MAIN 0x1C6354..0x1C635A
  if (r & 0xffff) return r; // [WF] MAIN 0x1C6362
  return ebx & ~0x7f; // [WF] MAIN 0x1C6367 AND BL,0x80
}

// 0x1C6620(x, y, z): like 0x1C6430 with its own class table 0x1C65D0 (17 entries)
function probe1C6620(mem, ctx, x, y, z) {
  if (s16(z) > 0x600) return 0; // [WF] MAIN 0x1C6624 CMP word,0x600; JG -> 0x1C67C7 (EBX = 0)
  const tile = mapTile(ctx, x, y, tdiv2(z, 7), 0x1c6699); // [WF] MAIN 0x1C6631..0x1C6699
  if (tile === 0) return 0; // [WF] MAIN 0x1C669B
  const cls = ctx.col[tile]; // [WF] MAIN 0x1C66A3..0x1C66B0 [0x214AF0]
  if (cls > 0x10) throw new Unported(0x1c67c9, "class > 0x10 returns the caller's EBX");
  const base = z & 0xff80; // [WF] MAIN 0x1C66C9..0x1C66CB (ESI = movsx z)
  switch (ctx.tables.t6620[cls]) { // [WF] MAIN 0x1C66D0 JMP [0x1C65D0 + 4*class]
    case 0x1c67c7: return 0; // [WF] MAIN 0x1C67C7
    case 0x1c66e7: return base + ((~y & 0xff) >> 1); // [WF] MAIN 0x1C66E7..0x1C66F1 (ECX = movsx y)
    case 0x1c66fc: return base + ((y & 0xff) >> 1); // [WF] MAIN 0x1C66FC..0x1C6707
    case 0x1c6712: return base + ((x & 0xff) >> 1); // [WF] MAIN 0x1C6712..0x1C671D
    case 0x1c6728: return base + ((~x & 0xff) >> 1); // [WF] MAIN 0x1C6728..0x1C6734 (EDI = movsx x)
    case 0x1c66d7: // [WF] MAIN 0x1C66D7..0x1C66DE: BL &= 0x80; INC BH (byte)
      return (z & ~0xffff) | (((((z >> 8) & 0xff) + 1) & 0xff) << 8) | (z & 0x80);
    case 0x1c673f: // [WF] MAIN 0x1C673F..0x1C6746: BL &= 0x80; BH += 0x10 (byte)
      return (z & ~0xffff) | (((((z >> 8) & 0xff) + 0x10) & 0xff) << 8) | (z & 0x80);
    case 0x1c67a3: return ((z & ~0x7f) + 0x80) | 0; // [WF] MAIN 0x1C67A3..0x1C67AA
    case 0x1c6750: { // [WF] MAIN 0x1C6750..0x1C67C5: things on the grid cell
      const idx = ((y & 0x7f00) >> 1) | ((x >> 8) & 0x7f); // [WF] MAIN 0x1C6750..0x1C6766
      let ax = mem.u16(mem.g.x21813e + idx * 2), n = 0; // [WF] MAIN 0x1C6768
      while (ax !== 0) { // [WF] MAIN 0x1C6770 / 0x1C67C2
        const t = mem.g.x22013e + ax; // [WF] MAIN 0x1C677C..0x1C6781
        if (mem.u8(t + 0x18) === 2 && [5, 6, 9, 10].includes(mem.u8(t + 0x19))) return ((z & ~0x7f) + 0x80) | 0; // [WF] MAIN 0x1C6786..0x1C67AA
        n = (n + 1) & 0xffff; // [WF] MAIN 0x1C67B7
        ax = mem.u16(t); // [WF] MAIN 0x1C67B8
        if (n >= 0x400) return 0; // [WF] MAIN 0x1C67BB JNC -> 0x1C67C7
      }
      return 0;
    }
    default: throw new Unported(ctx.tables.t6620[cls], "0x1C6620 class table");
  }
}

// 0x1C6430(x, y, z): surface height of the tile containing (x, y, z), 0 if none
export function probe1C6430(mem, ctx, x, y, z) {
  if (s16(z) > 0x600) return 0; // [WF] MAIN 0x1C6434 JG -> 0x1C65C5
  const tile = mapTile(ctx, x, y, tdiv2(z, 7), 0x1c64a9); // [WF] MAIN 0x1C6441..0x1C64A9
  if (tile === 0) return 0; // [WF] MAIN 0x1C64AB
  const cls = ctx.col[tile]; // [WF] MAIN 0x1C64B7..0x1C64BE [0x214AF0]
  if (cls > 0x10) throw new Unported(0x1c64c3, "class > 0x10 returns stale ECX");
  const base = z & 0xff80; // [WF] MAIN 0x1C64D7..0x1C64D9 (EBX sign-extended & 0xFF80)
  switch (ctx.tables.t6430[cls]) { // [WF] MAIN 0x1C64DE
    case 0x1c65c5: return 0;
    case 0x1c64e5: return base + ((~y & 0xff) >> 1); // [WF] MAIN 0x1C64E5..0x1C64F1
    case 0x1c64fc: return base + ((y & 0xff) >> 1); // [WF] MAIN 0x1C64FC..0x1C6507
    case 0x1c6512: return base + ((x & 0xff) >> 1); // [WF] MAIN 0x1C6512..0x1C651D
    case 0x1c6528: return base + ((~x & 0xff) >> 1); // [WF] MAIN 0x1C6528..0x1C6534
    case 0x1c653f: // [WF] MAIN 0x1C653F..0x1C6546: CL &= 0x80; CH += 0x10 (byte add)
      return (z & ~0xffff) | (((((z >> 8) & 0xff) + 0x10) & 0xff) << 8) | (z & 0x80);
    case 0x1c65a1: return ((z & ~0x7f) + 0x80) | 0; // [WF] MAIN 0x1C65A1..0x1C65A8
    case 0x1c6550: { // [WF] MAIN 0x1C6550..0x1C65C3: things on the grid cell
      const idx = ((y & 0x7f00) >> 1) | ((x >> 8) & 0x7f);
      let ax = mem.u16(mem.g.x21813e + idx * 2), n = 0;
      while (ax !== 0) {
        const t = mem.g.x22013e + ax;
        if (mem.u8(t + 0x18) === 2 && [5, 6, 9, 10].includes(mem.u8(t + 0x19))) return ((z & ~0x7f) + 0x80) | 0; // [WF] MAIN 0x1C6584..0x1C65A8
        n = (n + 1) & 0xffff; // [WF] MAIN 0x1C65B5
        ax = mem.u16(t); // [WF] MAIN 0x1C65B6
        if (n >= 0x400) return 0; // [WF] MAIN 0x1C65B9
      }
      return 0;
    }
    default: throw new Unported(ctx.tables.t6430[cls], "0x1C6430 class table");
  }
}

// 0x1DD560(thing, x, y, z): clamp/wrap, relink in the 128x128 grid, store position
export function place1DD560(mem, p, x, y, z) {
  let ecx = x | 0, edi = y | 0;
  const bx = s16(ecx >> 8), dx = s16(edi >> 8); // [WF] MAIN 0x1DD56F..0x1DD57A
  if (bx < 1) ecx = 0x7e00; // [WF] MAIN 0x1DD57D..0x1DD583
  if (dx < 1) edi = 0x5e00; // [WF] MAIN 0x1DD588..0x1DD58E
  if (bx >= 0x7f) ecx = 0x200; // [WF] MAIN 0x1DD593..0x1DD599
  if (dx >= 0x5f) edi = 0x200; // [WF] MAIN 0x1DD59E..0x1DD5A4
  const zz = z & (mem.build?.id === "dd" ? 0x1fff : 0x0fff); // [WF] MAIN 0x1DD5A9 AND byte [ESP+0x1D],0xF (stored as a word); [WF] DD 0x1DFE49: 0x1F
  const newCell = mem.g.x21813e + 2 * (((edi & 0x7f00) >> 1) | ((s16(ecx) >> 8) & 0x7f)); // [WF] MAIN 0x1DD5AE..0x1DD5E7
  const oldCell = mem.g.x21813e + 2 * (((mem.u16(p + 6) & 0x7f00) >> 1) | ((mem.s16(p + 4) >> 8) & 0x7f)); // [WF] MAIN 0x1DD5C7..0x1DD5ED
  const self = p - mem.g.x22013e;
  if (newCell !== oldCell) { // [WF] MAIN 0x1DD5F3
    if (mem.u8(p + 0xa) & 4) { // [WF] MAIN 0x1DD5FB unlink
      const prev = mem.u16(p + 2); // [WF] MAIN 0x1DD601
      const at = prev !== 0 ? mem.g.x22013e + prev : oldCell; // [WF] MAIN 0x1DD605..0x1DD60F
      mem.w16(at, mem.u16(p)); // [WF] MAIN 0x1DD615..0x1DD618
      if (mem.u16(p) !== 0) mem.w16(mem.g.x22013e + mem.u16(p) + 2, mem.u16(p + 2)); // [WF] MAIN 0x1DD61B..0x1DD630
      mem.w8(p + 0xa, mem.u8(p + 0xa) & 0xfb); // [WF] MAIN 0x1DD634
    }
    if (!(mem.u8(p + 0xa) & 4)) { // [WF] MAIN 0x1DD638 link at head
      mem.w16(p + 2, 0); // [WF] MAIN 0x1DD646
      const head = mem.u16(newCell); // [WF] MAIN 0x1DD64E
      mem.w16(p, head); // [WF] MAIN 0x1DD651
      if (head !== 0) mem.w16(mem.g.x22013e + head + 2, self); // [WF] MAIN 0x1DD654..0x1DD665
      mem.w16(newCell, self); // [WF] MAIN 0x1DD669
      mem.w8(p + 0xa, mem.u8(p + 0xa) | 4); // [WF] MAIN 0x1DD66C
    }
  }
  mem.w16(p + 4, ecx); // [WF] MAIN 0x1DD670
  mem.w16(p + 6, edi); // [WF] MAIN 0x1DD678
  mem.w16(p + 8, zz); // [WF] MAIN 0x1DD67C
}

// ===================================================================== 0x1D0D40
// callerEax: EAX at the call (drafts/ai2); the state > 0x2C exit and table targets equal to
// 0x1D1065 compare it unchanged with +0x12. undefined where the caller's EAX is not modelled.
export function anim1D0D40(mem, ctx, p, callerEax) {
  const state = mem.u8(p + 0x19);
  const stale = (what) => { if (callerEax === undefined) throw new Unported(0x1d1065, what); return callerEax & 0xffff; };
  if (state > 0x2c) return finish1D1065(mem, ctx, p, stale("state > 0x2C compares stale AX")); // [WF] MAIN 0x1D0D47..0x1D0D4B JA 0x1D1065
  const T = (base, i) => ctx.exe.u16(base + 2 * i);
  const e = mem.u16(p + 0xe);
  const dir = mem.u8(p + 0x1a);
  const ws = () => { // [WF] MAIN 0x1D0D6A..0x1D0D7F: weapon type, 0 without weapon
    const w = mem.g.x22013e + mem.u16(p + 0x44);
    return w >>> 0 < mem.g.x2296a0 ? 0 : mem.u8(w + 0x19);
  };
  const oct = (base) => ((tdiv2(dir + 0x10, 5) & 7) + base) & 0xffff; // [WF] MAIN 0x1D104B..0x1D1063
  let ax;
  switch (ctx.tables.t0d40[state]) {
    case 0x1d0d5e: ax = e === 1 ? oct(e + T(mem.g.x20e616, ws())) : oct(e + T(mem.g.x20e576, ws())); break; // [WF] MAIN 0x1D0D5E..0x1D0DD8
    case 0x1d0ddd: ax = e === 1 ? oct(e + T(mem.g.x20e63e, ws())) : oct(e + T(mem.g.x20e59e, ws())); break; // [WF] MAIN 0x1D0DDD..0x1D0E5A
    case 0x1d0e5f: ax = e + 0xc0; break; // [WF] MAIN 0x1D0E5F..0x1D0E69
    case 0x1d0e73: ax = (tdiv2(dir + 0x20, 6) & 1) + 0xd0; break; // [WF] MAIN 0x1D0E73..0x1D0E8B
    case 0x1d0e95: ax = e + 0xc5; break; // [WF] MAIN 0x1D0E95..0x1D0E9F
    case 0x1d0ea9: ax = (tdiv2(dir + 0xa0, 6) & 3) + e + 0xc1; break; // [WF] MAIN 0x1D0EA9..0x1D0F06
    case 0x1d0f0d: ax = e === 1 ? (tdiv2(dir + 0x20, 6) & 1) * 2 + e + 0xcb : e + 0xcd; break; // [WF] MAIN 0x1D0F0D..0x1D0F48
    case 0x1d0f52: ax = 0xd2; break; // [WF] MAIN 0x1D0F52
    case 0x1d0f5c: ax = e === 1 ? (tdiv2(dir + 0x20, 6) & 1) * 2 + e + 0xcc : e + 0xce; break; // [WF] MAIN 0x1D0F5C..0x1D0F94
    case 0x1d0f9e: ax = 0xd3; break; // [WF] MAIN 0x1D0F9E
    case 0x1d0fa8: ax = 0x33c; break; // [WF] MAIN 0x1D0FA8
    case 0x1d0fb2: ax = e + 0xc9; break; // [WF] MAIN 0x1D0FB2..0x1D0FBC
    case 0x1d0fc6: ax = 0xec; break; // [WF] MAIN 0x1D0FC6
    case 0x1d0fd0: ax = e === 1 ? oct(e + T(mem.g.x20e666, ws())) : oct(e + T(mem.g.x20e5c6, ws())); break; // [WF] MAIN 0x1D0FD0..0x1D1048
    case 0x1d1065: ax = stale("0x1D0D40 target with stale AX"); break; // [WF] table 0x1D0C84 -> 0x1D1065 (drafts/ai2)
    default: throw new Unported(ctx.tables.t0d40[state], "0x1D0D40 target with stale AX");
  }
  return finish1D1065(mem, ctx, p, ax);
}
function finish1D1065(mem, ctx, p, ax) {
  ax &= 0xffff;
  if (ax !== mem.u16(p + 0x12)) { // [WF] MAIN 0x1D1065
    if (!ctx.starts) throw new Unported(0x1d1077, "[0x209378] start table not supplied");
    mem.w16(p + 0x10, ctx.starts.getUint16(ax * 2, true)); // [WF] MAIN 0x1D106B..0x1D1081
    mem.w16(p + 0x12, ax); // [WF] MAIN 0x1D1085
  }
}


// ================================================== civilian states (drafts/civ)
// RNG 0x1C4E50 ([PROVEN] port in rng.js) on the level block's first word.
function random1C4E50(mem, n) {
  n &= 0xffff;
  if (n === 0) throw new Unported(0x1c4e50, "random(0) faults in the original");
  const s = (Math.imul(mem.u16(mem.base), 0x24a1) + 0x24df) & 0xffff; // [PROVEN] MAIN 0x1C4E50
  mem.w16(mem.base, s);
  return s % n;
}
const cosT = (ctx, d) => ctx.exe.i16(ctx.exe.g.x20eb90 + 2 * (d & 0xff)); // [WF] table 0x20EB90 (x step per heading)
const sinT = (ctx, d) => ctx.exe.i16(ctx.exe.g.x20ed90 + 2 * (d & 0xff)); // [WF] table 0x20ED90 (y step per heading)

// Record accessor: the real ped (level memory) or a 0x5C-byte stack copy (0x1E47E0).
const pedRec = (mem, p) => ({
  u8: (o) => mem.u8(p + o), u16: (o) => mem.u16(p + o), s16: (o) => mem.s16(p + o),
  w8: (o, v) => mem.w8(p + o, v), w16: (o, v) => mem.w16(p + o, v),
});
function copyRec(mem, p) {
  // [WF] MAIN 0x203AC3 memcpy(src, dst, n) (REP MOVSD for n = 0x5C) into 0x1E47E0's stack frame
  const b = new Uint8Array(0x5c);
  for (let i = 0; i < 0x5c; i++) b[i] = mem.u8(p + i);
  const v = new DataView(b.buffer);
  return {
    u8: (o) => b[o], u16: (o) => v.getUint16(o, true), s16: (o) => v.getInt16(o, true),
    w8: (o, x) => { b[o] = x & 0xff; }, w16: (o, x) => v.setUint16(o, x & 0xffff, true),
  };
}

// 0x1DD3C0(speed, dir): scratch x/y += table step * speed >> 8
function move1DD3C0(ctx, speed, dir) {
  const g = ctx.g;
  g.g214B58 = s16(g.g214B58 + (Math.imul(cosT(ctx, dir), speed & 0xffff) >> 8)); // [WF] MAIN 0x1DD3CF..0x1DD3E6
  g.g214B5A = s16(g.g214B5A + (Math.imul(sinT(ctx, dir), speed & 0xffff) >> 8)); // [WF] MAIN 0x1DD3EC..0x1DD403
}
// 0x1DD390(a, b): the larger of |a|, |b| (0x1F17C0 = abs), compared as signed words
function max1DD390(a, b) {
  const bx = Math.abs(a | 0) | 0, ax = Math.abs(b | 0) | 0; // [WF] MAIN 0x1DD391..0x1DD3AC
  return u16(s16(bx) > s16(ax) ? bx : ax); // [WF] MAIN 0x1DD3AF..0x1DD3B4 (callers use AX)
}

// 0x1E3EA0(x, y, z, rec): like 0x1E3D50 with a +/-0x40 window and its own class table 0x1E3E5C
function height1E3EA0(mem, ctx, x, y, z, rec) {
  let ground = true;
  if (!(rec.u8(0x1c) & 2) && !(rec.u8(0x1d) & 8)) { // [WF] MAIN 0x1E3EAB..0x1E3EBD
    const zl = tdiv2(rec.s16(8) - 1, 7); // [WF] MAIN 0x1E3F0E..0x1E3F1D
    const cls = ctx.col[mapTile(ctx, rec.s16(4), rec.s16(6), zl, 0x1e3f24)]; // [WF] MAIN 0x1E3EC3..0x1E3F2D
    const t = cls <= 0xf ? ctx.tables.t3ea0[cls] : 0x1e3f43; // [WF] MAIN 0x1E3F2F..0x1E3F3B
    ground = t === 0x1e3f48; // 0x1E3F43: TEST DI,DI with EDI = 0 -> 0x1C6370
  }
  const h = ground ? ground1C6300(mem, ctx, x, y, z) : ground1C6370(mem, ctx, x, y, z); // [WF] MAIN 0x1E3F48..0x1E3F6F
  ctx.g.g212158 = u16(h - z); // [WF] MAIN 0x1E3F74..0x1E3F79
  const d = s16(ctx.g.g212158);
  return d <= 0x40 && d >= -0x40 ? 1 : 0; // [WF] MAIN 0x1E3F86..0x1E3F9D
}

// 0x1E3FB0(ped, dir): 1 if a step at the ped's speed in dir is NOT acceptable (0x1E3D50)
function blocked1E3FB0(mem, ctx, p, dir) {
  mem.w8(p + 0x54, speed1E41B0(mem, ctx, p, mem.u8(p + 0x55))); // [WF] MAIN 0x1E3FB6..0x1E3FC6
  const sp = mem.u8(p + 0x54);
  const x = s16(mem.s16(p + 4) + (Math.imul(cosT(ctx, dir), sp) >> 8)); // [WF] MAIN 0x1E3FE8..0x1E4009 (CWDE)
  const y = s16(mem.s16(p + 6) + (Math.imul(sinT(ctx, dir), sp) >> 8)); // [WF] MAIN 0x1E3FDD..0x1E4003 (MOVSX ECX,CX)
  return height1E3D50(mem, ctx, x, y, s16(ctx.g.g214B5C), p) & 0xffff ? 0 : 1; // [WF] MAIN 0x1E3FC9..0x1E4016 SETZ
}
// 0x1E4020(ped, dir): sets speed 0x80; 1 if that step is NOT acceptable (0x1E3EA0)
function blocked1E4020(mem, ctx, p, dir) {
  mem.w8(p + 0x54, 0x80); // [WF] MAIN 0x1E402E
  const x = s16(mem.s16(p + 4) + (Math.imul(cosT(ctx, dir), 0x80) >> 8)); // [WF] MAIN 0x1E4049..0x1E406A
  const y = s16(mem.s16(p + 6) + (Math.imul(sinT(ctx, dir), 0x80) >> 8)); // [WF] MAIN 0x1E403E..0x1E4064
  return height1E3EA0(mem, ctx, x, y, s16(ctx.g.g214B5C), pedRec(mem, p)) & 0xffff ? 0 : 1; // [WF] MAIN 0x1E406C..0x1E4077 SETZ
}

// 0x1E4DE0(rec, turn): turn a probe copy until a step of its speed is acceptable (max 4 tries)
function turn1E4DE0(mem, ctx, rec, turn) {
  let d = u8(rec.u8(0x1a) + turn); // [WF] MAIN 0x1E4DEA..0x1E4DF5
  for (let i = 0; i < 4; i++) { // [WF] MAIN 0x1E4E4D..0x1E4E55
    const sp = rec.u8(0x54);
    const x = s16(rec.s16(4) + (Math.imul(cosT(ctx, d), sp) >> 8)); // [WF] MAIN 0x1E4E14..0x1E4E35
    const y = s16(rec.s16(6) + (Math.imul(sinT(ctx, d), sp) >> 8)); // [WF] MAIN 0x1E4E06..0x1E4E2F
    if (height1E3EA0(mem, ctx, x, y, rec.s16(8), rec) & 0xffff) break; // [WF] MAIN 0x1E4E37..0x1E4E42
    d = u8(d - turn); // [WF] MAIN 0x1E4E44..0x1E4E4E
  }
  rec.w8(0x1a, d); // [WF] MAIN 0x1E4E57..0x1E4E5A
}

// 0x1E4CF0(ped, turn): wall following. Returns 1 to keep going (heading set), 0 to stop.
function follow1E4CF0(mem, ctx, p, turn) {
  let d = u8(mem.u8(p + 0x1a) + turn); // [WF] MAIN 0x1E4CFA..0x1E4D05
  for (let i = 0; i < 4; i++) { // [WF] MAIN 0x1E4D5D..0x1E4D65 (CMP DI,4; JL)
    const sp = mem.u8(p + 0x54);
    const x = s16(mem.s16(p + 4) + (Math.imul(cosT(ctx, d), sp) >> 8)); // [WF] MAIN 0x1E4D24..0x1E4D45
    const y = s16(mem.s16(p + 6) + (Math.imul(sinT(ctx, d), sp) >> 8)); // [WF] MAIN 0x1E4D19..0x1E4D3F
    if (height1E3D50(mem, ctx, x, y, mem.s16(p + 8), p) & 0xffff) break; // [WF] MAIN 0x1E4D47..0x1E4D52
    d = u8(d - turn); // [WF] MAIN 0x1E4D54..0x1E4D5E
  }
  const dist = dist1CB540(ctx.exe, s16(mem.u16(p + 0x2e) - mem.u16(p + 4)), s16(mem.u16(p + 0x30) - mem.u16(p + 6))) & 0xffff; // [WF] MAIN 0x1E4D67..0x1E4D7D
  if (dist < mem.u16(p + 0x1e)) { // [WF] MAIN 0x1E4D82..0x1E4D8C CMP AX,SI; JNC
    const a5 = mem.u8(p + 0x5a);
    if (u8(a5 - turn) !== d && u8(a5 + 0x80) !== d) return 0; // [WF] MAIN 0x1E4D8E..0x1E4DA5
  }
  const n = u16(mem.u16(p + 0x42) - 1); // [WF] MAIN 0x1E4DA7..0x1E4DAD
  mem.w16(p + 0x42, n);
  if (n === 0) return 0; // [WF] MAIN 0x1E4DB1
  if (mem.u8(p + 0x59) === 0) return 0; // [WF] MAIN 0x1E4DB3
  if (d !== mem.u8(p + 0x1a)) mem.w8(p + 0x59, mem.u8(p + 0x59) - 1); // [WF] MAIN 0x1E4DBD..0x1E4DC5
  else mem.w8(p + 0x59, 4); // [WF] MAIN 0x1E4DCA
  mem.w8(p + 0x1a, d); // [WF] MAIN 0x1E4DCE..0x1E4DD1
  return 1; // [WF] MAIN 0x1E4DD4
}

// 0x1E6960 (state 14, turn -0x40) / 0x1E6AD0 (state 15, turn +0x40): walk around an obstacle
function avoid1E6960(mem, ctx, p, turn, at) {
  const g = ctx.g;
  if (mem.s16(p + 0x2e) >> 8 === s16(g.g214B58) >> 8 && mem.s16(p + 0x30) >> 8 === s16(g.g214B5A) >> 8) // [WF] MAIN 0x1E6966..0x1E698E (0x1E6AD6..0x1E6AFE)
    return stop1E4280(mem, p); // [WF] MAIN 0x1E6ABB (0x1E6C2B)
  const lead = mem.u16(p + 0x20); // [WF] MAIN 0x1E6994..0x1E699B (0x1E6B04..0x1E6B0B)
  if (lead !== 0) { // [WF] MAIN 0x1E69A1..0x1E6A37 (0x1E6B11..0x1E6BA7): a follower; DD 0x1E9820 / 0x1E9980
    const L = mem.g.x22013e + lead; // [WF] MAIN 0x1E69A1..0x1E69A6
    if (mem.s16(L + 0x2e) >> 8 !== mem.s16(p + 0x2e) >> 8 || mem.s16(L + 0x30) >> 8 !== mem.s16(p + 0x30) >> 8) // [WF] MAIN 0x1E69AC..0x1E69CE
      stop1E4280(mem, p); // [WF] MAIN 0x1E69D0..0x1E69D1 (the leader's target moved; the pass goes on)
    copyLeader(mem, ctx, p, L); // [WF] MAIN 0x1E69D9..0x1E6A04
    if (mem.u8(L + 0xb) & 1) { // [WF] MAIN 0x1E6A08..0x1E6A0C: the leader is dead
      if (ctx.data.build.id === "dd") mem.w8(p + 0x58, 0); // [WF] DD 0x1E98CF (leader link kept)
      else {
        mem.w16(p + 0x20, 0); // [WF] MAIN 0x1E6A0E
        mem.w8(p + 0x58, 0x1e); // [WF] MAIN 0x1E6A17
        mem.w8(p + 0xa, mem.u8(p + 0xa) & 0xf7); // [WF] MAIN 0x1E6A14..0x1E6A1F
      }
      return stop1E4280(mem, p); // [WF] MAIN 0x1E6A22 -> 0x1E6ABC
    }
    mem.w8(p + 0x54, speed1E41B0(mem, ctx, p, mem.u8(p + 0x55))); // [WF] MAIN 0x1E6A27..0x1E6A37
  }
  if (!(follow1E4CF0(mem, ctx, p, turn) & 0xffff)) return stop1E4280(mem, p); // [WF] MAIN 0x1E6A3A..0x1E6A48
  mem.w8(p + 0x54, speed1E41B0(mem, ctx, p, mem.u8(p + 0x55))); // [WF] MAIN 0x1E6A4A..0x1E6A57
  move1DD3C0(ctx, mem.u8(p + 0x54), mem.u8(p + 0x1a)); // [WF] MAIN 0x1E6A5A..0x1E6A73
  const z = s16(g.g214B5C + g.g212158); // [WF] MAIN 0x1E6A78..0x1E6A88 (not stored to 0x214B5C)
  place1DD560(mem, p, s16(g.g214B58), s16(g.g214B5A), z); // [WF] MAIN 0x1E6A89..0x1E6A9B
  frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E6AA4
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E6AAD..0x1E6AB5
}

// 0x1E4700(ped, n): pick an avoidance side after a blocked step (no 0x209330 gate)
function side1E4700(mem, ctx, p, n) {
  let d = u8(((mem.u8(p + 0x1a) + 0x20) >> 6 << 6) - 0x40); // [WF] MAIN 0x1E4709..0x1E471C
  for (let i = 0; i < 4; i++) { // [WF] MAIN 0x1E4739..0x1E4741 (CMP SI,4; JC)
    if (blocked1E3FB0(mem, ctx, p, d)) break; // [WF] MAIN 0x1E4726..0x1E4731
    d = u8(d + 0x40); // [WF] MAIN 0x1E4733..0x1E473A
  }
  mem.w8(p + 0x59, 4); // [WF] MAIN 0x1E4759
  mem.w16(p + 0x1e, dist1CB540(ctx.exe, s16(mem.u16(p + 0x2e) - mem.u16(p + 4)), s16(mem.u16(p + 0x30) - mem.u16(p + 6)))); // [WF] MAIN 0x1E4743..0x1E4765
  mem.w8(p + 0x5a, d); // [WF] MAIN 0x1E4769..0x1E476C
  mem.w16(p + 0x42, n); // [WF] MAIN 0x1E476F..0x1E4776
  const left = () => { mem.w8(p + 0x19, 0xe); mem.w8(p + 0x1a, d + 0x40); }; // [WF] MAIN 0x1E47A0..0x1E47A7 / 0x1E47BB..0x1E47C4
  const right = () => { mem.w8(p + 0x19, 0xf); mem.w8(p + 0x1a, d - 0x40); }; // [WF] MAIN 0x1E47C6..0x1E47CD
  if (d === 0) { // [WF] MAIN 0x1E478F..0x1E4791
    if (0 - s8(mem.u8(p + 0x1a)) >= 0) right(); else left(); // [WF] MAIN 0x1E4793..0x1E479E (MOVSX)
  } else if (d === 0x40 || d === 0x80 || d === 0xc0) { // [WF] MAIN 0x1E477A..0x1E478B
    if (d - mem.u8(p + 0x1a) >= 0) right(); else left(); // [WF] MAIN 0x1E47AB..0x1E47B9 (MOVZX)
  }
}

// 0x1E47E0(ped, n): path search after a blocked walk step; once per 0x1E8140 call (0x209330)
function path1E47E0(mem, ctx, p, n) {
  const g = ctx.g;
  const di = dist1CB540(ctx.exe, s16(mem.u16(p + 0x2e) - mem.u16(p + 4)), s16(mem.u16(p + 0x30) - mem.u16(p + 6))) & 0xffff; // [WF] MAIN 0x1E47F1..0x1E482F
  if (u16(g.g209330 ?? 0) !== 0) return; // [WF] MAIN 0x1E4825..0x1E4835
  g.g209330 = 1; // [WF] MAIN 0x1E483B
  const base = u8(((mem.u8(p + 0x1a) + 0x20) >> 6 << 6) - 0x40); // [WF] MAIN 0x1E4844..0x1E4852
  let c8 = base, c4 = base; // [ESP+0xC8], [ESP+0xC4]
  for (let i = 0; i < 4; i++) { // [WF] MAIN 0x1E4886..0x1E4891
    if (blocked1E4020(mem, ctx, p, c8)) break; // [WF] MAIN 0x1E4865..0x1E487A
    c8 = u8(c8 + 0x40);
  }
  let j = 0;
  for (; j < 4; j++) { // [WF] MAIN 0x1E48B7..0x1E48C2
    if (blocked1E3FB0(mem, ctx, p, c4)) break; // [WF] MAIN 0x1E4895..0x1E48AB
    c4 = u8(c4 + 0x40);
  }
  if (j >= 4) { // [WF] MAIN 0x1E48C4..0x1E48C7 -> 0x1E4C2B: nothing blocked, step diagonally at random
    let d = u8(c8 + 0x20); // [WF] MAIN 0x1E4C2B..0x1E4C37
    for (let e = 0; e < 4; e++) { // [WF] MAIN 0x1E4C5F..0x1E4C6A
      if (blocked1E3FB0(mem, ctx, p, d)) break; // [WF] MAIN 0x1E4C3E..0x1E4C54
      d = u8(d + 0x40);
    }
    const r = random1C4E50(mem, 2); // [WF] MAIN 0x1E4C6C..0x1E4C6E
    d = u8(d + u8(u8(r * 2 - 1) << 5)); // [WF] MAIN 0x1E4C73..0x1E4C86 (ADD AL,AL; DEC AL; SHL AL,5)
    g.g214B58 = mem.s16(p + 4); g.g214B5A = mem.s16(p + 6); g.g214B5C = mem.s16(p + 8); // [WF] MAIN 0x1E4C8D..0x1E4CA5
    mem.w8(p + 0x1a, d); // [WF] MAIN 0x1E4CB4
    move1DD3C0(ctx, mem.u8(p + 0x54), d); // [WF] MAIN 0x1E4CB7..0x1E4CC8
    step1E3CA0(mem, ctx, p); // [WF] MAIN 0x1E4CD0..0x1E4CD1 (result ignored)
    return;
  }
  mem.w8(p + 0x5a, c4); // [WF] MAIN 0x1E48CD..0x1E48D4
  mem.w16(p + 0x42, n); // [WF] MAIN 0x1E48D7..0x1E48E0
  mem.w8(p + 0x59, 4); // [WF] MAIN 0x1E48E9
  mem.w16(p + 0x1e, di); // [WF] MAIN 0x1E48EE
  const tdx = (rec) => s16(rec.u16(0x2e) - rec.u16(4));
  const tdy = (rec) => s16(rec.u16(0x30) - rec.u16(6));
  const A = copyRec(mem, p); // [WF] MAIN 0x1E48DE..0x1E48F2: copy A at [ESP]
  A.w8(0x1a, c8 - 0x40); A.w8(0x5a, c8 - 0x40); A.w8(0x54, 0x80); // [WF] MAIN 0x1E48FA..0x1E4917
  A.w16(0x1e, max1DD390(tdx(A), tdy(A))); // [WF] MAIN 0x1E490F..0x1E4933
  const B = copyRec(mem, p); // [WF] MAIN 0x1E4931..0x1E493E: copy B at [ESP+0x5C]
  B.w8(0x1a, c8 + 0x40); B.w8(0x5a, c8 + 0x40); B.w8(0x54, 0x80); // [WF] MAIN 0x1E4946..0x1E497A
  B.w16(0x1e, max1DD390(tdx(B), tdy(B))); // [WF] MAIN 0x1E495E..0x1E4989
  mem.w8(p + 0x19, 0); // [WF] MAIN 0x1E4990
  let aIter = 0, bIter = 0, aDist = 0, bDist = 0; // [ESP+0xB8], [ESP+0xBC], [ESP+0xC0], EBP
  const sameCell = (rec) => mem.s16(p + 0x2e) >> 8 === rec.s16(4) >> 8 && mem.s16(p + 0x30) >> 8 === rec.s16(6) >> 8;
  const advance = (rec) => { // [WF] MAIN 0x1E49DA..0x1E4A40 / 0x1E4AB0..0x1E4B10
    const d = rec.u8(0x1a);
    rec.w16(4, s16(rec.s16(4) + ((cosT(ctx, d) << 7) >> 8))); // SHL 7; SAR 8
    rec.w16(6, s16(rec.s16(6) + ((sinT(ctx, d) << 7) >> 8)));
    rec.w16(8, rec.u16(8) + g.g212158); // ADD DX,[0x212158] (left by the last 0x1E3EA0)
    return max1DD390(tdx(rec), tdy(rec));
  };
  const left = () => { mem.w8(p + 0x19, 0xe); mem.w8(p + 0x1a, mem.u8(p + 0x5a) + 0x40); };
  const right = () => { mem.w8(p + 0x19, 0xf); mem.w8(p + 0x1a, mem.u8(p + 0x5a) - 0x40); };
  for (let it = 0; it < 0x20; it++) { // [WF] MAIN 0x1E4B39..0x1E4B3D
    turn1E4DE0(mem, ctx, B, -0x40); // [WF] MAIN 0x1E4994..0x1E499B
    if (sameCell(B)) return left(); // [WF] MAIN 0x1E49A3..0x1E49D2
    let d = advance(B);
    if (d < B.u16(0x1e)) { B.w16(0x1e, d); bDist = d; bIter = it; } // [WF] MAIN 0x1E4A48..0x1E4A5D
    turn1E4DE0(mem, ctx, A, 0x40); // [WF] MAIN 0x1E4A64..0x1E4A6B
    if (sameCell(A)) return right(); // [WF] MAIN 0x1E4A73..0x1E4AA2
    d = advance(A);
    if (d < A.u16(0x1e)) { A.w16(0x1e, d); aDist = d; aIter = it; } // [WF] MAIN 0x1E4B18..0x1E4B32
  }
  if (mem.u8(p + 0x19) !== 0) return; // [WF] MAIN 0x1E4B43
  if (aIter === 0) return left(); // [WF] MAIN 0x1E4B4D..0x1E4B61
  if (bIter === 0) return right(); // [WF] MAIN 0x1E4B6F..0x1E4B83
  if (aIter > bIter) { // [WF] MAIN 0x1E4B91
    if (bDist <= aDist) return left(); // [WF] MAIN 0x1E4B95..0x1E4BA9
    return (aIter - bIter) << 7 >= bDist - aDist ? left() : right(); // [WF] MAIN 0x1E4BB7..0x1E4BD7
  }
  if (bDist >= aDist) return right(); // [WF] MAIN 0x1E4BE5..0x1E4BF9
  return (bIter - aIter) << 7 >= aDist - bDist ? right() : left(); // [WF] MAIN 0x1E4C07..0x1E4C1D
}

// 0x1E7260 (state 29): roam at speed 0x10 along the heading with a random wobble
function roam1E7260(mem, ctx, p) {
  mem.w8(p + 0x54, 0x10); // [WF] MAIN 0x1E7266
  move1DD3C0(ctx, 0x10, mem.u8(p + 0x1a)); // [WF] MAIN 0x1E726A..0x1E72AA (inlined 0x1DD3C0)
  if (step1E3CA0(mem, ctx, p) & 0xffff) side1E4700(mem, ctx, p, 10); // [WF] MAIN 0x1E72B1..0x1E72C1
  const zl = tdiv2(mem.s16(p + 8) - 1, 7); // [WF] MAIN 0x1E7314..0x1E7323
  const tile = mapTile(ctx, mem.s16(p + 4), mem.s16(p + 6), zl, 0x1e7328); // [WF] MAIN 0x1E72C9..0x1E7328 (raw tile byte)
  const dir = mem.u8(p + 0x1a);
  if ((tile === 0x80 && dir >= 0x80) || (tile === 0x81 && dir >= 0x40 && dir <= 0xc0)) { // [WF] MAIN 0x1E732A..0x1E7355
    mem.w8(p + 0x1a, tile === 0x80 ? 0xc0 : 0x80); // [WF] MAIN 0x1E7340 / 0x1E7357
    mem.w8(p + 0x19, 0x29); // [WF] MAIN 0x1E735B
    mem.w16(p + 0x42, 0x64); // [WF] MAIN 0x1E735F
  }
  const r = random1C4E50(mem, 3); // [WF] MAIN 0x1E7365..0x1E7367
  mem.w8(p + 0x1a, mem.u8(p + 0x1a) + u8(r - 1)); // [WF] MAIN 0x1E736F..0x1E737C
  mem.w8(p + 0xb, mem.u8(p + 0xb) | 0x10); // [WF] MAIN 0x1E7374..0x1E7380
  frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E7383
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E738C..0x1E7394
}

// 0x1E5FF0 (state 1): next command of the ped's list at 0x22FCA0 + [+0x26]
// (records: +0 next, +2 arg, +4/+5/+6 tile x/y/z, +7 code)
// SCRIPT_BASE = g.x22fca0 // [WF] MAIN 0x1E601B
function script1E5FF0(mem, ctx, p) {
  const dx = mem.u16(p + 0x26); // [WF] MAIN 0x1E5FF7
  if (dx !== 0) { // [WF] MAIN 0x1E5FFF
    if (ctx.g.g214B7E === undefined) throw new Unported(0x1e6008, "[0x214B7E] not supplied");
  }
  if (dx === 0) { mem.w8(p + 0x54, 0); return undefined; } // [WF] MAIN 0x1E5FFB / 0x1E6002 (EAX unchanged)
  if (ctx.g.g214B7E !== 0) { mem.w8(p + 0x54, 0); return undefined; } // [WF] MAIN 0x1E6010 (AH = [0x214B7E], AL from the caller: not modelled)
  const r = mem.g.x22fca0 + dx; // [WF] MAIN 0x1E6016..0x1E601B
  const k = u8(mem.u8(r + 7) - 1); // [WF] MAIN 0x1E6021..0x1E6024
  const t = k < ctx.tables.t5ff0.length ? ctx.tables.t5ff0[k] : 0x1e613f; // [WF] MAIN 0x1E6026..0x1E6033 (CMP 0xA, JA -> 0x1E613F); [WF] DD 0x1E8E96 CMP AL,0xB
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E5FFB
  const set = (st, s58) => { mem.w8(p + 0x19, st); if (s58 !== undefined) mem.w8(p + 0x58, s58); };
  switch (t) {
    case 0x1e603b: // [WF] MAIN 0x1E603B..0x1E606D: walk to the tile centre (state 3)
      set(3, 3);
      mem.w16(p + 0x2e, (mem.u8(r + 4) << 7) + 0x40);
      mem.w16(p + 0x30, (mem.u8(r + 5) << 7) + 0x40);
      mem.w16(p + 0x32, mem.u8(r + 6) << 7);
      break;
    case 0x1e60df: set(0, 0); lose1C44F0(ctx); break; // [WF] MAIN 0x1E60DF..0x1E60EC: command 7, mission lost (DD 0x1E8F52 -> 0x1C5D50)
    case 0x1e60ee: set(0, 0); win1C4540(ctx); break; // [WF] MAIN 0x1E60EE..0x1E60FB: command 11, mission won (DD 0x1E8F64 -> 0x1C5DA0)
    case 0x1e6076: // [WF] MAIN 0x1E6076..0x1E608D
      if (mem.u16(p + 0x24) !== 0) break;
      set(5, 6); mem.w16(p + 0x2c, mem.u16(r + 2));
      break;
    case 0x1e6096: set(7, 7); break; // [WF] MAIN 0x1E6096..0x1E609A
    case 0x1e60a3: set(0xc, 0xc); mem.w16(p + 0x2c, mem.u16(r + 2)); break; // [WF] MAIN 0x1E60A3..0x1E60AF
    case 0x1e60b8: set(0xd, 0xd); mem.w16(p + 0x2c, mem.u16(r + 2)); break; // [WF] MAIN 0x1E60B8..0x1E60C4
    case 0x1e60cd: set(5, 5); mem.w16(p + 0x2c, mem.u16(r + 2)); break; // [WF] MAIN 0x1E60CD..0x1E60D9
    case 0x1e60fd: // [WF] MAIN 0x1E60FD..0x1E6123: watch a 5-wide window (state 40)
      set(0x28, 0x28);
      mem.w16(p + 0x2e, mem.u8(r + 4) >> 1);
      mem.w16(p + 0x30, mem.u8(r + 5) >> 1);
      mem.w16(p + 0x32, mem.u8(r + 6) << 7);
      break;
    case 0x1e6129: mem.w16(p + 0x26, 0); set(0x1d); break; // [WF] MAIN 0x1E6129..0x1E612F (roam, state 29)
    case 0x1e6135: mem.w16(p + 0x2c, 0x32); set(0x2a); break; // [WF] MAIN 0x1E6135..0x1E613B
    case 0x1e613f: break;
    case (0xdd000000 | 0x1e8fbd) >>> 0: { // DD-only command 12: [WF] DD 0x1E8FBD..0x1E900D call in an air raid
      // at the record's tile (+4/+5/+6 << 7), or at the thing linked at +2 when all three are 0
      let x, y, z;
      if (mem.u8(r + 4) === 0 && mem.u8(r + 5) === 0 && mem.u8(r + 6) === 0) { // [WF] DD 0x1E8FBD..0x1E8FCD
        const th = mem.g.x22013e + mem.u16(r + 2); // [WF] DD 0x1E8FCF..0x1E8FD5
        x = mem.s16(th + 4); y = mem.s16(th + 6); z = mem.s16(th + 8); // [WF] DD 0x1E8FDA..0x1E8FE4
      } else {
        x = s16(mem.u8(r + 4) << 7); y = s16(mem.u8(r + 5) << 7); z = s16(mem.u8(r + 6) << 7); // [WF] DD 0x1E8FEA..0x1E9006 (SHL 7; CWDE)
      }
      airRaid1D4250(mem, ctx, x, y, z); // [WF] DD 0x1E9008
      const next = mem.u16(r); // [WF] DD 0x1E9010
      mem.w16(p + 0x26, next !== 0 ? next : mem.u16(p + 0x28)); // [WF] DD 0x1E9013..0x1E9024
      return next === 0 ? mem.u16(p + 0x28) : 0xa8; // EAX: AX = +0x28 (DD 0x1E9018) or 0x1D4250's 0xA8 (DD 0x1D44D0)
    }
    default: throw new Unported(t, "0x1E5FF0 table");
  }
  const next = mem.u16(r); // [WF] MAIN 0x1E613F
  mem.w16(p + 0x26, next !== 0 ? next : mem.u16(p + 0x28)); // [WF] MAIN 0x1E6142..0x1E6153 (loop back to +0x28)
  // drafts/ai2: EAX at return. AX = +0x28 when the list loops back (0x1E6147), else
  // EAX = k (0x1E602E AND EAX,0xFF; or AL = k, AH = [0x214B7E] = 0 on the JA path) for the
  // cases that do not touch EAX (0x1E6129, 0x1E6135, 0x1E613F); other cases are not modelled.
  if (next === 0) return mem.u16(p + 0x28); // [WF] MAIN 0x1E6147
  return t === 0x1e6129 || t === 0x1e6135 || t === 0x1e613f ? k : undefined; // [WF] MAIN 0x1E6021..0x1E602E
}

// DD 0x1D4250(x, y, z) (DD only; z unused): an air raid of five effects in state 0x3C at
// height 0x700, coming in from the map quadrant's far side: heading byte d = random(0x100) % 0x41
// + 0x80 / 0xC0 / 0x40 / 0 (x < 0x4000 / y < 0x3000 quadrants), lead record 40 * (cos d, sin d)
// short of (x, y) with +0xB |= 0x40, then two pairs at d -+ 0x60, 0x2BC and 0x578 out from it.
function airRaid1D4250(mem, ctx, x, y) {
  const r = random1C4E50(mem, 0x100) & 0xff; // [WF] DD 0x1D425E..0x1D4263 (AL)
  let d = r % 0x41; // [WF] DD 0x1D427D..0x1D4287 (IDIV 0x41, EDX)
  if (s16(x) < 0x4000) d += s16(y) < 0x3000 ? 0x80 : 0xc0; // [WF] DD 0x1D426B..0x1D42A1
  else d += s16(y) < 0x3000 ? 0x40 : 0; // [WF] DD 0x1D42A9..0x1D42D3
  d &= 0xff; // [WF] DD 0x1D42D5 (stored as a byte)
  const sx = (cosT(ctx, d) * 5 << 11) >> 8, sy = (sinT(ctx, d) * 5 << 11) >> 8; // [WF] DD 0x1D42DF..0x1D4314
  const esi = (s16(x) - sx) | 0, ebx = (s16(y) - sy) | 0; // [WF] DD 0x1D42F3..0x1D4317
  const spawn = (ex, ey, lead) => {
    const o = allocEffect(mem.level, s16(ex), s16(ey), 0x700); // [WF] DD 0x1DB8C0 (= base 0x1D9420)
    if (!o) return;
    const e = mem.base + o;
    mem.w8(e + 0x19, 0x3c); // [WF] DD 0x1D433A / 0x1D43A0 / 0x1D4400 / 0x1D4460 / 0x1D44C0
    mem.w8(e + 0x1a, d); // [WF] DD 0x1D433E / 0x1D43AD / 0x1D440D / 0x1D446D / 0x1D44CD
    mem.w16(e + 0x1c, 0); // [WF] DD 0x1D4344 / 0x1D43A7 / 0x1D4407 / 0x1D4467 / 0x1D44C7
    if (lead) mem.w8(e + 0xb, mem.u8(e + 0xb) | 0x40); // [WF] DD 0x1D4341..0x1D434D
  };
  spawn(esi, ebx, true); // [WF] DD 0x1D4319..0x1D432B
  for (const [turn, k] of [[-0x60, 0x2bc], [0x60, 0x2bc], [-0x60, 0x578], [0x60, 0x578]]) { // [WF] DD 0x1D4350 / 0x1D43B0 / 0x1D4410 / 0x1D4470
    const a = (d + turn) & 0xff; // [WF] e.g. DD 0x1D4356..0x1D435D
    spawn((Math.imul(cosT(ctx, a), k) >> 8) + s16(esi), (Math.imul(sinT(ctx, a), k) >> 8) + s16(ebx), false); // [WF] e.g. DD 0x1D4362..0x1D4394
  }
  return 0xa8; // [WF] DD 0x1D44D0
}

// Rebuild the 0x2146A4 list exactly as the 0x1E8140 loop's 0x1E5E20 calls would,
// from a block snapshot (bootstrap only; see NOTES.md).
export function rebuildList(mem, ctx) {
  ctx.g.list.count = 0;
  for (let p = mem.g.x220140; p >>> 0 < ctx.g.pedEnd >>> 0; p += PED_STRIDE)
    if (mem.u8(p + 0x18) !== 0) list1E5E20(mem, ctx, p);
}

// ================================================== hit / knockback (drafts/agent1822)
// 0x1E6F30 (state 18): just hit. Face away from the shooter (+0x16 thing link)
// and fall through into the knockback slide 0x1E6DF0 (state 22) at speed 0x54.
function hit1E6F30(mem, ctx, p) {
  if (mem.s16(p + 0x14) < 0) mem.w16(p + 0xa, mem.u16(p + 0xa) | 0x108); // [WF] MAIN 0x1E6F36..0x1E6F3D (CMP word,0; JGE)
  mem.w8(p + 0x46, 0); // [WF] MAIN 0x1E6F43
  mem.w8(p + 0x54, 0x54); // [WF] MAIN 0x1E6F47
  const t = mem.g.x22013e + mem.u16(p + 0x16); // [WF] MAIN 0x1E6F4B..0x1E6F55
  mem.w8(p + 0x19, 0x16); // [WF] MAIN 0x1E6F51
  const dy = s16(mem.u16(p + 6) - mem.u16(t + 6)); // [WF] MAIN 0x1E6F5A..0x1E6F62 (16-bit SUB, MOVSX)
  const dx = s16(mem.u16(p + 4) - mem.u16(t + 4)); // [WF] MAIN 0x1E6F65..0x1E6F70 (SUB EDX,EDI; MOVSX EAX,DX: low word only)
  // 0x1DD490(dx, dy) = 0x203B09(movsx dx, movsx dy)  [WF] MAIN 0x1DD490..0x1DD4A4
  mem.w8(p + 0x1a, atan203B09(ctx.exe, dx, dy)); // [WF] MAIN 0x1E6F74..0x1E6F7D (AL)
  knock1E6DF0(mem, ctx, p); // [WF] MAIN 0x1E6F7C..0x1E6F80
}

// 0x1E6DF0 (state 22): slide along +0x1A at a halving speed; when the frame
// sequence ends, die (state 24) if health +0x14 < 0, else turn back and stop.
function knock1E6DF0(mem, ctx, p) {
  mem.w8(p + 0xb, mem.u8(p + 0xb) | 2); // [WF] MAIN 0x1E6DF6..0x1E6DFF
  const dir = mem.u8(p + 0x1a); // [WF] MAIN 0x1E6DFC..0x1E6E09 (pushed zero-extended)
  const r = random1C4E50(mem, mem.u8(p + 0x54)); // [WF] MAIN 0x1E6E0A..0x1E6E15 random(+0x54)
  const speed = (((r & 0xffff) + 2) >> 1) + mem.u8(p + 0x54); // [WF] MAIN 0x1E6E1A..0x1E6E30 (non-negative: SAR 31 = 0)
  move1DD3C0(ctx, speed & 0xffff, dir); // [WF] MAIN 0x1E6E35..0x1E6E3B
  mem.w8(p + 0x54, (mem.u8(p + 0x54) + 2) >> 1); // [WF] MAIN 0x1E6E40..0x1E6E55
  step1E3CA0(mem, ctx, p); // [WF] MAIN 0x1E6E54..0x1E6E58 (result ignored)
  if (s16(ctx.g.g212158) < -0x40) mem.w16(p + 0x14, mem.u16(p + 0x14) - 1); // [WF] MAIN 0x1E6E5D..0x1E6E6C (fall: DEC word +0x14)
  if (frame1DD2C0(mem, ctx, p) & 0xffff) { // [WF] MAIN 0x1E6E70..0x1E6E7C
    if (mem.s16(p + 0x14) < 0) mem.w8(p + 0x19, 0x18); // [WF] MAIN 0x1E6E7E..0x1E6E85
    else {
      mem.w8(p + 0x19, 0x16); // [WF] MAIN 0x1E6E92
      mem.w8(p + 0x1a, mem.u8(p + 0x1a) + 0x80); // [WF] MAIN 0x1E6E8B / 0x1E6E96 / 0x1E6E9F
      mem.w16(p + 0xa, mem.u16(p + 0xa) & 0xfdf7); // [WF] MAIN 0x1E6E8E / 0x1E6E99 / 0x1E6EA2
      mem.w8(p + 0x5b, mem.u8(p + 0x1a)); // [WF] MAIN 0x1E6EA6..0x1E6EAA
      stop1E4280(mem, p); // [WF] MAIN 0x1E6EAD
    }
  }
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E6EB5..0x1E6EBE
}

// ============================================== death states (drafts/peds-death)
// 0x1E7080 (state 24, dying): drop every carried weapon (0x1EE200), play the
// death animation; on its last frame go to state 26 and credit the kill (0x1E5610).
function dying1E7080(mem, ctx, p) {
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E7088
  mem.w8(p + 0xa, mem.u8(p + 0xa) | 8); // [WF] MAIN 0x1E7085 / 0x1E708C / 0x1E7090 (byte OR 8)
  drop1EE200(mem, ctx, p); // [WF] MAIN 0x1E708F..0x1E7093
  if (frame1DD2C0(mem, ctx, p) & 0xffff) { // [WF] MAIN 0x1E709B..0x1E70A7 (TEST AX,AX; JZ)
    mem.w8(p + 0x19, 0x1a); // [WF] MAIN 0x1E70AA
    kill1E5610(mem, ctx, p); // [WF] MAIN 0x1E70A9 / 0x1E70AE
  }
}

// 0x1E7100 (state 26, dead): stays put; +0x0A |= 0x108 (word), frame advance.
function dead1E7100(mem, ctx, p) {
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E7108
  if (ctx.data.build.id === "dd") mem.w16(p + 0x20, 0); // [WF] DD 0x1E9F7C (DD 0x1E9F70 also clears +0x20)
  mem.w16(p + 0xa, mem.u16(p + 0xa) | 0x108); // [WF] MAIN 0x1E7104 / 0x1E710C / 0x1E7113 (word store of DX)
  frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E7112..0x1E7117 (result unused)
}

// 0x1EE200(ped): drop the carried-weapon chain starting at +0x3A. Each weapon
// is unlinked from its owner (+0x1C next, +0x1E, +0x20 cleared, +0x0A bit 0
// cleared) and placed near the ped: low byte of x/y + random(0xFF) - 100,
// pulled back by 100 when >= 0x100 and pushed up by 100 when negative, on the
// ground height 0x1C6300 below the ped's z.
function drop1EE200(mem, ctx, p) {
  let next = mem.u16(p + 0x3a); // [WF] MAIN 0x1EE20A..0x1EE20E ([ESP] = EAX)
  if (next === 0) return; // [WF] MAIN 0x1EE211..0x1EE214
  mem.w16(p + 0x3a, 0); // [WF] MAIN 0x1EE21A
  mem.w8(p + 0x46, 0); // [WF] MAIN 0x1EE220
  mem.w16(p + 0x44, 0); // [WF] MAIN 0x1EE224 (0x1EE22A JZ reuses the 0x1EE211 flags: never taken here)
  do {
    const w = mem.g.x22013e + next; // [WF] MAIN 0x1EE230..0x1EE236
    mem.w16(w + 0x1e, 0); // [WF] MAIN 0x1EE23C
    next = mem.u16(w + 0x1c); // [WF] MAIN 0x1EE242 / 0x1EE24C
    mem.w16(w + 0x20, 0); // [WF] MAIN 0x1EE246
    mem.w16(w + 0x1c, 0); // [WF] MAIN 0x1EE252
    mem.w8(w + 0xa, mem.u8(w + 0xa) & 0xfe); // [WF] MAIN 0x1EE24F..0x1EE25B
    let dx = mem.u16(p + 4) & 0xff; // [WF] MAIN 0x1EE25E / 0x1EE267 (XOR AH,AH; upper EAX bits never reach a 16-bit result)
    let dy = mem.u16(p + 6) & 0xff; // [WF] MAIN 0x1EE269 / 0x1EE287 (AND EDI,0xFF)
    dx = s16(dx + random1C4E50(mem, 0xff) - 0x64); // [WF] MAIN 0x1EE262..0x1EE28D random(0xFF)
    dy = s16(dy + random1C4E50(mem, 0xff) - 0x64); // [WF] MAIN 0x1EE280..0x1EE2A0 random(0xFF)
    if (dx >= 0x100) dx = s16(dx - 0x64); // [WF] MAIN 0x1EE2A2..0x1EE2AE (CMP CX,0x100; JL)
    if (dy >= 0x100) dy = s16(dy - 0x64); // [WF] MAIN 0x1EE2B2..0x1EE2B9
    if (dx < 0) dx = s16(dx + 0x64); // [WF] MAIN 0x1EE2BC..0x1EE2CA (TEST DX,DX; JGE)
    if (dy < 0) dy = s16(dy + 0x64); // [WF] MAIN 0x1EE2CE..0x1EE2D3
    const x = s16((mem.u16(p + 4) & 0xff00) + dx); // [WF] MAIN 0x1EE2E5..0x1EE2F1 / 0x1EE307..0x1EE313 (XOR AL,AL; ADD; CWDE)
    const y = s16((mem.u16(p + 6) & 0xff00) + dy); // [WF] MAIN 0x1EE2DB..0x1EE2E3 / 0x1EE2FD..0x1EE305
    const z = s16(ground1C6300(mem, ctx, x, y, mem.s16(p + 8))); // [WF] MAIN 0x1EE2D6..0x1EE2FB (MOVSX z; CWDE result)
    place1DD560(mem, w, x, y, z); // [WF] MAIN 0x1EE2FC..0x1EE316
  } while (next !== 0); // [WF] MAIN 0x1EE31E..0x1EE323
}

// 0x1E5610(ped): kill bookkeeping when the ped has an attacker (+0x16).
// Only the path where the attacker is not one of the local player's four
// agents and has none of the +0x1C bits 1/2/0x10 is exercised (m3-hunt2:
// agent 0 shot by ped 10, +0x1C = 8); the other branches raise Unported.
function kill1E5610(mem, ctx, p) {
  if (mem.u16(p + 0x16) === 0) return; // [WF] MAIN 0x1E5615..0x1E561A
  const player = s16(ctx.data.u8(ctx.data.g.x214b46) | (ctx.data.u8(ctx.data.g.x214b47) << 8)); // [WF] MAIN 0x1E5620 MOVSX [0x214B46]
  // BUILD: stride
  const first = ctx.data.u8(((ctx.data.g.x2124cc + 0xb5) + Math.imul(player, ctx.data.build.player.stride)) >>> 0); // [WF] MAIN 0x1E5627..0x1E5642 (player * 1047; DD 0x42D)
  const attacker = mem.g.x22013e + mem.u16(p + 0x16); // [WF] MAIN 0x1E564B..0x1E5651
  const lo = mem.g.x220140 + first * PED_STRIDE; // [WF] MAIN 0x1E5648 / 0x1E5657
  const hi = mem.g.x220140 + (first + 4) * PED_STRIDE; // [WF] MAIN 0x1E5664..0x1E566A
  if (attacker >>> 0 >= lo >>> 0 && attacker >>> 0 < hi >>> 0) { // [WF] MAIN 0x1E565C JC / 0x1E5670 JNC
    // drafts/ai2: kill counters by the victim's +0x1C class (bytes outside the level block)
    const vc = mem.u8(p + 0x1c);
    const inc = (a) => { if (!ctx.data.setU8) throw new Unported(a, "kill counter write needs ctx.data.setU8"); ctx.data.setU8(a, (ctx.data.u8(a) + 1) & 0xff); };
    if (vc & 1) inc(mem.g.x214b24); // [WF] MAIN 0x1E5678..0x1E567E
    else if (vc & 2) inc(p >>> 0 >= lo >>> 0 && p >>> 0 < hi >>> 0 ? mem.g.x214b2a : mem.g.x214b28); // [WF] MAIN 0x1E5686..0x1E569C
    else if (vc & 0x10) inc(mem.g.x214b27); // [WF] MAIN 0x1E56A4..0x1E56AC
    else if (vc & 4) inc(mem.g.x214b25); // [WF] MAIN 0x1E56B4..0x1E56B9
    else if (vc & 8) inc(mem.g.x214b26); // [WF] MAIN 0x1E56C1..0x1E56C6
  }
  const cl = mem.u8(attacker + 0x1c); // [WF] MAIN 0x1E56CC
  if (!(cl & 0x13)) return; // [WF] MAIN 0x1E56CF..0x1E56DC (bits 1, 2, 0x10)
  if (mem.u8(p + 0x1c) & 4 && !(mem.u8(attacker + 0x1c) & 4)) { // [WF] MAIN 0x1E56DE..0x1E56E8 (drafts/ai2)
    mem.w8(attacker + 0x1d, mem.u8(attacker + 0x1d) | 2); // [WF] MAIN 0x1E56EA
    return;
  }
  mem.w8(attacker + 0x1c, mem.u8(attacker + 0x1c) | 0x40); // [WF] MAIN 0x1E56F0 (drafts/ai2)
}

// ======================================================= flee states (drafts/flee)
// 0x1E6910 (state 13): count +0x2C down; at 0 (or > 0x1F4) drop the item and stop
function wait1E6910(mem, ctx, p) {
  const dx = mem.u16(p + 0x2c); // [WF] MAIN 0x1E6916
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E691A
  if (dx === 0 || dx > 0x1f4) { // [WF] MAIN 0x1E691E..0x1E6928 (JBE unsigned)
    mem.w16(p + 0x44, 0); // [WF] MAIN 0x1E692A
    mem.w8(p + 0x46, 0); // [WF] MAIN 0x1E6931
    stop1E4280(mem, p); // [WF] MAIN 0x1E6935
  } else mem.w16(p + 0x2c, dx - 1); // [WF] MAIN 0x1E693F..0x1E6942
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E6947..0x1E694F
}

// 0x1DD490(dx, dy): 0x203B09 on the sign-extended words
const dir1DD490 = (ctx, dx, dy) => atan203B09(ctx.exe, s16(dx), s16(dy)); // [WF] MAIN 0x1DD490..0x1DD49C

// 0x1E7770 (state 34): face the threat [+0x2A] while +0x2C counts down
function face1E7770(mem, ctx, p) {
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E7777
  const t = mem.g.x22013e + mem.u16(p + 0x2a); // [WF] MAIN 0x1E777B..0x1E7785
  const n = mem.u16(p + 0x2c); // [WF] MAIN 0x1E7781
  if (n === 0 || mem.u16(t + 0x44) !== 0) { // [WF] MAIN 0x1E778A..0x1E7794
    mem.w8(p + 0x19, 0x20); // [WF] MAIN 0x1E7796
    return;
  }
  const dy = s16(mem.u16(t + 6) - mem.u16(p + 6)); // [WF] MAIN 0x1E779E..0x1E77B0
  const dx = s16(mem.u16(t + 4) - mem.u16(p + 4)); // [WF] MAIN 0x1E77A6..0x1E77B6
  mem.w8(p + 0x1a, dir1DD490(ctx, dx, dy)); // [WF] MAIN 0x1E77B8..0x1E77BD
  mem.w16(p + 0x2c, n - 1); // [WF] MAIN 0x1E77C0..0x1E77C9
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E77CD..0x1E77D5
}

// 0x1E77E0 (state 32): turn to the threat [+0x2A]; run away when close, else
// test a shot (0x1E4EE0) or walk towards it; afterwards count +0x42 down.
// 0x1E7690 (state 31, drafts/missions): run away from the attacker +0x2A at speed 0x28
// until farther than the 0x1E4090(0xA00) range, then stop.
function run1E7690(mem, ctx, p) {
  const t = mem.g.x22013e + mem.u16(p + 0x2a); // [WF] MAIN 0x1E7696..0x1E769C
  if (mem.u8(t + 0x18) === 0) { stop1E4280(mem, p); return; } // [WF] MAIN 0x1E76A2..0x1E76A6 / 0x1E7761
  const dir = atan203B09(ctx.exe, s16(mem.u16(t + 4) - mem.u16(p + 4)), s16(mem.u16(t + 6) - mem.u16(p + 6))); // [WF] MAIN 0x1E76AC..0x1E76C2
  mem.w8(p + 0x1a, (dir + 0x80) & 0xff); // [WF] MAIN 0x1E76C7..0x1E76C9
  mem.w8(p + 0x54, 0x28); // [WF] MAIN 0x1E76D9
  move1DD3C0(ctx, 0x28, mem.u8(p + 0x1a)); // [WF] MAIN 0x1E76CC..0x1E76E9
  if (step1E3CA0(mem, ctx, p) & 0xffff) side1E4700(mem, ctx, p, 0x32); // [WF] MAIN 0x1E76F1..0x1E7702
  const d = dist1CB540(ctx.exe, s16(mem.u16(t + 4) - mem.u16(p + 4)), s16(mem.u16(t + 6) - mem.u16(p + 6))) & 0xffff; // [WF] MAIN 0x1E770A..0x1E7730
  if (d > s16(ipaRatio(mem, p, 0x51, 0x50, 0xa00))) stop1E4280(mem, p); // [WF] MAIN 0x1E7728..0x1E7741 (0x1E4090; CWDE; JLE)
  frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E7749
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E7752..0x1E775B
}

function flee1E77E0(mem, ctx, p) {
  const t = mem.g.x22013e + mem.u16(p + 0x2a); // ESI  [WF] MAIN 0x1E77E8..0x1E77EE
  {
    const dy = s16(mem.u16(t + 6) - mem.u16(p + 6)); // [WF] MAIN 0x1E77F4..0x1E77FE
    const dx = s16(mem.u16(t + 4) - mem.u16(p + 4)); // [WF] MAIN 0x1E77FF..0x1E780A
    mem.w8(p + 0x1a, dir1DD490(ctx, dx, dy)); // [WF] MAIN 0x1E780C..0x1E7811
  }
  mem.w8(p + 0x46, 0); // [WF] MAIN 0x1E781B
  let keep42 = false;
  if (mem.u16(p + 0x3a) !== 0 && !(mem.u8(t + 0xb) & 1)) { // [WF] MAIN 0x1E781F..0x1E7828
    const dz = (mem.s16(t + 8) - mem.s16(p + 8)) | 0; // [WF] MAIN 0x1E782A..0x1E7832
    keep42 = Math.abs(dz) < 0x100; // [WF] MAIN 0x1E7835 0x1F17C0 abs; CMP EAX,0x100; JL
  }
  if (!keep42) mem.w16(p + 0x42, 0xffff); // [WF] MAIN 0x1E7844
  const w = pickWeapon1EE3C0(mem, ctx, p, 0) & 0xffff; // [WF] MAIN 0x1E784A..0x1E784D
  const ebp = mem.g.x22013e + w; // [WF] MAIN 0x1E7852..0x1E7855
  mem.w16(p + 0x44, w); // [WF] MAIN 0x1E785B
  if (mem.s16(ebp + 0x14) < 0) { // [WF] MAIN 0x1E785F..0x1E7869
    mem.w16(p + 0x44, 0); // [WF] MAIN 0x1E786B
    mem.w8(p + 0x46, 0); // [WF] MAIN 0x1E7871
    mem.w8(p + 0x19, 0x1f); // [WF] MAIN 0x1E7875
  }
  if (mem.u16(t + 0x24) !== 0) return fleeVehicle1E7886(mem, ctx, p, t, ebp); // [WF] MAIN 0x1E7879..0x1E7880
  const move = (dir) => { // 0x1E41B0 speed, 0x1DD3C0 move, 0x1E3CA0 commit
    mem.w8(p + 0x54, speed1E41B0(mem, ctx, p, mem.u8(p + 0x55))); // [WF] MAIN 0x1E7A03..0x1E7A10 / 0x1E7AD5..0x1E7AE2
    move1DD3C0(ctx, mem.u8(p + 0x54), dir); // [WF] MAIN 0x1E7A32 / 0x1E7AFE
    return step1E3CA0(mem, ctx, p); // [WF] MAIN 0x1E7A3B / 0x1E7B07
  };
  const dist = dist1CB540(ctx.exe, s16(mem.u16(t + 4) - mem.u16(p + 4)), s16(mem.u16(t + 6) - mem.u16(p + 6))) & 0xffff; // [WF] MAIN 0x1E79DD..0x1E79F8 (EDI)
  let tail = true; // fall into 0x1E7B1F (frame) before 0x1E7B28
  if (dist < 0x80) { // [WF] MAIN 0x1E79FD..0x1E7A01 (JNC unsigned)
    move(u8(mem.u8(p + 0x1a) + 0x80)); // [WF] MAIN 0x1E7A15..0x1E7A1C: run directly away (result ignored)
  } else {
    const v = ctx.data.u8(ctx.data.g.x20e6f2 + 2 * mem.u8(ebp + 0x19)) | (ctx.data.u8(ctx.data.g.x20e6f3 + 2 * mem.u8(ebp + 0x19)) << 8); // [WF] MAIN 0x1E7A48..0x1E7A56
    const range = s16(ipaRatio(mem, p, 0x51, 0x50, v)); // [WF] MAIN 0x1E7A5D 0x1E4090; CWDE
    if (los1E4EE0(mem, ctx, p, t, range) !== 0) { // [WF] MAIN 0x1E7A69..0x1E7A73
      const tw = mem.u16(t + 0x44);
      if (ctx.data.build.id === "dd") { if (mem.u8(t + 0xb) & 0x40) return; } // [WF] DD 0x1EA967..0x1EA96B: DD tests the threat's +0xB bit 6 instead
      else if (tw !== 0 && mem.u8(mem.g.x22013e + tw + 0x19) === 0x11) return; // [WF] MAIN 0x1E7A75..0x1E7A8B -> 0x1E7B62
      aim1E5EF0(mem, ctx, p, mem.s16(t + 4), mem.s16(t + 6), s16(mem.u16(t + 8) + 0x80)); // [WF] MAIN 0x1E7A91..0x1E7AA7
      const a = ipaRatio(mem, p, 0x49, 0x48, 0x32); // [WF] MAIN 0x1E7AB2 0x1E4150(ped, 0x32)
      mem.w8(p + 0x58, 0xd); // [WF] MAIN 0x1E7ABC
      mem.w16(p + 0x2c, 0x32 - a); // [WF] MAIN 0x1E7AB7..0x1E7AC5
      return; // [WF] MAIN 0x1E7AC9..0x1E7ACD
    }
    if (dist < 0x300) tail = false; // [WF] MAIN 0x1E7ACE..0x1E7AD3 (JC -> 0x1E7B28)
    else if (move(mem.u8(p + 0x1a)) & 0xffff) side1E4700(mem, ctx, p, 10); // [WF] MAIN 0x1E7AE7..0x1E7B17
  }
  fleeTail1E7B1F(mem, ctx, p, tail);
}
// 0x1E7B1F (frame, when `frame`) / 0x1E7B28: count +0x42 down; at < 0 wait (state 13), then the order.
function fleeTail1E7B1F(mem, ctx, p, frame) {
  if (frame) frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E7B1F..0x1E7B20
  const si = mem.s16(p + 0x42); // [WF] MAIN 0x1E7B28
  if (si < 0) { // [WF] MAIN 0x1E7B2C..0x1E7B2F
    const a = ipaRatio(mem, p, 0x49, 0x48, 0x32); // [WF] MAIN 0x1E7B34 0x1E4150(ped, 0x32)
    mem.w8(p + 0x19, 0xd); // [WF] MAIN 0x1E7B3E
    mem.w16(p + 0x2c, 0x32 - a); // [WF] MAIN 0x1E7B39..0x1E7B47
  } else if (si > 0) mem.w16(p + 0x42, si - 1); // [WF] MAIN 0x1E7B4D..0x1E7B52
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E7B56..0x1E7B5F
}

// 0x1E4EE0(ped, target, range): 1-ish (non-zero) if a shot from ped would reach
// target. Only the early-out tests are ported; the ray march (0x1C6180/0x1C8650) throws.
export function los1E4EE0(mem, ctx, p, t, range) {
  if (mem.u8(p + 0x1c) & 2) { // [WF] MAIN 0x1E4EEF
    if (thingIndexGroup(mem, p) === thingIndexGroup(mem, t)) return 0; // [WF] MAIN 0x1E4EF5..0x1E4F3B
  }
  if (mem.u8(t + 0x19) === 0x17) return 0; // [WF] MAIN 0x1E4F41
  const d = dist1CB540(ctx.exe, s16(mem.u16(t + 4) - mem.u16(p + 4)), s16(mem.u16(t + 6) - mem.u16(p + 6))); // [WF] MAIN 0x1E4F4B..0x1E4F61
  if (s16(d) >= s16(range)) return 0; // [WF] MAIN 0x1E4F69..0x1E4F70 CMP AX,CX; JGE
  const steps = tdiv2(s16(range), 7); // [WF] MAIN 0x1E4F76..0x1E4F83
  if (s16(steps) < 1) return 0; // [WF] MAIN 0x1E4F8A
  let x = mem.u16(p + 4), y = mem.u16(p + 6), z = mem.u16(p + 8); // [ESP+8] [ESP+0xC] [ESP]  [WF] MAIN 0x1E4F94..0x1E4FAC (words used)
  const dir = atan203B09(ctx.exe, s16(mem.u16(t + 4) - x), s16(mem.u16(t + 6) - y)) & 0xff; // [WF] MAIN 0x1E4FAF..0x1E4FCF [ESP+0x14]
  const flat = s16(dist1CB540(ctx.exe, s16(mem.u16(t + 4) - x), s16(mem.u16(t + 6) - y))); // [WF] MAIN 0x1E4FD3..0x1E4FEB (CWDE)
  const pitch = atan203B09(ctx.exe, s16(mem.u16(t + 8) - z), flat) & 0xff; // [WF] MAIN 0x1E4FEC..0x1E5006 [ESP+0x10]
  for (let i = 0; s16(i) < s16(steps); i++) { // [WF] MAIN 0x1E500A..0x1E5011 / 0x1E50BC..0x1E50D7
    if (solid1C6180(ctx, s16(x), s16(y), s16(z + 0x80)) & 0xffff) return 0; // [WF] MAIN 0x1E5017..0x1E5038
    const hit = thingAt1C8650(mem, ctx, p, s16(x), s16(y), s16(z), 0x80, 0x80, 0x100); // [WF] MAIN 0x1E503E..0x1E5056
    if (hit !== 0) { // [WF] MAIN 0x1E505E
      if (mem.u8(hit + 0x18) !== 1) return 0; // [WF] MAIN 0x1E5062..0x1E5066
      if (hit === t) return hit; // [WF] MAIN 0x1E5068..0x1E506A (EAX = thing)
      if (hit !== p) return hit; // [WF] MAIN 0x1E506C..0x1E506E
    }
    x = (s16(x) + ((cosT(ctx, dir) << 7) >> 8)) | 0; // [WF] MAIN 0x1E5070..0x1E508B
    y = (s16(y) + ((sinT(ctx, dir) << 7) >> 8)) | 0; // [WF] MAIN 0x1E508F..0x1E50A6
    z = (s16(z) + ((cosT(ctx, pitch) << 7) >> 8)) | 0; // [WF] MAIN 0x1E50AA..0x1E50D1 (pitch on the x table)
  }
  return 0; // [WF] MAIN 0x1E50DD
}

// 0x1E50F0(ped, target, range): target if the first thing met on the ray from ped towards
// target (steps of 0x80, range / 128 of them) is target itself, else 0. The same ray march as
// 0x1E4EE0 without its group, state and type tests. DD 0x1E7F10 is the same code (regalloc only).
export function los1E50F0(mem, ctx, p, t, range) {
  const d = dist1CB540(ctx.exe, s16(mem.u16(t + 4) - mem.u16(p + 4)), s16(mem.u16(t + 6) - mem.u16(p + 6))); // [WF] MAIN 0x1E50FF..0x1E5120
  if (s16(d) >= s16(range)) return 0; // [WF] MAIN 0x1E5123..0x1E512A CMP AX,CX; JGE
  const steps = tdiv2(s16(range), 7); // [WF] MAIN 0x1E5130..0x1E5140
  if (s16(steps) < 1) return 0; // [WF] MAIN 0x1E5144..0x1E5148
  let x = mem.u16(p + 4), y = mem.u16(p + 6), z = mem.u16(p + 8); // [WF] MAIN 0x1E5152 / 0x1E5162 / 0x1E516E (SI, BX, DI)
  const dir = atan203B09(ctx.exe, s16(mem.u16(t + 4) - x), s16(mem.u16(t + 6) - y)) & 0xff; // [WF] MAIN 0x1E514E..0x1E517A [ESP+8]
  const flat = s16(dist1CB540(ctx.exe, s16(mem.u16(t + 4) - x), s16(mem.u16(t + 6) - y))); // [WF] MAIN 0x1E517E..0x1E519E (CWDE)
  const pitch = atan203B09(ctx.exe, s16(mem.u16(t + 8) - z), flat) & 0xff; // [WF] MAIN 0x1E519F..0x1E51B4 [ESP+4]
  for (let i = 0; s16(i) < s16(steps); i++) { // [WF] MAIN 0x1E51B8..0x1E51C4 / 0x1E5235..0x1E5264
    if (solid1C6180(ctx, s16(x), s16(y), s16(z + 0x80)) & 0xffff) return 0; // [WF] MAIN 0x1E51CA..0x1E51E6
    const hit = thingAt1C8650(mem, ctx, p, s16(x), s16(y), s16(z), 0x80, 0x80, 0x100); // [WF] MAIN 0x1E51EC..0x1E5207
    if (hit !== 0) return hit === t ? hit : 0; // [WF] MAIN 0x1E520A..0x1E5214
    y = (s16(y) + ((sinT(ctx, dir) << 7) >> 8)) | 0; // [WF] MAIN 0x1E5216..0x1E5236
    x = (s16(x) + ((cosT(ctx, dir) << 7) >> 8)) | 0; // [WF] MAIN 0x1E521C / 0x1E5241..0x1E5257
    z = (s16(z) + ((cosT(ctx, pitch) << 7) >> 8)) | 0; // [WF] MAIN 0x1E523D..0x1E525F (pitch on the x table)
  }
  return 0; // [WF] MAIN 0x1E526A
}

// 0x1C8650(shooter, x, y, z, w, h, d): first thing in the grid cells covering
// [x-w, x+w] x [y-h, y+h] whose box contains the point; 0 if none. Per-type
// tests through the table 0x1C8580 (types 0..5); type 5 (0x1C8A7A) throws.
const half = (v) => Math.trunc(s16(v) / 2); // MOVSX; SAR 31; SUB; SAR 1
function thingAt1C8650(mem, ctx, e, x, y, z, w, h, d) {
  x = s16(x); y = s16(y); z = s16(z); w = s16(w); h = s16(h); d = s16(d);
  if (y - h <= 0) return 0; // [WF] MAIN 0x1C8676..0x1C8680
  const hw = half(w), hh = half(h);
  const box = (t, ex, ez = 0x100) => { // |dx| within hw+ex, |dy| within hh+ex, tz + ez >= z, tz <= z + d
    const tx = mem.s16(t + 4), ty = mem.s16(t + 6), tz = mem.s16(t + 8);
    return tx + ex >= x - hw && tx - ex <= x + hw && ty + ex >= y - hh && ty - ex <= y + hh && tz + ez >= z && tz <= z + d;
  };
  for (let xs = ((x - w) | 0) & 0xff00; (((x + w) | 0) & 0xff00) >= xs; xs = (xs + 0x100) | 0) { // [WF] MAIN 0x1C8686..0x1C869C / 0x1C915E..0x1C917C
    const col = (xs >> 8) & 0x7f; // [WF] MAIN 0x1C86B7..0x1C86C0
    for (let ys = ((y - h) | 0) & 0xff00; (((y + h) | 0) & 0xff00) >= ys; ys = (ys + 0x100) | 0) { // [WF] MAIN 0x1C86A4..0x1C86B3 / 0x1C913D..0x1C9158
      let link = mem.u16(mem.g.x21813e + 2 * (((ys & 0x7f00) >> 1) | col)); // [WF] MAIN 0x1C86C9..0x1C86DA
      let n = 0; // [ESP+0x80]
      while (link !== 0) { // [WF] MAIN 0x1C86E9 / 0x1C9134
        const t = mem.g.x22013e + link; // [WF] MAIN 0x1C86F2..0x1C86FC
        if (t !== e && !(mem.u8(t + 0xb) & 1)) { // [WF] MAIN 0x1C8702..0x1C870E
          const type = mem.u8(t + 0x18); // [WF] MAIN 0x1C8714
          if (type === 1) { // [WF] MAIN 0x1C872C
            let ok = !(mem.u8(t + 0xa) & 1); // [WF] MAIN 0x1C8736
            if (ok && mem.u8(e + 0x1c) & 2) ok = thingIndexGroup(mem, e) !== thingIndexGroup(mem, t); // [WF] MAIN 0x1C8740..0x1C87A1
            if (ok && mem.u8(e + 0x1c) & 0xc && mem.u8(t + 0x1c) & 0xc) ok = false; // [WF] MAIN 0x1C87A7..0x1C87B5
            if (ok && e === mem.g.x22013e + mem.u16(t + 0x20)) ok = false; // [WF] MAIN 0x1C87BB..0x1C87D4
            if (ok && box(t, 0x20)) return t; // [WF] MAIN 0x1C87DA..0x1C889F
          } else if (type === 4) { // [WF] MAIN 0x1C88AC
            if (mem.u8(t + 0x19) === 0xc && !(mem.u8(t + 0xa) & 1) && box(t, 0x40)) return t; // [WF] MAIN 0x1C88AC..0x1C8981
          } else if (type === 2) { // [WF] MAIN 0x1C898E
            if (box(t, 0x80) && mem.u16(t + 0x1c) !== u16(e - mem.g.x22013e)) return t; // [WF] MAIN 0x1C898E..0x1C8A6D
          } else if (type === 5) {
            const st = mem.u8(t + 0x19); // [WF] MAIN 0x1C8A7A..0x1C8A80 (JA -> skip when > 0x2A)
            const target = st <= 0x2a ? ctx.tables.t8650o[st] : 0x1c911c; // [WF] MAIN 0x1C8A8A
            // drafts/ai2: per-state boxes (x/y margin, z height) of table 0x1C8598; a hit returns the object
            const T5 = { 0x1c8a92: [0x40, 0x100], 0x1c8b66: [0x20, 0x190], 0x1c8c3a: [0x80, 0x180], 0x1c8d16: [0x40, 0x170], // [WF] MAIN 0x1C8A92..0x1C8B59 / 0x1C8B66..0x1C8C2D / 0x1C8C3A..0x1C8D09 / 0x1C8D16..0x1C8DD9
              0x1c8de6: [0x40, 0x100], 0x1c8eb0: [0x40, 0x100], 0x1c8f80: [0x80, 0x100], 0x1c905c: [0x80, 0x100] }; // [WF] MAIN 0x1C8DE6..0x1C8EA3 / 0x1C8EB0..0x1C8F73 / 0x1C8F80..0x1C904F / 0x1C905C..0x1C911A (JLE -> 0x1C9184)
            if (target !== 0x1c911c) {
              const b = T5[target];
              if (!b) throw new Unported(target, `0x1C8650 type-5 state ${st}`);
              if (box(t, b[0], b[1])) return t;
            }
          } // types 0, 3, > 5: skip  [WF] MAIN 0x1C871A / table 0x1C8580
        }
        n++; // [WF] MAIN 0x1C911C..0x1C9127
        link = mem.u16(t); // [WF] MAIN 0x1C9124
        if ((n & 0xffff) >= 0x400) break; // [WF] MAIN 0x1C912E..0x1C9132
      }
    }
  }
  return 0; // [WF] MAIN 0x1C9182
}

// 0x1E5EF0(ped, x, y, z): aim the held weapon at (x, y, z): heading +0x1A,
// pitch +0x1B, state 43 (fire), +0xA |= 8, reload delay 0x1EE020, animation 0x1D0D40.
function aim1E5EF0(mem, ctx, p, x, y, z) {
  const w = mem.u16(p + 0x44); // [WF] MAIN 0x1E5EF7
  if (w === 0 || mem.s16(mem.g.x22013e + w + 0x14) < 0) return; // [WF] MAIN 0x1E5EFB..0x1E5F14
  const dy = s16(y - mem.u16(p + 6)); // [WF] MAIN 0x1E5F1A..0x1E5F2A
  const dx = s16(x - mem.u16(p + 4)); // [WF] MAIN 0x1E5F16..0x1E5F2E
  mem.w8(p + 0x1a, atan203B09(ctx.exe, dx, dy)); // [WF] MAIN 0x1E5F32..0x1E5F3C
  const d = s16(dist1CB540(ctx.exe, dx, dy)); // [WF] MAIN 0x1E5F3F..0x1E5F47
  const dz = s16(z - (mem.u16(p + 8) + 0x80)); // [WF] MAIN 0x1E5F4B..0x1E5F5A
  const pitch = atan203B09(ctx.exe, dz, d); // [WF] MAIN 0x1E5F5E
  mem.w8(p + 0x19, 0x2b); // [WF] MAIN 0x1E5F63
  mem.w8(p + 0x1b, pitch); // [WF] MAIN 0x1E5F6D
  mem.w8(p + 0xa, mem.u8(p + 0xa) | 8); // [WF] MAIN 0x1E5F6A..0x1E5F74
  if (ctx.data.build.id === "dd") {
    // [WF] DD 0x1E8DC1..0x1E8DE0 (0x1E8D40): word +0x40 = x SAR (((y SAR 8) SHL 7) + 8) & 31 (x86 count mask)
    mem.w16(p + 0x40, (x >> (((((y << 16) >> 24) << 7) + 8) & 0x1f)) & 0xffff);
  }
  delay1EE020(mem, ctx, p); // [WF] MAIN 0x1E5F77
  anim1D0D40(mem, ctx, p); // [WF] MAIN 0x1E5F80
}

// 0x1EE020(ped): +0x46 = byte [0x20E72E + type of the held weapon] (if held and +0x14 >= 0)
function delay1EE020(mem, ctx, p) {
  const w = mem.u16(p + 0x44); // [WF] MAIN 0x1EE025
  if (w === 0) return; // [WF] MAIN 0x1EE029
  const t = mem.g.x22013e + w; // [WF] MAIN 0x1EE02E..0x1EE033
  if (mem.s16(t + 0x14) < 0) return; // [WF] MAIN 0x1EE038
  mem.w8(p + 0x46, ctx.data.u8(ctx.data.g.x20e72e + mem.u8(t + 0x19))); // [WF] MAIN 0x1EE03F..0x1EE04D (MAIN data object)
}

// ============================================ items, followers, auto-fire (drafts/peds-static)
// u16 [0x20E6F2 + 2*type]: weapon range (MAIN data object).
const weaponRange = (ctx, type) => ctx.data.u8(ctx.data.g.x20e6f2 + 2 * type) | (ctx.data.u8(ctx.data.g.x20e6f3 + 2 * type) << 8);
// byte [0x20E6B6 + type]: weapon class (0x1EE100's table), read from the executable image.
const weaponClassOf = (ctx, type) => ctx.exe.u8(ctx.exe.g.x20e6b6 + type);

// 0x1E6750 (state 9): pick up the item +0x2C once standing on it: clamp its +0x14 to the
// type's maximum (u16 [0x20E76A + 2*type]), append it to the carried chain (+0x3A, next
// +0x1C, back link +0x1E), mark it carried (+0xA |= 1, owner +0x20), then stop.
// DD 0x1E9610 is the same code.
export function pickup1E6750(mem, ctx, p) {
  const t = mem.g.x22013e + mem.u16(p + 0x2c); // [WF] MAIN 0x1E6757..0x1E6761
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E675D
  if (mem.u16(p + 4) !== mem.u16(t + 4) || mem.u16(p + 6) !== mem.u16(t + 6) || // [WF] MAIN 0x1E6767..0x1E6779
    Math.abs(mem.s16(p + 8) - mem.s16(t + 8)) > 0x80) { // [WF] MAIN 0x1E677B..0x1E6793 (0x1F17C0; JLE)
    mem.w8(p + 0x19, 5); mem.w8(p + 0x58, 9); // [WF] MAIN 0x1E6795..0x1E6799: walk there first
    return;
  }
  if (mem.u8(t + 0xa) & 1) return stop1E4280(mem, p); // [WF] MAIN 0x1E67A1..0x1E67A8 -> 0x1E6862 (taken already)
  if (!(frame1DD2C0(mem, ctx, p) & 0xffff)) return; // [WF] MAIN 0x1E67AD..0x1E67B9
  const di = mem.s16(t + 0x14); // [WF] MAIN 0x1E67BF
  mem.w16(t + 0x1c, 0); // [WF] MAIN 0x1E67C3
  if (di >= 0) { // [WF] MAIN 0x1E67C9..0x1E67CC
    const type = mem.u8(t + 0x19); // [WF] MAIN 0x1E67D0
    const max = ctx.data.u8(ctx.data.g.x20e76a + 2 * type) | (ctx.data.u8(ctx.data.g.x20e76a + 2 * type + 1) << 8); // [WF] MAIN 0x1E67D5
    if (di > max) mem.w16(t + 0x14, max); // [WF] MAIN 0x1E67DD..0x1E67E7 (MOVSX vs zero-extended; JLE)
  }
  const self = (t - mem.g.x22013e) & 0xffff;
  if (mem.u16(p + 0x3a) !== 0) { // [WF] MAIN 0x1E67EB..0x1E67F0
    let e = mem.g.x22013e + mem.u16(p + 0x3a); // [WF] MAIN 0x1E67F2..0x1E67F8
    while (mem.u16(e + 0x1c) !== 0) e = mem.g.x22013e + mem.u16(e + 0x1c); // [WF] MAIN 0x1E67FD..0x1E6817
    mem.w16(t + 0x1e, e - mem.g.x22013e); // [WF] MAIN 0x1E6819..0x1E6821
    mem.w16(e + 0x1c, self); // [WF] MAIN 0x1E6825..0x1E682D
  } else {
    mem.w16(t + 0x1e, p - mem.g.x22013e); // [WF] MAIN 0x1E6833..0x1E683A
    mem.w16(p + 0x3a, self); // [WF] MAIN 0x1E683E..0x1E6845
  }
  mem.w8(t + 0xa, mem.u8(t + 0xa) | 1); // [WF] MAIN 0x1E6849..0x1E6856
  mem.w16(t + 0x20, p - mem.g.x22013e); // [WF] MAIN 0x1E684C..0x1E6859
  mem.w8(p + 0x1a, 0x20); // [WF] MAIN 0x1E685E
  stop1E4280(mem, p); // [WF] MAIN 0x1E6862
}

// 0x1EE160(ped): unlink the held item +0x44 from the carried chain (head +0x3A when its back
// link +0x1E is the ped), clear its links and carried bit; +0x46 = 0, +0x44 = 0.
// DD 0x1F1120 is the same code.
export function drop1EE160(mem, p) {
  const bx = mem.u16(p + 0x44); // [WF] MAIN 0x1EE166
  if (bx !== 0) { // [WF] MAIN 0x1EE16A..0x1EE16D
    const t = mem.g.x22013e + bx; // [WF] MAIN 0x1EE173..0x1EE178
    const owner = mem.g.x22013e + mem.u16(t + 0x1e); // [WF] MAIN 0x1EE17D..0x1EE183
    const next = mem.u16(t + 0x1c);
    if (p === owner) { // [WF] MAIN 0x1EE189..0x1EE18B: first in the chain
      if (next !== 0) mem.w16(mem.g.x22013e + next + 0x1e, mem.u16(t + 0x1e)); // [WF] MAIN 0x1EE18D..0x1EE1A5
      mem.w16(p + 0x3a, mem.u16(t + 0x1c)); // [WF] MAIN 0x1EE1A9..0x1EE1AD
    } else {
      mem.w16(owner + 0x1c, next); // [WF] MAIN 0x1EE1B3..0x1EE1B7
      if (next !== 0) mem.w16(mem.g.x22013e + next + 0x1e, mem.u16(t + 0x1e)); // [WF] MAIN 0x1EE1BB..0x1EE1CF
    }
    mem.w16(t + 0x1e, 0); // [WF] MAIN 0x1EE1D3
    mem.w16(t + 0x1c, 0); // [WF] MAIN 0x1EE1D9
    mem.w16(t + 0x20, 0); // [WF] MAIN 0x1EE1E2
    mem.w8(t + 0xa, mem.u8(t + 0xa) & 0xfe); // [WF] MAIN 0x1EE1DF..0x1EE1EB
  }
  mem.w8(p + 0x46, 0); // [WF] MAIN 0x1EE1EE
  mem.w16(p + 0x44, 0); // [WF] MAIN 0x1EE1F2
}

// 0x1E7150 (state 28): auto-fire. With a held weapon (DD: of non-zero class), swap an empty
// one (0x1EE3C0; stop when there is none other), then aim at the first ped of another group
// that a shot reaches (0x1E5700, range = 0x1E4090(type range / 256) * 256 kept in word
// [0x21215E]); frame; stop when +0x42 is 0, count it down; the order.
function autofire1E7150(mem, ctx, p) {
  mem.w8(p + 0x54, 0); // [WF] MAIN 0x1E715A
  const edi = ipaRatio(mem, p, 0x4d, 0x4c, 0x64); // [WF] MAIN 0x1E7157..0x1E7166 (0x1E40F0(ped, 0x64))
  const dx = mem.u16(p + 0x44); // [WF] MAIN 0x1E7168
  mem.w8(p + 0x46, 0); // [WF] MAIN 0x1E716C
  if (dx !== 0) aim: { // [WF] MAIN 0x1E7170..0x1E7173
    const w = mem.g.x22013e + dx; // [WF] MAIN 0x1E7179..0x1E717E (ESI: the weapon held on entry)
    if (ctx.data.build.id === "dd" && weaponClassOf(ctx, mem.u8(w + 0x19)) === 0) break aim; // [WF] DD 0x1EA014..0x1EA020
    if (mem.s16(w + 0x14) < 0) { // [WF] MAIN 0x1E7184..0x1E7189
      const ax = pickWeapon1EE3C0(mem, ctx, p, 0) & 0xffff; // [WF] MAIN 0x1E718B..0x1E7193
      if (ax === mem.u16(p + 0x44)) stop1E4280(mem, p); // [WF] MAIN 0x1E719A..0x1E71A0
      else mem.w16(p + 0x44, ax); // [WF] MAIN 0x1E71AA
    }
    const r = ipaRatio(mem, p, 0x51, 0x50, weaponRange(ctx, mem.u8(w + 0x19)) >> 8); // [WF] MAIN 0x1E71AE..0x1E71D6 (0x1E4090; non-negative /256)
    const range = (r << 8) & 0xffff; // [WF] MAIN 0x1E71DB / 0x1E71E1 word [0x21215E]
    ctx.data.setU8(ctx.data.g.x21215e, range); ctx.data.setU8(ctx.data.g.x21215e + 1, range >> 8); // [WF] MAIN 0x1E71E1; DD 0x1EA07E (0x21ABB4)
    const t = find1E5700(mem, ctx, p, s16(range), s16(edi)); // [WF] MAIN 0x1E71E7..0x1E71F4
    if (t !== 0) aim1E5EF0(mem, ctx, p, mem.s16(t + 4), mem.s16(t + 6), s16(mem.u16(t + 8) + 0x80)); // [WF] MAIN 0x1E71FC..0x1E7219
  }
  frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E7221..0x1E7222
  if (mem.u16(p + 0x42) === 0) stop1E4280(mem, p); // [WF] MAIN 0x1E7227..0x1E7234
  mem.w16(p + 0x42, mem.u16(p + 0x42) - 1); // [WF] MAIN 0x1E723C..0x1E7242
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E7246..0x1E724E
}

// 0x1E5700(ped, range, ipa): the first live armed ped (or agent) of another group of eight,
// not led (+0x20) and not dying (+0xA & 0x109; DD 0x4109), that a shot reaches (0x1E4EE0);
// 0 when ipa <= 0. DD 0x1E8520 searches only on the passes where (ped index & 3) equals
// the level block's word +4 & 3.
function find1E5700(mem, ctx, p, range, ipa) {
  if (s16(ipa) <= 0) return 0; // [WF] MAIN 0x1E5708..0x1E570E
  const dd = ctx.data.build.id === "dd";
  if (dd && (idiv(p - mem.g.x220140, PED_STRIDE) & 3) !== (mem.u16(mem.base + 4) & 3)) return 0; // [WF] DD 0x1E8536..0x1E8561
  const di = (Math.trunc(((p - mem.g.x22013e) & 0xffff) / PED_STRIDE) & ~7) & 0xffff; // [WF] MAIN 0x1E5714..0x1E5738 (DIV; AND AL,0xF8)
  const end = ctx.g.pedEnd; // [WF] MAIN 0x1E5732 / 0x1E578E [0x214B10]
  let si = 0;
  for (let b = mem.g.x220140; (b >>> 0) < (end >>> 0); b += PED_STRIDE, si = (si + 1) & 0xffff) { // [WF] MAIN 0x1E573A..0x1E579A
    if (si >= di && si < di + 8) continue; // [WF] MAIN 0x1E5742..0x1E5756 (own group)
    if (mem.u8(b + 0x18) !== 1) continue; // [WF] MAIN 0x1E5758
    if (mem.u16(b + 0x44) === 0 && !(mem.u8(b + 0x1c) & 2)) continue; // [WF] MAIN 0x1E575E..0x1E5769
    if (mem.u16(b + 0xa) & (dd ? 0x4109 : 0x109)) continue; // [WF] MAIN 0x1E576B; DD 0x1E85BD
    if (mem.u16(b + 0x20) !== 0) continue; // [WF] MAIN 0x1E5773
    if (los1E4EE0(mem, ctx, p, b, s16(range)) === b) return b; // [WF] MAIN 0x1E577A..0x1E578C
  }
  return 0; // [WF] MAIN 0x1E579C
}

// 0x1E73A0 (state 30): follow the leader +0x20 (persuaded). A dead leader frees the ped;
// a leader in a vehicle is followed into it (state 5, resume 6); an unarmed follower walks
// to a loaded weapon lying in its cell (state 5, resume 9), or drops an empty held one;
// a led leader hands the ped to its own leader. Otherwise copy the leader's IPA levels and
// weapon choice and steer towards its target, around peds of the same team (0x1C93D0).
function follower1E73A0(mem, ctx, p) {
  const g = ctx.g;
  const dd = ctx.data.build.id === "dd";
  const dx = mem.u16(p + 0x20); // [WF] MAIN 0x1E73A7
  if (dx === 0) { // [WF] MAIN 0x1E73AB..0x1E73AE -> 0x1E768A (return)
    if (dd) { mem.w8(p + 0x58, 0x1e); mem.w8(p + 0xa, mem.u8(p + 0xa) & 0xf7); stop1E4280(mem, p); } // [WF] DD 0x1EA548..0x1EA556
    return;
  }
  let L = mem.g.x22013e + dx; // [WF] MAIN 0x1E73B4..0x1E73B9 (ESI)
  if (mem.u8(L + 0xb) & 1) { // [WF] MAIN 0x1E73BF..0x1E73C3: the leader is dead
    mem.w16(p + 0x20, 0); // [WF] MAIN 0x1E73C5
    mem.w8(p + 0x58, 0x1e); // [WF] MAIN 0x1E73CE
    mem.w8(p + 0xa, mem.u8(p + 0xa) & 0xf7); // [WF] MAIN 0x1E73CB..0x1E73D6
    return stop1E4280(mem, p); // [WF] MAIN 0x1E73D9
  }
  for (let v = mem.u16(L + 0x24); v !== 0;) { // [WF] MAIN 0x1E73E3..0x1E7417
    const t = mem.g.x22013e + v; // [WF] MAIN 0x1E73F1..0x1E73F6
    if (mem.u8(t + 0x18) === 2) { // [WF] MAIN 0x1E73FB..0x1E73FF
      mem.w8(p + 0x19, 5); mem.w8(p + 0x58, 6); mem.w16(p + 0x2c, v); // [WF] MAIN 0x1E7401..0x1E7409
      return;
    }
    L = t; // [WF] MAIN 0x1E7411
    v = mem.u16(t + 0x24); // [WF] MAIN 0x1E7413
  }
  const cx = mem.u16(p + 0x3a); // [WF] MAIN 0x1E7419
  if (cx === 0) { // [WF] MAIN 0x1E741D..0x1E7420
    const cell = ((mem.u16(p + 6) & 0x7f00) >> 1) | ((mem.s16(p + 4) >> 8) & 0x7f); // [WF] MAIN 0x1E7426..0x1E743E
    for (let ax = mem.u16(mem.g.x21813e + 2 * cell); ax !== 0;) { // [WF] MAIN 0x1E7440..0x1E744B / 0x1E748C..0x1E7492
      const t = mem.g.x22013e + ax; // [WF] MAIN 0x1E7451..0x1E7456
      if (mem.u8(t + 0x18) === 4 && mem.s16(t + 0x14) > 0 && mem.u16(t + 0x1e) === 0 && mem.u16(t + 8) === mem.u16(p + 8)) { // [WF] MAIN 0x1E745B..0x1E7477
        if (dd && weaponClassOf(ctx, mem.u8(t + 0x19)) === 0) break; // [WF] DD 0x1EA319..0x1EA325 (-> 0x1EA362)
        mem.w8(p + 0x19, 5); mem.w8(p + 0x58, 9); mem.w16(p + 0x2c, ax); // [WF] MAIN 0x1E7479..0x1E7486
        break; // [WF] MAIN 0x1E748A
      }
      ax = mem.u16(t); // [WF] MAIN 0x1E748C
    }
  } else if (mem.s16(mem.g.x22013e + cx + 0x14) < 0) { // [WF] MAIN 0x1E7496..0x1E74A5
    mem.w16(p + 0x44, cx); // [WF] MAIN 0x1E74A8
    drop1EE160(mem, p); // [WF] MAIN 0x1E74A7..0x1E74AC
  }
  const top = mem.u16(L + 0x20); // [WF] MAIN 0x1E74B4
  if (top !== 0) { mem.w16(p + 0x20, top); return; } // [WF] MAIN 0x1E74B8..0x1E74BD
  let width = s16(ipaRatio(mem, L, 0x51, 0x50, 0xc0)) + 0x40; // [WF] MAIN 0x1E74C5..0x1E74D3 (0x1E4090(leader, 0xC0))
  if (width < 0x10) width = 0x10; // [WF] MAIN 0x1E74D9..0x1E74DE
  copyLeader(mem, ctx, p, L); // [WF] MAIN 0x1E74E3..0x1E750E
  mem.w8(p + 0x54, speed1E41B0(mem, ctx, p, mem.u8(p + 0x55))); // [WF] MAIN 0x1E7512..0x1E751F
  mem.w16(p + 0x2e, mem.u16(L + 0x2e)); // [WF] MAIN 0x1E7522..0x1E7526
  mem.w16(p + 0x30, mem.u16(L + 0x30)); // [WF] MAIN 0x1E752D..0x1E7536
  const dir = mem.u8(p + 0x1a), sp = mem.u8(p + 0x54); // [WF] MAIN 0x1E7546 / 0x1E7555
  const y = s16(s16(g.g214B5A) + (Math.imul(sinT(ctx, dir), sp) >> 8)); // [WF] MAIN 0x1E754D..0x1E7567
  const x = s16(s16(g.g214B58) + (Math.imul(cosT(ctx, dir), sp) >> 8)); // [WF] MAIN 0x1E756B..0x1E7584
  const t = probe1C93D0(mem, p, x, y, s16(g.g214B5C), s16(width), s16(width), 0x80); // [WF] MAIN 0x1E7531..0x1E7587
  let al;
  if (t !== 0) { // [WF] MAIN 0x1E758F..0x1E7591: a team-mate ahead
    const tdy = s16(mem.u16(t + 6) - mem.u16(p + 6)), tdx = s16(mem.u16(t + 4) - mem.u16(p + 4)); // [WF] MAIN 0x1E7593..0x1E75AB
    al = (dir1DD490(ctx, tdx, tdy) - mem.u8(p + 0x1a)) & 0xff; // [WF] MAIN 0x1E75AD..0x1E75B8
  } else {
    al = (mem.u8(p + 0x1a) - dir1DD490(ctx, s16(mem.u16(p + 0x2e) - mem.u16(p + 4)), s16(mem.u16(p + 0x30) - mem.u16(p + 6)))) & 0xff; // [WF] MAIN 0x1E75BC..0x1E75DF
  }
  const sal = s8(al);
  if (sal < 0) mem.w8(p + 0x1a, sal >= -0x10 ? mem.u8(p + 0x1a) - sal : mem.u8(p + 0x1a) + 0x10); // [WF] MAIN 0x1E75E1..0x1E75F6
  else if (sal > 0) mem.w8(p + 0x1a, sal <= 0x10 ? mem.u8(p + 0x1a) + sal : mem.u8(p + 0x1a) - 0x10); // [WF] MAIN 0x1E75F8..0x1E7603
  move1DD3C0(ctx, mem.u8(p + 0x54), mem.u8(p + 0x1a)); // [WF] MAIN 0x1E7607..0x1E761D
  if (step1E3CA0(mem, ctx, p) & 0xffff) { // [WF] MAIN 0x1E7625..0x1E7631
    const d = s8(dir1DD490(ctx, s16(mem.u16(p + 0x2e) - mem.u16(p + 4)), s16(mem.u16(p + 0x30) - mem.u16(p + 6))) - mem.u8(p + 0x1a)); // [WF] MAIN 0x1E7633..0x1E7653
    path1E47E0(mem, ctx, p, d > -0x10 && d < 0x10 ? 0x1f4 : 0x14); // [WF] MAIN 0x1E7659..0x1E766D
  }
  mem.w8(p + 0x19, order1E4630(mem, ctx, p)); // [WF] MAIN 0x1E7675..0x1E767F
  frame1DD2C0(mem, ctx, p); // [WF] MAIN 0x1E7682
}

// MAIN 0x1E74E3..0x1E750E / 0x1E69D9..0x1E6A04 (inlined twice): take the leader's IPA
// levels (+0x49/+0x4D/+0x51) and, if the leader holds a weapon of non-zero class, the
// follower's own best weapon (0x1EE3C0); else none.
function copyLeader(mem, ctx, p, L) {
  mem.w8(p + 0x49, mem.u8(L + 0x49)); // [WF] MAIN 0x1E74E3..0x1E74E6
  mem.w8(p + 0x4d, mem.u8(L + 0x4d)); // [WF] MAIN 0x1E74E9..0x1E74EC
  mem.w8(p + 0x51, mem.u8(L + 0x51)); // [WF] MAIN 0x1E74EF..0x1E74F3
  const cls = weaponClass1EE100(ctx, mem, L) & 0xffff; // [WF] MAIN 0x1E74F6..0x1E7501
  mem.w16(p + 0x44, cls !== 0 ? pickWeapon1EE3C0(mem, ctx, p, 0) : 0); // [WF] MAIN 0x1E7503..0x1E750E (AX = 0 without)
}

// 0x1C93D0(e, x, y, z, w, h, d): the first live ped (not e, +0xA/+0xB bit 0 clear) of e's
// team (same leader +0x20, led by e, or e's leader) whose position lies in the box
// [x -+ w/2] x [y -+ h/2] x [z, z + d], searched in the 2x2 grid cells from (x - w/2 - 0x80,
// y - h/2 - 0x80); 0 if none or when that y is <= 0. DD 0x1CAC10 is the same code.
export function probe1C93D0(mem, e, x, y, z, w, h, d) {
  x = s16(x); y = s16(y); z = s16(z); d = s16(d);
  const hh = Math.trunc(s16(h) / 2), hw = Math.trunc(s16(w) / 2); // [WF] MAIN 0x1C93DB..0x1C93E7 / 0x1C93FB..0x1C9409
  const y0 = (y - hh - 0x80) | 0; // [WF] MAIN 0x1C93E9..0x1C93F0
  if (y0 <= 0) return 0; // [WF] MAIN 0x1C93F3..0x1C93F5
  const x0 = (x - hw - 0x80) | 0; // [WF] MAIN 0x1C940B..0x1C9412
  let row = mem.g.x21813e + 2 * (((y0 & 0x7f00) >> 1) | ((x0 >> 8) & 0x7f)); // [WF] MAIN 0x1C9415..0x1C942E
  const self = (e - mem.g.x22013e) & 0xffff; // [WF] MAIN 0x1C9431..0x1C943E
  for (let di = 0; di < 2; di++, row += 0x100) { // [WF] MAIN 0x1C9442 / 0x1C9565..0x1C957B (+0xFC after two +2)
    for (let bx = 0; bx < 2; bx++) { // [WF] MAIN 0x1C9444 / 0x1C9549..0x1C955F
      let ax = mem.u16(row + 2 * bx), n = 0; // [WF] MAIN 0x1C9448..0x1C9450
      while (ax !== 0) { // [WF] MAIN 0x1C9454 / 0x1C9540
        const t = mem.g.x22013e + ax; // [WF] MAIN 0x1C945D..0x1C9462
        if (t !== e && mem.u8(t + 0x18) === 1 && !(mem.u8(t + 0xb) & 1) && !(mem.u8(t + 0xa) & 1)) { // [WF] MAIN 0x1C9468..0x1C9488
          const tx = mem.s16(t + 4), ty = mem.s16(t + 6), tz = mem.s16(t + 8);
          if (tx - hw <= x + hw && x - hw <= tx + hw && ty - hh <= y + hh && y - hh <= ty + hh && // [WF] MAIN 0x1C948E..0x1C94E8 (JG skips)
            z + d >= tz && z <= tz + d) { // [WF] MAIN 0x1C94EA..0x1C9503
            const ea = mem.u16(e + 0x20), ta = mem.u16(t + 0x20); // [WF] MAIN 0x1C9505..0x1C9509
            if (ea === ta || ta === self || ((t - mem.g.x22013e) & 0xffff) === ea) return t; // [WF] MAIN 0x1C950D..0x1C952B
          }
        }
        n++; // [WF] MAIN 0x1C952D..0x1C9531
        ax = mem.u16(t); // [WF] MAIN 0x1C9532
        if ((n & 0xffff) >= 0x400) break; // [WF] MAIN 0x1C9539..0x1C953E
      }
    }
  }
  return 0; // [WF] MAIN 0x1C9581
}

// 0x1E7886..0x1E79D8: flee from a threat inside a vehicle: follow its +0x24 chain to the
// vehicle (type 2); run when within 0x80, shoot at it when 0x1E50F0 reaches it, else keep
// walking towards it from 0x300 on. DD 0x1EA769: the chain walk also moves the threat to the
// last ped on it, and a hit on a threat with +0xB & 0x40 ends the pass instead.
function fleeVehicle1E7886(mem, ctx, p, t, ebp) {
  const dd = ctx.data.build.id === "dd";
  let v = 0;
  for (let dx = mem.u16(t + 0x24); ;) { // [WF] MAIN 0x1E7886..0x1E78A8
    if (dx === 0) throw new Unported(0x1e78aa, "vehicle chain ends without a vehicle: the original reads its caller's EDI");
    const e = mem.g.x22013e + dx; // [WF] MAIN 0x1E788B..0x1E7890
    const cl = mem.u8(e + 0x18); // [WF] MAIN 0x1E7895
    if (cl === 1) { if (dd) t = e; dx = mem.u16(e + 0x24); continue; } // [WF] MAIN 0x1E7898..0x1E78A1; DD 0x1EA780 (ESI = EAX)
    if (cl !== 2) throw new Unported(0x1e78a6, "vehicle chain link of another type: the original loops forever"); // [WF] MAIN 0x1E78A3..0x1E78A6
    v = e; // [WF] MAIN 0x1E78A8
    break;
  }
  const d = dist1CB540(ctx.exe, s16(mem.u16(v + 4) - mem.u16(p + 4)), s16(mem.u16(v + 6) - mem.u16(p + 6))) & 0xffff; // [WF] MAIN 0x1E78AA..0x1E78C5 (ESI)
  if (d < 0x80) { // [WF] MAIN 0x1E78CA..0x1E78CE (JAE)
    mem.w8(p + 0x54, speed1E41B0(mem, ctx, p, mem.u8(p + 0x55))); // [WF] MAIN 0x1E78D0..0x1E78DD
    move1DD3C0(ctx, mem.u8(p + 0x54), (mem.u8(p + 0x1a) + 0x80) & 0xff); // [WF] MAIN 0x1E78E0..0x1E78FF
    step1E3CA0(mem, ctx, p); // [WF] MAIN 0x1E7907..0x1E7908 (result unused)
    return fleeTail1E7B1F(mem, ctx, p, true); // [WF] MAIN 0x1E7910 -> 0x1E7B1F
  }
  const range = s16(ipaRatio(mem, p, 0x51, 0x50, weaponRange(ctx, mem.u8(ebp + 0x19)))); // [WF] MAIN 0x1E7915..0x1E7932 (0x1E4090; CWDE)
  if (los1E50F0(mem, ctx, p, v, range) === v) { // [WF] MAIN 0x1E7933..0x1E7940
    if (dd && mem.u8(t + 0xb) & 0x40) return; // [WF] DD 0x1EA829..0x1EA82D
    aim1E5EF0(mem, ctx, p, mem.s16(v + 4), mem.s16(v + 6), s16(mem.u16(v + 8) + 0x80)); // [WF] MAIN 0x1E7942..0x1E7958
    const a = ipaRatio(mem, p, 0x49, 0x48, 0x32); // [WF] MAIN 0x1E7960..0x1E7963 (0x1E4150(ped, 0x32))
    mem.w8(p + 0x58, 0xd); // [WF] MAIN 0x1E796D
    mem.w16(p + 0x2c, 0x32 - a); // [WF] MAIN 0x1E7968..0x1E7976
    return; // [WF] MAIN 0x1E797A..0x1E797E
  }
  if (d < 0x300) return fleeTail1E7B1F(mem, ctx, p, false); // [WF] MAIN 0x1E797F..0x1E7984 -> 0x1E7B28
  mem.w8(p + 0x54, speed1E41B0(mem, ctx, p, mem.u8(p + 0x55))); // [WF] MAIN 0x1E798A..0x1E7997
  move1DD3C0(ctx, mem.u8(p + 0x54), mem.u8(p + 0x1a)); // [WF] MAIN 0x1E799A..0x1E79B3
  if (step1E3CA0(mem, ctx, p) & 0xffff) side1E4700(mem, ctx, p, 0xa); // [WF] MAIN 0x1E79BB..0x1E79D0
  return fleeTail1E7B1F(mem, ctx, p, true); // [WF] MAIN 0x1E79D8 -> 0x1E7B1F
}

// ================================== script commands 7 / 11: mission lost / won (drafts/peds-static)
// MAIN data object through ctx.data (byte access at original addresses).
const d16 = (ctx, a) => ctx.data.u8(a) | (ctx.data.u8(a + 1) << 8);
const d32 = (ctx, a) => (d16(ctx, a) | (d16(ctx, a + 2) << 16)) >>> 0;
const setD = (ctx, a, v, n) => { for (let i = 0; i < n; i++) ctx.data.setU8(a + i, (v >>> (8 * i)) & 0xff); };
// 0x1EC810(id, volume): sound queue 0x215C1C + 2*id (as objects.js / objectives.js).
function sound1EC810(ctx, id, vol) {
  if (!ctx.outside) throw new Unported(0x1ec810, "0x1EC810 sound needs ctx.outside");
  if (!ctx.outside.soundEnabled(id)) return; // [WF] MAIN 0x1EC81D..0x1EC82B byte [[0x209380]+id*32+0x1E]
  const q = ctx.outside.soundQueue;
  if (q[id * 2] && !(vol > q[id * 2 + 1])) return; // [WF] MAIN 0x1EC82F..0x1EC83E
  q[id * 2 + 1] = vol; // [WF] MAIN 0x1EC842 / 0x1EC852
  q[id * 2] = 1; // [WF] MAIN 0x1EC848 / 0x1EC858
}
// The in-pass tick read [0x214B08] is an environment input (ctx.tickAt, as in objectives.js).
const tick = (ctx, at) => ctx.tickAt?.(at) ?? d32(ctx, ctx.data.g.x214b08);
// 0x1C44F0: mission lost (once): [0x214B2C] |= 4, end timer/music gate, sound 0x18 (DD 0x1C5D50 same code).
function lose1C44F0(ctx) {
  const D = ctx.data, g = D.g;
  const ah = D.u8(g.x214b2c); // [WF] MAIN 0x1C44F0
  if (ah & 6) return; // [WF] MAIN 0x1C44F6..0x1C44F9
  setD(ctx, g.x20935c, 0x10, 2); // [WF] MAIN 0x1C44FB
  D.setU8(g.x214b2c, ah | 4); // [WF] MAIN 0x1C4504..0x1C450B
  setD(ctx, g.x21037c, tick(ctx, 0x1c4513), 4); // [WF] MAIN 0x1C4513..0x1C451D
  setD(ctx, g.x210384, 1, 4); // [WF] MAIN 0x1C4518 / 0x1C4522
  sound1EC810(ctx, 0x18, 0x7f); // [WF] MAIN 0x1C4509..0x1C4528
}
// 0x1C4540: mission won (once): panel lines (0x1E0310), [0x214B2C] |= 2, end timer/music gate,
// sound 0x17. DD 0x1C5DA0 makes the same writes (0x1E30E0 = base 0x1E0310 with the network flag clear).
function win1C4540(ctx) {
  const D = ctx.data, g = D.g;
  if (D.u8(g.x214b2c) & 6) return; // [WF] MAIN 0x1C4540..0x1C4547
  const pm = { g, dg: D.dg, build: D.build, u8: D.u8, setU8: D.setU8, offset: (a) => a, view: { getUint32: (a) => d32(ctx, a) } };
  if (D.build.id === "dd" && D.u8(g.x214b75) !== 0) run1E30E0net(pm); // [STATIC] DD 0x1E30E2..0x1E3116: network panel lines
  else run1E0310(pm); // [WF] MAIN 0x1C4549
  setD(ctx, g.x20935c, 0x10, 2); // [WF] MAIN 0x1C454E
  D.setU8(g.x214b2c, D.u8(g.x214b2c) | 2); // [WF] MAIN 0x1C4557
  setD(ctx, g.x21037c, tick(ctx, 0x1c4560), 4); // [WF] MAIN 0x1C4560..0x1C4567
  sound1EC810(ctx, 0x17, 0x7f); // [WF] MAIN 0x1C455E..0x1C456C
  setD(ctx, g.x210384, 1, 4); // [WF] MAIN 0x1C4571..0x1C4579
}
