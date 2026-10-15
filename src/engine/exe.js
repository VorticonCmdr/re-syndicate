import { flatten } from "../decoders/le.js";
import { base, buildOf } from "./builds.js";
// Constant tables are read from the user's own MAIN.EXE at runtime; no game
// data is copied into the port. Addresses below are canonical-boot linear
// addresses, so they match Ghidra (/flat/MAIN.canon.bin) and live DOSBox.
// [PROVEN] canonical object bases, docs/evidence/ledger.md "Canonical oracle boot"
export const MAIN_BASES = base.bases;
// The build is identified by the executable's SHA-256 (src/engine/builds.js) unless
// given; the image is flattened at that build's bases and carries its address
// table as .g (exe.g.x20eb90 is the wind table in any build).
export function mainImage(bytes, build = buildOf(bytes)) {
  const image = flatten(bytes, build.bases);
  const view = new DataView(image.memory.buffer);
  const at = (address, length) => {
    const p = address - image.low;
    if (!(p >= 0 && p + length <= image.memory.length)) // also rejects NaN (an undefined g name)
      throw new Error(`Address 0x${address.toString(16)} outside MAIN.EXE image`);
    return p;
  };
  const raw8 = build.code ? codeView(build, image, at) : (address) => image.memory[at(address, 1)];
  // Optional coverage recorder (tools/coverage.js): every exe byte address read, per build.
  const seen = globalThis.__exeCoverage?.get?.(build.id);
  const u8 = seen ? (address) => { seen.add(address); return raw8(address); } : raw8;
  const u16 = (address) => u8(address) | (u8(address + 1) << 8);
  return {
    build,
    g: build.g,
    i16: (address) => (u16(address) << 16) >> 16,
    u16,
    u8,
    bytes: (address, length) => Uint8Array.from({ length }, (_, i) => u8(address + i)),
    i16Table(address, count) {
      const out = new Int16Array(count);
      for (let i = 0; i < count; i++) out[i] = (u16(address + i * 2) << 16) >> 16;
      return out;
    },
  };
}

// Builds other than base: the sim addresses code-object (obj1) tables by their BASE address.
// build.code lists each table's address in this build; reads inside a listed table come from
// this build's table, jump-table entries are translated to the base case label the sim
// compares against (a target with no base label reads as 0xDD000000 | target, which no
// label equals, so the sim's own unported-target path fires). Any other obj1 read throws.
// obj2/obj4 addresses (already translated through g) are read as is.
const OBJ1_BASE = [base.bases[1], base.bases[2]]; // base build code object 1 (ends where object 2 starts)
function codeView(build, image, at) {
  const overlay = new Map();
  for (const t of build.code) {
    if (t.kind === "jump") {
      const labels = new Map(t.labels);
      for (let i = 0; i < t.count; i++) {
        const p = at(t.dd + 4 * i, 4);
        const target = (image.memory[p] | (image.memory[p + 1] << 8) | (image.memory[p + 2] << 16) | (image.memory[p + 3] << 24)) >>> 0;
        const label = labels.has(target) ? labels.get(target) : (0xdd000000 | (target & 0xffffff)) >>> 0;
        for (let k = 0; k < 4; k++) overlay.set(t.base + 4 * i + k, (label >>> (8 * k)) & 0xff);
      }
    } else {
      for (let i = 0; i < t.count * t.unit; i++) overlay.set(t.base + i, image.memory[at(t.dd + i, 1)]);
    }
  }
  return (address) => {
    const v = overlay.get(address);
    if (v !== undefined) return v;
    if (address >= OBJ1_BASE[0] && address < OBJ1_BASE[1])
      throw new Error(`UNKNOWN_DD_CODE 0x${address.toString(16)}: code-object read not mapped for build ${build.id}`);
    return image.memory[at(address, 1)];
  };
}
