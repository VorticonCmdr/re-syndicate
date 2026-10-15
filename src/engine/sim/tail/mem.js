// Drafted by a subagent from disassembly ([WF] tags); integrated by the main
// session and checked by tools/replay-world.js (whole-region conformance). Shared helpers for the world-tail drafts.
// Linear-address view over the 116,010-byte level block (src/engine/sim/level.js).
// Every address used by the drafts is a canonical-boot linear address, so it
// matches Ghidra /flat/MAIN.canon.bin; level offset = linear - 0x218138.
import { base } from "../../builds.js";
export const LEVEL_BASE = base.level; // base build; Mem.base is the per-build address
export const LEVEL_END = LEVEL_BASE + 116010;
// REF_BASE = g.x22013e // [WF] MAIN 0x1dd60f etc.: entity refs are offsets from 0x22013e (level offset 32,774)
// GRID = g.x21813e // [WF] MAIN 0x1dd5e7: 128x128 u16 cell heads (level offset 6)
// PEDS = g.x220140 // [WF] MAIN 0x1e8148, stride 0x5c
// VEHICLES = g.x225d40 // [WF] MAIN 0x1ed8c3, stride 0x2a
// OBJECTS = g.x2267c0 // [WF] MAIN 0x1df974, stride 0x1e
// WEAPONS = g.x2296a0 // [WF] MAIN 0x1ee9a7, stride 0x24, end 0x22dea0
// EFFECTS = g.x22dea0 // [WF] MAIN 0x1d2bb7, stride 0x1e, end 0x22fca0

export class Unported extends Error {
  constructor(where, detail = "") {
    super(`UNPORTED ${where}${detail ? ": " + detail : ""}`);
    this.where = where;
  }
}

export class Mem {
  constructor(level) {
    this.level = level;
    this.b = level.bytes;
    this.v = new DataView(this.b.buffer, this.b.byteOffset, this.b.byteLength);
    this.base = level.address; // linear address of the level block (per build)
    this.g = level.g; // global address table (src/engine/builds.js)
    this.build = level.build;
  }
  off(a, n) {
    const o = a - this.base;
    if (!(o >= 0 && o + n <= this.b.length)) // also rejects NaN (an undefined g name)
      throw new Unported("outside-level access", `0x${a.toString(16)} (${n} bytes) is not in the level block`);
    return o;
  }
  u8(a) { return this.b[this.off(a, 1)]; }
  i8(a) { return (this.b[this.off(a, 1)] << 24) >> 24; }
  u16(a) { return this.v.getUint16(this.off(a, 2), true); }
  i16(a) { return this.v.getInt16(this.off(a, 2), true); }
  w8(a, x) { this.b[this.off(a, 1)] = x & 0xff; }
  w16(a, x) { this.v.setUint16(this.off(a, 2), x & 0xffff, true); }
}

// Sign-extend helpers (exact x86 widths).
export const s16 = (x) => (x << 16) >> 16;
export const s8 = (x) => (x << 24) >> 24;
// x86 compare sign: (a > b) - (a < b) as computed by the "SUB; JGE; SETG" idiom.
export const sgn = (x) => (x < 0 ? -1 : x > 0 ? 1 : 0);
// Watcom signed divide-by-2^k idiom: MOV EAX,EDX; SAR EDX,31; SHL EDX,k; SBB EAX,EDX; SAR EAX,k
// == C truncating division by 2^k (the operands here are always non-negative).
export const sdivp2 = (x, k) => Math.trunc((x | 0) / (1 << k));

// Rounded "facing" helpers that appear in every state handler:
//   half(dir)  = ((dir + 0x20) / 64) & 1   e.g. [WF] MAIN 0x1df9cf..0x1df9e4
//   quad(dir)  = ((dir + 0x20) / 64) & 3   e.g. [WF] MAIN 0x1ed9b1..0x1ed9c6
//   oct(dir)   = ((dir + 0x10) / 32) & 7   e.g. [WF] MAIN 0x1ed980..0x1ed995
export const half = (dir) => sdivp2(dir + 0x20, 6) & 1;
export const quad = (dir) => sdivp2(dir + 0x20, 6) & 3;
export const oct = (dir) => sdivp2(dir + 0x10, 5) & 7;
