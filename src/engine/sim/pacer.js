// Port of MAIN 0x1CC840 (drafted by a subagent, [WF] tags; integrated by the
// main session, exercised paths [PROVEN] by drafts/pacer/check.mjs pairing), the per-pass pacer + game calendar,
// called at 0x1C428E with argument 1008 (stack arg [ESP+0x1C] at entry).
//   run1CC840(machine, ctx, arg = 1008)
// The real-time busy waits (key-release spins on 0x2122EF..0x2122F3 and the
// 72 Hz wait on 0x214B80) are NOT modelled: the host frame scheduler replaces
// them. Their data-region side effects are. Key bytes are owned by the
// keyboard ISR and are only read here (a held key = 1 is treated as released).
// Callees ported: 0x1CCC00, 0x1CCD20, 0x1CCDB0 (+0x1CCEE0, 0x1CCF20),
// 0x1E9E50, RNG 0x1C4E50 (src/engine/sim/rng.js). Every rule cites the
// disassembly of /flat/MAIN.canon.bin (live linear addresses).
import { random } from "./rng.js";

class Unported extends Error {
  constructor(address, what = "") {
    super(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
    this.address = address;
  }
}
const s8 = (v) => (v << 24) >> 24;
const s16 = (v) => (v << 16) >> 16;
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);

// PLAYER = g.x214b46 // i16, current player (syndicate) index
// REC = g.x2124cc // per-player records, stride 1047: +0 money u32, +4 tick u32, +8 day u16, +0xA year u16
// record stride: m.build.player.stride (base 1047, DD 0x42D)
// COUNTRY = g.x2093cc // 50 country records, stride 10: +0 i16, +2 owner u8, +3 tax i8, +4 u8, +6 u32
// NEIGH = g.x20f099 // per-country neighbour list, stride 19 (8 bytes used)

// [WF] MAIN 0x1CC913..0x1CC938: record offset = (i16)[0x214B46] * 1047 (32-bit)
// BUILD: stride
const rec = (m) => m.g.x2124cc + Math.imul(m.i16(m.g.x214b46), m.build.player.stride); // DD 0x42D

export function run1CC840(machine, ctx, arg = 1008) {
  const m = machine;
  const esi = arg >>> 0;
  let edi = u32(m, m.g.x209334); // [WF] MAIN 0x1CC847 delay
  let ret = 0; // [WF] MAIN 0x1CC853 byte [ESP] = 0 (return value AL)
  // [WF] MAIN 0x1CC856..0x1CC871: key 0x2122EF -> toggle bit [0x2093AF] (after release)
  if (m.u8(m.g.x2122ef) !== 0) m.setU8(m.g.x2093af, (m.u8(m.g.x2093af) + 1) & 1);
  // [WF] MAIN 0x1CC876..0x1CC891: key 0x2122F0 -> toggle [0x214B7D]
  if (m.u8(m.g.x2122f0) !== 0) m.setU8(m.g.x214b7d, (m.u8(m.g.x214b7d) + 1) & 1);
  // [WF] MAIN 0x1CC896..0x1CC8AC: key 0x2122F1 and delay > 0 -> delay-- (JBE unsigned)
  if (m.u8(m.g.x2122f1) !== 0 && edi !== 0) edi = (edi - 1) >>> 0;
  // [WF] MAIN 0x1CC8AD..0x1CC8C4: key 0x2122F2 and delay < 12 (JNC unsigned) -> delay++
  if (m.u8(m.g.x2122f2) !== 0 && edi < 12) edi = (edi + 1) >>> 0;
  // [WF] MAIN 0x1CC8C5..0x1CC8E0: key 0x2122F3 -> toggle [0x214B7B]
  if (m.u8(m.g.x2122f3) !== 0) m.setU8(m.g.x214b7b, (m.u8(m.g.x214b7b) + 1) & 1);

  // DD 0x1CE055..0x1CE05C: with [0x214B75] set, DD skips only the wait, still updates the hour and
  // runs its own calendar at 0x1CE227 (not ported). With it clear, DD 0x1CDFB0 matches this path.
  // DD network game: the wait and the tick-byte reset are skipped ([STATIC] DD 0x1CE055..0x1CE05C ->
  // 0x1CE07F), the hour update is shared, and the calendar at 0x1CE227 is the single-player one
  // (rollover at arg - 1) without the daily country update ([STATIC] DD 0x1CE0FD -> 0x1CE227..0x1CE2C6).
  const ddNet = m.build.id === "dd" && m.u8(m.g.x214b75) !== 0;
  if (!ddNet && m.u8(m.g.x214b75) !== 0) return calendarAlt(m, esi, edi); // [WF] MAIN 0x1CC8E5..0x1CC8EC -> 0x1CCB04

  // [WF] MAIN 0x1CC8F2..0x1CC909: busy wait on 0x214B80 (real time, not modelled)
  if (!ddNet) m.setU8(m.g.x214b80, 0); // [WF] MAIN 0x1CC90B..0x1CC90D; DD network: skipped (0x1CE077..0x1CE079 not reached)
  let r = rec(m);
  // [WF] MAIN 0x1CC92A..0x1CC948: hour = [rec+4] / (arg / 24), unsigned 32-bit DIVs
  const per = Math.trunc(esi / 24);
  if (per === 0) throw new Unported(0x1cc948, "divide by zero (arg < 24)");
  const hour = Math.trunc(u32(m, r + 4) / per) & 0xff; // AL
  setU32(m, m.g.x209334, edi); // [WF] MAIN 0x1CC950
  // [WF] MAIN 0x1CC94A..0x1CC973: on hour change store it; if [0x2095C4] is 0 or 3 call 0x1E9E50 -> [0x2095C4]
  if (hour !== m.u8(m.g.x207f18)) {
    const dh = m.u8(m.g.x2095c4);
    m.setU8(m.g.x207f18, hour);
    if (dh === 0 || dh === 3) m.setU8(m.g.x2095c4, run1E9E50(m));
  }
  // [WF] MAIN 0x1CC978..0x1CC9A9
  r = rec(m);
  const eax = (esi - 1) >>> 0;
  const ebp = u32(m, r + 4);
  edi = u32(m, m.g.x209334); // [WF] MAIN 0x1CC9A1
  if (eax > ebp) {
    // [WF] MAIN 0x1CCAA1..0x1CCAF3
    if (m.u8(m.g.x214b82) !== 0) {
      const q = Math.trunc(esi / 0x60); // [WF] MAIN 0x1CCAAA..0x1CCAB3
      setU32(m, m.g.x214b36, u32(m, m.g.x214b36) + q); // [WF] MAIN 0x1CCAB5..0x1CCAC0
      setU32(m, r + 4, q + ebp); // [WF] MAIN 0x1CCABD / 0x1CCAC6
    } else {
      setU32(m, r + 4, ebp + 1); // [WF] MAIN 0x1CCAE3 / 0x1CCAE7
      setU32(m, m.g.x214b36, u32(m, m.g.x214b36) + 1); // [WF] MAIN 0x1CCADD..0x1CCAED
    }
    return ret;
  }
  // [WF] MAIN 0x1CC9AF..0x1CC9E7: a day passes
  ret = 1;
  setU32(m, r + 4, ebp - eax);
  const day = (m.u16(r + 8) + 1) & 0xffff;
  m.setU16(r + 8, day);
  if (day > 0x16d) {
    m.setU16(r + 8, 1);
    m.setU16(r + 10, (m.u16(r + 10) + 1) & 0xffff);
  }
  if (ddNet) return ret; // [STATIC] DD 0x1CE23E..0x1CE28D: day/year only ([0x20CB7C] unchanged)
  setU32(m, m.g.x209334, edi); // [WF] MAIN 0x1CC9F4
  // [WF] MAIN 0x1CCA00..0x1CCA85: daily country update for the 50 countries
  for (let i = 0; i < 50; i++) {
    run1CCC00(m, i); // [WF] MAIN 0x1CCA07
    const rr = rec(m); // [WF] MAIN 0x1CCA0C..0x1CCA2E
    const income = run1CCD20(m, i); // [WF] MAIN 0x1CCA30
    setU32(m, rr, u32(m, rr) + income); // [WF] MAIN 0x1CCA38..0x1CCA4C
    const rnd = random(m.level, 1000) & 0xffff; // [WF] MAIN 0x1CCA3E..0x1CCA63
    const p = m.g.x2093cc + 6 + i * 10; // [WF] MAIN 0x1CCA45..0x1CCA5E EBX = 10i
    setU32(m, p, u32(m, p) + ((500 - rnd) | 0)); // [WF] MAIN 0x1CCA59..0x1CCA78
  }
  run1CCDB0(m); // [WF] MAIN 0x1CCA8B
  return ret;
}

// [WF] MAIN 0x1CCB04..0x1CCBFC: path when [0x214B75] != 0 (no 0x214B80 reset,
// no hour check, rollover at arg not arg-1, no country loop).
function calendarAlt(m, esi, edi) {
  const r = rec(m);
  const edx = u32(m, r + 4); // [WF] MAIN 0x1CCB24
  if (esi > edx) {
    // [WF] MAIN 0x1CCB2A JA 0x1CCB89
    if (m.u8(m.g.x214b82) !== 0) {
      const q = Math.trunc(esi / 0x60); // [WF] MAIN 0x1CCB92..0x1CCB9B
      setU32(m, m.g.x209334, edi); // [WF] MAIN 0x1CCB9D
      setU32(m, r + 4, u32(m, r + 4) + q); // [WF] MAIN 0x1CCBA3..0x1CCBB3
      setU32(m, m.g.x214b36, u32(m, m.g.x214b36) + q); // [WF] MAIN 0x1CCBA9..0x1CCBB9
    } else {
      setU32(m, m.g.x209334, edi); // [WF] MAIN 0x1CCBD9
      setU32(m, r + 4, edx + 1); // [WF] MAIN 0x1CCBD6 / 0x1CCBE0
      setU32(m, m.g.x214b36, u32(m, m.g.x214b36) + 1); // [WF] MAIN 0x1CCBD0..0x1CCBE6
    }
    return 0;
  }
  // [WF] MAIN 0x1CCB2E..0x1CCB71
  setU32(m, r + 4, edx - esi);
  setU32(m, m.g.x209334, edi);
  const day = (m.u16(r + 8) + 1) & 0xffff;
  m.setU16(r + 8, day);
  if (day > 0x16d) {
    m.setU16(r + 8, 1);
    m.setU16(r + 10, (m.u16(r + 10) + 1) & 0xffff);
  }
  return 1;
}

// [WF] MAIN 0x1CCC00(i): country i's +0 word (i16) drifts toward 30.
export function run1CCC00(m, i) {
  const si = m.u16(m.g.x214b46); // [WF] MAIN 0x1CCC03
  const c = m.g.x2093cc + 10 * i;
  if (m.u8(c + 2) === si) {
    // [WF] MAIN 0x1CCC29..0x1CCC86: +2 per neighbour (index b, record 10*b, NOT b-1) not owned by the player
    for (let cl = 0; cl < 8; cl++) {
      const b = m.u8(m.g.x20f099 + 19 * i + cl);
      if (b === 0) continue;
      if (m.u8(m.g.x2093cc + 2 + 10 * b) === si) continue;
      m.setU16(c, (m.u16(c) + 2) & 0xffff); // [WF] MAIN 0x1CCC78
    }
  }
  // [WF] MAIN 0x1CCC97..0x1CCCB5: += (tax - 30) / 2, truncating toward zero
  const d = Math.trunc((s8(m.u8(c + 3)) - 30) / 2);
  const ax = s16(m.i16(c) + d);
  m.setU16(c, ax & 0xffff);
  // [WF] MAIN 0x1CCCBC..0x1CCCD7: signed compare with 30, step 2 toward it
  if (ax > 30) m.setU16(c, (ax - 2) & 0xffff);
  else if (ax < 30) m.setU16(c, (ax + 2) & 0xffff);
  // [WF] MAIN 0x1CCCED..0x1CCD0B: clamp 0..255 (signed)
  const dx = m.i16(c);
  if (dx < 0) m.setU16(c, 0);
  else if (dx > 0xff) m.setU16(c, 0xff);
  m.setU16(m.g.x214b46, si); // [WF] MAIN 0x1CCD14
}

// [WF] MAIN 0x1CCD20(i): income from country i if owned by the player.
export function run1CCD20(m, i) {
  const c = m.g.x2093cc + 10 * i;
  if (m.u8(c + 2) !== m.u16(m.g.x214b46)) return 0; // [WF] MAIN 0x1CCD34..0x1CCD46
  // [WF] MAIN 0x1CCD48..0x1CCD63: country index [0x214B66]'s +0 word (signed) >= 160 -> 0
  if (m.i16(m.g.x2093cc + 10 * m.u8(m.g.x214b66)) >= 0xa0) return 0;
  const q = Math.trunc(u32(m, c + 6) / 1000000); // [WF] MAIN 0x1CCD65..0x1CCD70
  const prod = Math.imul(Math.imul(q, 14), s8(m.u8(c + 3))) >>> 0; // [WF] MAIN 0x1CCD72..0x1CCD86
  const edx = Math.trunc(prod / 10); // [WF] MAIN 0x1CCD89..0x1CCD92 unsigned DIV
  m.setU8(c + 3, m.u8(c + 4)); // [WF] MAIN 0x1CCD94..0x1CCD9A
  return edx >>> 0;
}

// [WF] MAIN 0x1CCEE0(owner): number of the 50 countries with owner byte == owner.
function run1CCEE0(m, owner) {
  let bh = 0;
  for (let bl = 0; bl < 50; bl++) if (m.u8(m.g.x2093cc + 2 + 10 * bl) === owner) bh = (bh + 1) & 0xff;
  return bh;
}

// [WF] MAIN 0x1CCF20(n, owner): index of the n-th country (from 0, wrapping) with that owner.
function run1CCF20(m, n, owner) {
  let bh = n & 0xff;
  let bl = 0xff;
  if (bh === 0) return bl;
  do {
    bl = (bl + 1) & 0xff;
    if (s8(bl) >= 0x32) bl = 0; // [WF] MAIN 0x1CCF31 signed JL
    if (m.u8(m.g.x2093cc + 2 + 10 * s8(bl)) === owner) bh = (bh - 1) & 0xff;
  } while (bh !== 0);
  return bl;
}

// [WF] MAIN 0x1CCDB0: rival syndicates (j != player) may take a neighbour country.
export function run1CCDB0(m) {
  for (let j = 0; j < 8; j++) {
    m.setU8(m.g.x21216c + j, 0xff); // [WF] MAIN 0x1CCDC0
    if (j === m.u16(m.g.x214b46)) continue; // [WF] MAIN 0x1CCDC9..0x1CCDD5
    const count = run1CCEE0(m, j); // [WF] MAIN 0x1CCDDC
    if (count === 0x32) return; // [WF] MAIN 0x1CCDE4 exits the whole function
    if (count === 0) continue;
    let dl = count;
    if (count !== 1) dl = ((random(m.level, (count - 1) & 0xffff) & 0xff) + 1) & 0xff; // [WF] MAIN 0x1CCDFA..0x1CCE0E
    const c = run1CCF20(m, dl, j); // [WF] MAIN 0x1CCE10..0x1CCE2A
    for (let cl = 0; cl < 8; cl++) {
      const b = m.u8(m.g.x20f099 + 19 * c + cl); // [WF] MAIN 0x1CCE2D..0x1CCE51
      if (b === 0) continue;
      const owner = m.u8(m.g.x2093cc + 2 + 10 * (b - 1)); // [WF] MAIN 0x1CCE53..0x1CCE67 (b-1)
      if (owner === j) continue; // [WF] MAIN 0x1CCE6D
      if (owner === m.u16(m.g.x214b46)) break; // [WF] MAIN 0x1CCE71..0x1CCE7F
      if ((random(m.level, 100) & 0xffff) >= 0x32) break; // [WF] MAIN 0x1CCE81..0x1CCE8F
      m.setU8(m.g.x2093cc + 2 + 10 * (b - 1), j); // [WF] MAIN 0x1CCE91..0x1CCEA7
      m.setU8(m.g.x21216c + j, c); // [WF] MAIN 0x1CCEAE..0x1CCEB5
      break;
    }
  }
}

// [WF] MAIN 0x1E9E50: hourly research step (returns AL: 0/1/2/3).
export function run1E9E50(m) {
  let res = 2; // [WF] MAIN 0x1E9E56..0x1E9E5E
  const kind = m.u8(m.g.x2095c5);
  if (kind === 0) return res; // [WF] MAIN 0x1E9E62
  const edx = u32(m, m.g.x2095c7);
  if (edx === 0xffffffff) return 0; // [WF] MAIN 0x1E9E70 / 0x1EA1A1
  // [WF] MAIN 0x1E9E79..0x1E9E91: cost = u16[0x20F98C + 2*proj] * u16[0x2095CB]
  const cost = Math.imul(m.u16(m.g.x20f98c + 2 * edx), m.u16(m.g.x2095cb)) >>> 0;
  const r = rec(m); // [WF] MAIN 0x1E9E94..0x1E9EB2
  const money = u32(m, r);
  if (cost > money) return 3; // [WF] MAIN 0x1E9EBA / 0x1EA191
  setU32(m, r, money - cost); // [WF] MAIN 0x1E9ECA
  // [WF] MAIN 0x1E9EC6..0x1E9F07: first zero word in table 0x2095CD[10][24]
  const T = m.g.x2095cd;
  let bh = 0, bl = 0, found = false;
  for (bh = 0; bh < 10; bh++) {
    for (bl = 0; bl < 24; bl++) if (m.u16(T + bh * 48 + bl * 2) === 0) { found = true; break; }
    if (found) break;
  }
  if (!found) { bh = 10; bl = 24; } // literal: falls through with BH=10, BL=24
  const step = Math.imul(m.u16(m.g.x2095c7) + 1, 10);
  if (bh === 0 && bl === 0) {
    m.setU16(T, step & 0xffff); // [WF] MAIN 0x1E9F11..0x1E9F31
  } else {
    // [WF] MAIN 0x1E9F3B..0x1E9F9A: previous entry + step
    const prev = bl !== 0 ? m.u16(T + bh * 48 + bl * 2 - 2) : m.u16(m.g.x2095fb + (bh - 1) * 48);
    m.setU16(T + bh * 48 + bl * 2, (step + prev) & 0xffff);
  }
  // [WF] MAIN 0x1E9FA2..0x1E9FCB
  res = 0;
  if (m.i16(T + bh * 48 + bl * 2) < 0x960) return res;
  res = 1; // [WF] MAIN 0x1E9FD1..0x1E9FD8
  const al = m.u8(m.g.x2095c5);
  if (al === 1) return finish(m, 0x1eb, m.g.x2097b8, m.g.x20999a, res); // [WF] MAIN 0x1E9FF3
  if (al === 2) return finish(m, 0x1f5, m.g.x20bc35, m.g.x20be17, res); // [WF] MAIN 0x1EA0C6
  return res;
}
// [WF] MAIN 0x1E9FF3..0x1EA0C5 (stride 0x1EB, base 0x2097B8) and
// 0x1EA0C6..0x1EA190 (stride 0x1F5, base 0x20BC35): completed project.
function finish(m, stride, base, next, res) {
  const T = m.g.x2095cd;
  const slot = Math.imul(m.u8(m.g.x2095c6), stride);
  m.setU16(base + slot, 0x960);
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 24; j++) m.setU16(base + 2 + slot + i * 48 + j * 2, m.u16(T + i * 48 + j * 2));
  const n = m.u8(next + slot);
  if (n === 0) return res;
  const nslot = Math.imul(n, stride);
  if (m.i16(base + nslot) !== -1) return res;
  m.setU16(base + nslot, 0);
  return res;
}
