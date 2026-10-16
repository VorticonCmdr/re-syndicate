import { readFileSync } from "node:fs";
import { BUILDS } from "../../src/engine/builds.js";
// oracle-trace --poke module (base and DD: base addresses translated through src/engine/builds.js,
// the DD order slot is 25 bytes with x/y/z at +9/+0xB/+0xD and the code at +8): test-coverage aid that drives player 0's order slot
// (0x214604: +0 x, +2 y, +4 z, +0xD code) toward the nearest map object (thing type 5) whose state
// (+0x19) is in HUNT_STATES (default 11,28) and fires at it once close, so the object-shot and
// hit-area cases for those states get recorded. Codes 3 (walk) and 8 (fire at x, y, z) are [PROVEN]
// (aim traces). Things come from the 128x128 grid (heads 0x21813E, things 0x22013E + handle).
let DATA = 0x204030, A = (a) => a, O = { stride: 14, x: 0, y: 2, z: 4, code: 0xd }, ME = 0, PREC = 0;
const route = process.env.HUNT_ROUTE ? JSON.parse(readFileSync(process.env.HUNT_ROUTE, "utf8")).waypoints : null;
let routeOriented = false, wp = 0, armed = 0, firing = 0, stall = 0, lastX = 0, lastY = 0, lastAgent = 0;
// handle of the agent's first carried gun (not the persuadertron, type 0), 0 if none
function firstGun(d, agent) {
  const handle = (agent - A(0x22013e)) & 0xffff;
  for (let w = A(0x2296a0); w < A(0x22dea0); w += 0x24)
    if (d[w + 0x18 - DATA] !== 0 && (d[w + 0x20 - DATA] | (d[w + 0x21 - DATA] << 8)) === handle && d[w + 0x19 - DATA] !== 0) return (w - A(0x22013e)) & 0xffff;
  return 0;
}
const states = new Set((process.env.HUNT_STATES ?? "11,28").split(",").map(Number));
const u8 = (d, a) => d[a - DATA], u16 = (d, a) => d[a - DATA] | (d[a + 1 - DATA] << 8);
const order = (code, x, y, z) => { // player 0's order slot: only the code and x/y/z bytes
  const lo = Math.min(O.code, O.x, O.y, O.z), hi = Math.max(O.code, O.z + 1);
  const b = new Uint8Array(hi - lo + 1);
  b.set([x & 0xff, (x >> 8) & 0xff], O.x - lo); b.set([y & 0xff, (y >> 8) & 0xff], O.y - lo); b.set([z & 0xff, (z >> 8) & 0xff], O.z - lo);
  b[O.code - lo] = code;
  return [{ address: A(0x214604) + O.stride * ME + lo, bytes: b }]; // the local player's slot
};
export default function (pass, d, { base, build } = {}) {
  const id = build?.id ?? "base", g = BUILDS[id].g;
  DATA = base ?? 0x204030; A = (a) => g[`x${a.toString(16)}`] ?? a; O = BUILDS[id].order ?? O;
  ME = (u8(d, A(0x214b46)) | (u8(d, A(0x214b46) + 1) << 8)) << 16 >> 16; // the local player (login order decides)
  PREC = A(0x2124cc) + BUILDS[id].player.stride * ME;
  if (process.env.HUNT_REFILL) { // test input: an emptied weapon (+0x14 < 0) of player 0's team gets 50 rounds
    // back. In a network game it must run on every instance at the same pass (identical states give
    // identical pokes; applied on one side only it breaks lockstep), hence player 0's team, not "mine".
    const nPl = id === "dd" ? Math.max(1, (u16(d, 0x20c8c2) << 16) >> 16) : 1; // DD net-layer player count [0x20C8C2]
    const handles = [];
    for (let pl = 0; pl < nPl; pl++) { // every network player's team (not "mine": identical on every instance)
      const t0 = A(0x220140) + 0x5c * u8(d, A(0x2124cc) + BUILDS[id].player.stride * pl + 0xb5);
      for (let k = 0; k < 4; k++) handles.push((t0 + 0x5c * k - A(0x22013e)) & 0xffff);
    }
    for (let w = A(0x2296a0); w < A(0x22dea0); w += 0x24)
      if (u8(d, w + 0x18) !== 0 && handles.includes(u16(d, w + 0x20)) && ((u16(d, w + 0x14) << 16) >> 16) < 0)
        return [{ address: w + 0x14, bytes: Uint8Array.of(50, 0) }];
  }
  if (process.env.HUNT_PASSIVE) return null; // refill only (the other network instance)
  if (pass < 2 || u8(d, A(0x214604) + O.stride * ME + O.code) !== 0) return null; // previous order not consumed yet
  // the selected agent of player 0 (record 0x2124CC: +0xB5 first agent, +0xB6 selected offset): it may die
  const AGENT = A(0x220140) + 0x5c * ((u8(d, PREC + 0xb5) + ((u8(d, PREC + 0xb6) << 24) >> 24)) | 0); // my selected agent
  const ax = u16(d, AGENT + 4), ay = u16(d, AGENT + 6);
  let best = null, bestD = Infinity;
  if (process.env.HUNT_AGENTS) { // network game: the nearest live agent of another player's team
    const me = (u8(d, A(0x214b46)) | (u8(d, A(0x214b46) + 1) << 8)) << 16 >> 16, stride = BUILDS[build?.id ?? "base"].player.stride;
    for (let pl = 0; pl < 8; pl++) {
      if (pl === me) continue;
      const b5 = u8(d, A(0x2124cc) + stride * pl + 0xb5);
      if (pl > 0 && b5 === 0) continue;
      for (let k = 0; k < 4; k++) {
        const t = A(0x220140) + 0x5c * (b5 + k);
        if (u8(d, t + 0x18) !== 1 || (u8(d, t + 0xb) & 1)) continue;
        const dist = Math.abs(u16(d, t + 4) - ax) + Math.abs(u16(d, t + 6) - ay);
        if (dist < bestD) { bestD = dist; best = t; }
      }
    }
  } else for (let cell = 0; cell < 0x4000; cell++)
    for (let h = u16(d, A(0x21813e) + 2 * cell), k = 0; h && k < 64; h = u16(d, A(0x22013e) + h), k++) {
      const t = A(0x22013e) + h;
      if (u8(d, t + 0x18) !== 5 || !states.has(u8(d, t + 0x19))) continue;
      const dist = Math.abs(u16(d, t + 4) - ax) + Math.abs(u16(d, t + 6) - ay);
      if (dist < bestD) { bestD = dist; best = t; }
    }
  if (!best) return null;
  const x = u16(d, best + 4), y = u16(d, best + 6), z = u16(d, best + 8);
  // HUNT_DEFEND: an armed pedestrian (+0x44 held weapon) outside the team within 0x700 is shot first
  if (process.env.HUNT_DEFEND && pass % 3 === 0) {
    const team0 = A(0x220140) + 0x5c * u8(d, PREC + 0xb5);
    let foe = 0, fd = 0x700;
    for (let p = A(0x220140); p < A(0x220140) + 0x5c * 256; p += 0x5c) {
      if (u8(d, p + 0x18) !== 1 || (u8(d, p + 0xb) & 1) || u16(d, p + 0x44) === 0) continue;
      if (p >= team0 && p < team0 + 4 * 0x5c) continue;
      const dd = Math.abs(u16(d, p + 4) - ax) + Math.abs(u16(d, p + 6) - ay);
      if (dd < fd) { fd = dd; foe = p; }
    }
    if (foe) {
      if (u16(d, AGENT + 0x44) === 0) { const w = firstGun(d, AGENT); if (w) return order(7, w, 0, 0); }
      return order(8, u16(d, foe + 4), u16(d, foe + 6), (u16(d, foe + 8) + 0x80) & 0xffff);
    }
  }
  if (route && !routeOriented && best) { // orient the route so that it ends at the target (it may come from the other side)
    routeOriented = true;
    const tx = u16(d, best + 4), ty = u16(d, best + 6);
    const dist = (w) => Math.abs(w.x - tx) + Math.abs(w.y - ty);
    if (dist(route[0]) < dist(route.at(-1))) route.reverse();
  }
  if (route && AGENT !== lastAgent) { // a new selected agent: resume from its nearest waypoint
    lastAgent = AGENT;
    let bi = 0, bd = Infinity;
    route.forEach((w, i) => { const dd = Math.abs(w.x - ax) + Math.abs(w.y - ay); if (dd < bd) { bd = dd; bi = i; } });
    wp = bi;
  }
  if (route && wp < route.length && bestD > 1400) { // HUNT_ROUTE: follow the precomputed waypoints (tools/route-headless.js)
    const w = route[wp];
    if (Math.abs(w.x - ax) + Math.abs(w.y - ay) < 0x180) { wp++; stall = 0; return null; }
    if (pass % 10 !== 2) return null;
    // no movement over three re-issued orders: skip to the next waypoint
    stall = Math.abs(ax - lastX) + Math.abs(ay - lastY) < 0x20 ? stall + 1 : 0;
    lastX = ax; lastY = ay;
    if (stall >= 3 && wp + 1 < route.length) { wp++; stall = 0; }
    const v = route[wp];
    return order(3, v.x, v.y, v.z);
  }
  if (bestD > 1400) { // walk toward it; HUNT_HOP=<units>: in short hops (one long order sticks on walls in mission 36)
    const hop = Number(process.env.HUNT_HOP ?? 0);
    if (!hop) return pass % 30 === 2 ? order(process.env.HUNT_AGENTS ? 35 : 3, x, y, z) : null; // 35: the whole team walks
    if (pass % 20 !== 2) return null;
    const dx = x - ax, dy = y - ay, k = Math.min(1, hop / Math.max(Math.abs(dx), Math.abs(dy)));
    return order(3, (ax + Math.round(dx * k)) & 0xffff, (ay + Math.round(dy * k)) & 0xffff, z);
  }
  if (firing++ % 60 === 0) { // order 7 every 60 passes: the next carried weapon (all classes, area weapons too)
    const handle = (AGENT - A(0x22013e)) & 0xffff, mine = [];
    for (let w = A(0x2296a0); w < A(0x22dea0); w += 0x24)
      if (u8(d, w + 0x18) !== 0 && u16(d, w + 0x20) === handle && u8(d, w + 0x19) !== 0) mine.push(w);
    if (mine.length) return order(7, (mine[armed++ % mine.length] - A(0x22013e)) & 0xffff, 0, 0);
  }
  return pass % 3 === 0 ? order(8, x, y, (z + 0x80) & 0xffff) : null; // fire
}
