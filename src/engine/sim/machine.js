import { Level, LEVEL_SIZE } from "./level.js";
import { base } from "../builds.js";
// Simulation state = MAIN's data objects 2+4 in their original layout
// (linear 0x204030..0x234662, [PROVEN] canonical bases): every global the
// game logic touches keeps its original address, and the level block is a
// view at 0x218138. Heap data (animation and sound tables) is not part of it;
// those come from the original files (ledger "Engine conformance").
// The constants are the base build's; a Machine of another build
// (options.build, src/engine/builds.js) uses that build's region and level
// address, and code reads every global through machine.g.
export const DATA_ADDRESS = base.data[0];
export const DATA_END = base.data[1];
export class Machine {
  // options.known: [[from, to), ...] linear ranges holding real data; reads
  // elsewhere throw (used when only the level block was recorded).
  // options.build: build descriptor (default: base).
  constructor(bytes, options = {}) {
    const build = options.build ?? base;
    const [lo, hi] = build.data;
    if (bytes.length !== hi - lo)
      throw new Error(`Machine state must be ${hi - lo} bytes`);
    this.build = build;
    this.g = build.g; // global address table, names = base addresses (m.g.x214b08)
    this.dg = build.dg; // globals with no base counterpart, names = this build's address (m.dg.d20cbaa); base reads throw
    this.lo = lo;
    this.bytes = Uint8Array.from(bytes);
    this.known = options.known ?? null;
    this.view = new DataView(this.bytes.buffer);
    this.level = new Level(this.bytes.subarray(build.level - lo, build.level - lo + LEVEL_SIZE), { shared: true, build });
  }
  offset(address, width) {
    const p = address - this.lo;
    if (!(p >= 0 && p + width <= this.bytes.length)) throw new RangeError(`0x${address?.toString(16)} outside MAIN data`); // also rejects NaN (an undefined g name)
    if (this.known && !this.known.some(([a, b]) => address >= a && address + width <= b))
      throw new RangeError(`0x${address.toString(16)} was not recorded in this trace`);
    return p;
  }
  u8(address) {
    return this.bytes[this.offset(address, 1)];
  }
  setU8(address, value) {
    this.bytes[this.offset(address, 1)] = value;
  }
  u16(address) {
    return this.view.getUint16(this.offset(address, 2), true);
  }
  i16(address) {
    return this.view.getInt16(this.offset(address, 2), true);
  }
  setU16(address, value) {
    this.view.setUint16(this.offset(address, 2), value, true);
  }
  slice(address, length) {
    return this.bytes.subarray(this.offset(address, length), this.offset(address, length) + length);
  }
}
// State from a level block alone: globals are unknown and throw when read.
export function machineFromLevel(levelBytes, build = base) {
  const [lo, hi] = build.data;
  const bytes = new Uint8Array(hi - lo);
  bytes.set(levelBytes, build.level - lo);
  return new Machine(bytes, { build, known: [[build.level, build.level + LEVEL_SIZE]] });
}
