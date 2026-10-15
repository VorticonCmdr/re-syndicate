import { base } from "../builds.js";
// Simulation state is the live level block in its original layout: MAIN keeps
// the 116,010-byte GAME*.DAT image at linear 0x218138 and mutates it in place.
// [PROVEN] ledger "RNG and level-state block" / "Mission loop and determinism"
// LEVEL_ADDRESS is the base build's; Level.address holds the block's address in
// its own build. Level offsets are the same in every build.
export const LEVEL_ADDRESS = base.level;
export const LEVEL_SIZE = 116010;
// Field offsets inside the block (level-file offsets), each with its evidence.
export const RNG = 0; // [PROVEN] word, RNG state
export const PASS_COUNTER = 4; // [STATIC] 0x1E08B3/0x1E08C7, u16, +1 per pass after the first
export const WIND_DX = base.g.x233ca0 - LEVEL_ADDRESS; // [STATIC] 0x1DD343, i16
export const WIND_DY = base.g.x233ca2 - LEVEL_ADDRESS; // [STATIC] 0x1DD34A, i16
export const WIND_STRENGTH = base.g.x233ca7 - LEVEL_ADDRESS; // [STATIC] 0x1DD31E, u8
export const WIND_DIRECTION = base.g.x233ca8 - LEVEL_ADDRESS; // [STATIC] 0x1DD308/0x1DD310, u8
export class Level {
  // options.shared: use the given bytes as the backing store (a view into
  // Machine state) instead of copying them. options.build: build descriptor
  // (default: base), giving this.address (linear address of the block) and
  // this.g (global address table, src/engine/builds.js).
  constructor(bytes, options = {}) {
    if (bytes.length !== LEVEL_SIZE) throw new Error(`Level block must be ${LEVEL_SIZE} bytes`);
    const build = options.build ?? base;
    this.address = build.level;
    this.g = build.g;
    this.build = build;
    this.bytes = options.shared ? bytes : Uint8Array.from(bytes);
    this.view = new DataView(this.bytes.buffer, this.bytes.byteOffset, this.bytes.length);
  }
  u8(offset) {
    return this.bytes[offset];
  }
  setU8(offset, value) {
    this.bytes[offset] = value;
  }
  u16(offset) {
    return this.view.getUint16(offset, true);
  }
  setU16(offset, value) {
    this.view.setUint16(offset, value, true);
  }
  setI16(offset, value) {
    this.view.setInt16(offset, value, true);
  }
}
