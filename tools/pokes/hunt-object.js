import { readFileSync } from "node:fs";
// oracle-trace --poke module (base build): test-coverage aid that drives player 0's order slot
// (0x214604: +0 x, +2 y, +4 z, +0xD code) toward the nearest map object (thing type 5) whose state
// (+0x19) is in HUNT_STATES (default 11,28) and fires at it once close, so the object-shot and
// hit-area cases for those states get recorded. Codes 3 (walk) and 8 (fire at x, y, z) are [PROVEN]
// (aim traces). Things come from the 128x128 grid (heads 0x21813E, things 0x22013E + handle).
const DATA = 0x204030, SLOT = 0x214604, AGENT = 0x220140;
const route = process.env.HUNT_ROUTE ? JSON.parse(readFileSync(process.env.HUNT_ROUTE, "utf8")).waypoints : null;
let wp = 0, armed = 0, firing = 0;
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
  if (route && wp < route.length && bestD > 1400) { // HUNT_ROUTE: follow the precomputed waypoints (tools/route-headless.js)
    const w = route[wp];
    if (Math.abs(w.x - ax) + Math.abs(w.y - ay) < 0x180) { wp++; return null; }
    return pass % 10 === 2 ? order(3, w.x, w.y, w.z) : null;
  }
  if (bestD > 1400) { // walk toward it; HUNT_HOP=<units>: in short hops (one long order sticks on walls in mission 36)
    const hop = Number(process.env.HUNT_HOP ?? 0);
    if (!hop) return pass % 30 === 2 ? order(3, x, y, z) : null;
    if (pass % 20 !== 2) return null;
    const dx = x - ax, dy = y - ay, k = Math.min(1, hop / Math.max(Math.abs(dx), Math.abs(dy)));
    return order(3, (ax + Math.round(dx * k)) & 0xffff, (ay + Math.round(dy * k)) & 0xffff, z);
  }
  if (firing++ % 60 === 0) { // order 7 every 60 passes: the next carried weapon (all classes, area weapons too)
    const handle = (AGENT - 0x22013e) & 0xffff, mine = [];
    for (let w = 0x2296a0; w < 0x22dea0; w += 0x24)
      if (u8(d, w + 0x18) !== 0 && u16(d, w + 0x20) === handle && u8(d, w + 0x19) !== 0) mine.push(w);
    if (mine.length) return order(7, (mine[armed++ % mine.length] - 0x22013e) & 0xffff, 0, 0);
  }
  return pass % 3 === 0 ? order(8, x, y, (z + 0x80) & 0xffff) : null; // fire
}
