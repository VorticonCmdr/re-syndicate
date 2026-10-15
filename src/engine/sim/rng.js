import { RNG } from "./level.js";
// [PROVEN] MAIN 0x1C4E50: s = (s * 0x24A1 + 0x24DF) mod 0x10000; return s mod n.
// The state is the level block's first word. n is an unsigned 16-bit word;
// n = 0 faults in the original (divide error), so it is rejected here.
export function random(level, n) {
  n &= 0xffff;
  if (n === 0) throw new RangeError("random(0) faults in the original");
  const s = (Math.imul(level.u16(RNG), 0x24a1) + 0x24df) & 0xffff;
  level.setU16(RNG, s);
  return s % n;
}
