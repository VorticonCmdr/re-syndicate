// oracle-trace --poke module (base build): test-coverage aid that drives player 0's order slot
// (0x214604: +0 x, +2 y, +4 z, +0xD code) toward the nearest map object (thing type 5) whose state
// (+0x19) is in HUNT_STATES (default 11,28) and fires at it once close, so the object-shot and
// hit-area cases for those states get recorded. Codes 3 (walk) and 8 (fire at x, y, z) are [PROVEN]
// (aim traces). Things come from the 128x128 grid (heads 0x21813E, things 0x22013E + handle).
const DATA = 0x204030, SLOT = 0x214604, AGENT = 0x220140;
const states = new Set((process.env.HUNT_STATES ?? "11,28").split(",").map(Number));
const u8 = (d, a) => d[a - DATA], u16 = (d, a) => d[a - DATA] | (d[a + 1 - DATA] << 8);
const order = (code, x, y, z) => {
  const b = new Uint8Array(14);
  b.set([x & 0xff, x >> 8, y & 0xff, y >> 8, z & 0xff, z >> 8], 0);
  b[0xd] = code;
  return [{ address: SLOT, bytes: b }];
};
export default function (pass, d) {
  if (pass < 2 || u8(d, SLOT + 0xd) !== 0) return null; // previous order not consumed yet
  const ax = u16(d, AGENT + 4), ay = u16(d, AGENT + 6);
  let best = null, bestD = Infinity;
  for (let cell = 0; cell < 0x4000; cell++)
    for (let h = u16(d, 0x21813e + 2 * cell), k = 0; h && k < 64; h = u16(d, 0x22013e + h), k++) {
      const t = 0x22013e + h;
      if (u8(d, t + 0x18) !== 5 || !states.has(u8(d, t + 0x19))) continue;
      const dist = Math.abs(u16(d, t + 4) - ax) + Math.abs(u16(d, t + 6) - ay);
      if (dist < bestD) { bestD = dist; best = t; }
    }
  if (!best) return null;
  const x = u16(d, best + 4), y = u16(d, best + 6), z = u16(d, best + 8);
  if (bestD > 1400) { // walk toward it; HUNT_HOP=<units>: in short hops (one long order sticks on walls in mission 36)
    const hop = Number(process.env.HUNT_HOP ?? 0);
    if (!hop) return pass % 30 === 2 ? order(3, x, y, z) : null;
    if (pass % 20 !== 2) return null;
    const dx = x - ax, dy = y - ay, k = Math.min(1, hop / Math.max(Math.abs(dx), Math.abs(dy)));
    return order(3, (ax + Math.round(dx * k)) & 0xffff, (ay + Math.round(dy * k)) & 0xffff, z);
  }
  return pass % 3 === 0 ? order(8, x, y, (z + 0x80) & 0xffff) : null; // fire
}
