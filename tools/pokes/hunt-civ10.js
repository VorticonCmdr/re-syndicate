// oracle-trace --poke module: test-coverage aid that drives player 0's order
// slot 0 (0x214604: +0 x, +2 y, +4 z, +0xD code) toward civilian ped 10 and
// fires at it, so the death/damage paths get recorded. Order codes 3 (walk)
// and 8 (fire at x, y, z) are [PROVEN] ported (ledger); target positions are
// read live from ped 10's record (0x220140 + 10*0x5C: +4 x, +6 y, +8 z).
const DATA = 0x204030, SLOT = 0x214604, AGENT = 0x220140, CIV = 0x220140 + 10 * 0x5c;
const u16 = (d, a) => d[a - DATA] | (d[a + 1 - DATA] << 8);
const order = (code, x, y, z) => {
  const b = new Uint8Array(14);
  b.set([x & 0xff, x >> 8, y & 0xff, y >> 8, z & 0xff, z >> 8], 0);
  b[0xd] = code;
  return [{ address: SLOT, bytes: b }];
};
export default function (pass, d) {
  if (d[SLOT + 0xd - DATA] !== 0) return null; // previous order not consumed yet
  const cx = u16(d, CIV + 4), cy = u16(d, CIV + 6), cz = u16(d, CIV + 8);
  const ax = u16(d, AGENT + 4), ay = u16(d, AGENT + 6);
  const far = Math.abs(cx - ax) + Math.abs(cy - ay) > 1400;
  if (far && pass % 40 === 1) return order(3, cx, cy, cz); // walk toward it
  if (!far && pass % 4 === 0) return order(8, cx, cy, (cz + 0x80) & 0xffff); // fire
  return null;
}
