// Drafted by a subagent from disassembly ([WF] tags); integrated by the main
// session and checked by tools/replay-world.js (whole-region conformance). Port of MAIN 0x1ED8C0, the vehicle update
// (tail-jumped to at the end of the world update 0x1DD280).
// Iterates vehicles from 0x225D40 (level offset 56,328), stride 0x2A, while the
// record address is below dword [0x214B0C] (outside the block -> ctx.vehiclesEnd).
// Skips records with +0x18 == 0. Dispatch on +0x19 (0..0x2B, table 0x1ED808).
// Writes: +0x04/+0x06/+0x08 and grid links (via 0x1DD560 when a driver ref
// +0x20 is set), +0x0A, +0x0C, +0x10, +0x12, +0x14, +0x19, +0x1A; outside the
// block: words [0x214B58]/[0x214B5A]/[0x214B5C] (scratch position).
// RNG: none in this function or the callees ported here. All callees are ported
// (0x1C68B0 in area.js still throws for some object states). DD 0x1F0880 is the same
// code with the same table layout (0x1F07C4 = 0x1ED808 + 0x2FC0 per entry); its
// callees DD 0x1F04E0 / 0x1F0530 / 0x1F05D0 / 0x1F0660 / 0x1E9380 / 0x1DB8C0 are
// identical, DD 0x1F0730 (0x1ED760) differs only in the player stride ([WF] fdiff).
import { Unported, s16, quad, oct, half } from "./mem.js";
import { advanceFrame, setAnim, placeRecord } from "./anim.js";
import { area1C68B0 } from "./area.js";
import { stop1E4280 } from "../peds.js";
import { placeObject } from "../objects.js";

const STRIDE = 0x2a; // [WF] MAIN 0x1edee0

// [WF] MAIN 0x1ED600 vehicleDamage(v): only the "nothing to do" paths are ported.
function vehicleDamage(m, ctx, v) {
  if (m.u8(v + 0xb) & 1) return; // [WF] MAIN 0x1ed607
  if (m.u16(v + 0xc) === 0) return; // [WF] MAIN 0x1ed611
  if (m.u16(v + 0x1c) !== m.u16(v + 0x16)) { // [WF] MAIN 0x1ed61c
    const dl = m.u8(v + 0xc); // [WF] MAIN 0x1ED626
    if (dl & 0x08) { m.w16(v + 0x14, m.u16(v + 0x14) - 0xa); occupants1ED560(m, v); } // [WF] MAIN 0x1ED629..0x1ED63A (drafts/missions)
    else if (dl & 0x10) { m.w16(v + 0x14, m.u16(v + 0x14) - 0x12c); occupants1ED560(m, v); } // [WF] MAIN 0x1ED63C..0x1ED650
    else if (dl & 0x80) { m.w16(v + 0x14, m.u16(v + 0x14) - 0x12c); occupants1ED560(m, v); } // [WF] MAIN 0x1ED652..0x1ED666
    else if (dl & 0x40) occupants1ED560(m, v); // [WF] MAIN 0x1ED668..0x1ED66E
  }
  m.w16(v + 0xc, m.u16(v + 0xc) & 0x0200); // [WF] MAIN 0x1ed676..0x1ed67f
}

// [WF] MAIN 0x1ED560 occupants1ED560(v) (drafts/missions): occupants (chain +0x1C, next ped +0x22)
// that are not led (+0x20 == 0) and flagged +0x1C & 1 (state 0x1F) or & 0xC (state 0x20)
// leave the vehicle (0x1E64B0) and remember the attacker v.+0x16 in +0x2A.
function occupants1ED560(m, v) {
  const st = m.u8(v + 0x19); // [WF] MAIN 0x1ED566
  if (st === 5 || st === 6) return; // [WF] MAIN 0x1ED569..0x1ED575
  let bx = m.u16(v + 0x1c); // [WF] MAIN 0x1ED57B
  while (bx !== 0) { // [WF] MAIN 0x1ED57F / 0x1ED5E9
    const p = m.g.x22013e + bx; // [WF] MAIN 0x1ED584..0x1ED58A
    if (m.u16(p + 0x20) === 0) { // [WF] MAIN 0x1ED590
      const dh = m.u8(p + 0x1c); // [WF] MAIN 0x1ED597
      let s = 0;
      if (dh & 1) s = 0x1f; // [WF] MAIN 0x1ED59A..0x1ED5A9
      else if (dh & 0xc) s = 0x20; // [WF] MAIN 0x1ED5AF..0x1ED5BE
      if (s) {
        exit1E64B0(m, p); // [WF] MAIN 0x1ED5A0 / 0x1ED5B5
        m.w8(p + 0x19, s); m.w8(p + 0x58, s);
        for (const o of [0x4a, 0x49, 0x4e, 0x4d, 0x52, 0x51]) m.w8(p + o, 0xff); // [WF] MAIN 0x1ED5C6..0x1ED5DA
        m.w16(p + 0x2a, m.u16(v + 0x16)); // [WF] MAIN 0x1ED5C2 / 0x1ED5E1
      }
    }
    bx = m.u16(p + 0x22); // [WF] MAIN 0x1ED5E5
  }
}
// [WF] MAIN 0x1E64B0 exit1E64B0(ped): leave the vehicle +0x24 (unlink, placed at +1,+1), then stop.
function exit1E64B0(m, p) {
  const dx = m.u16(p + 0x24); // [WF] MAIN 0x1E64B6
  m.w8(p + 0x54, 0); // [WF] MAIN 0x1E64BA
  if (dx === 0) { m.w8(p + 0x58, m.u8(p + 0x19)); stop1E4280(m, p); return; } // [WF] MAIN 0x1E6571..0x1E6578
  const car = m.g.x22013e + dx; // [WF] MAIN 0x1E64C7..0x1E64CD
  m.w16(p + 0xc, 0); // [WF] MAIN 0x1E64D2
  const next = m.u16(p + 0x22);
  if (next !== 0) m.w16(m.g.x22013e + next + 0x24, m.u16(p + 0x24)); // [WF] MAIN 0x1E64DE..0x1E64F7 / 0x1E6505..0x1E651E
  if (m.u8(car + 0x18) === 2) m.w16(car + 0x1c, next); // [WF] MAIN 0x1E64D8 / 0x1E64FB..0x1E64FF
  else m.w16(car + 0x22, next); // [WF] MAIN 0x1E6522..0x1E6526
  m.w8(p + 0x55, m.u8(p + 0x56)); // [WF] MAIN 0x1E652A..0x1E652D
  const x = s16(m.u16(p + 4) + 1), y = s16(m.u16(p + 6) + 1), z = m.i16(p + 8); // [WF] MAIN 0x1E6530..0x1E654D (INC; CWDE)
  m.w16(p + 0x24, 0); m.w16(p + 0x22, 0); m.w8(p + 0x54, 0); // [WF] MAIN 0x1E6540..0x1E6552
  m.w8(p + 0xa, m.u8(p + 0xa) & 0xfe); // [WF] MAIN 0x1E654E..0x1E655A
  placeRecord(m, p, x, y, z); // [WF] MAIN 0x1E655D
  stop1E4280(m, p); // [WF] MAIN 0x1E6566
}

// [WF] MAIN 0x1ED510 ejectOccupants(v): each ped in the chain +0x1C/+0x22 leaves
// the vehicle (0x1E64B0) and is set burning (state 0x14) by the vehicle's killer +0x16.
function ejectOccupants(m, v) {
  let bx = m.u16(v + 0x1c); // [WF] MAIN 0x1ED516 (drafts/missions)
  while (bx !== 0) { // [WF] MAIN 0x1ED51A / 0x1ED54D
    const p = m.g.x22013e + bx; // [WF] MAIN 0x1ED51F..0x1ED525
    exit1E64B0(m, p); // [WF] MAIN 0x1ED52B..0x1ED52C
    m.w16(p + 0x16, m.u16(v + 0x16)); // [WF] MAIN 0x1ED531..0x1ED535
    m.w8(p + 0x19, 0x14); // [WF] MAIN 0x1ED53C
    m.w8(p + 0xa, m.u8(p + 0xa) | 8); // [WF] MAIN 0x1ED539..0x1ED543
    bx = m.u16(p + 0x22); // [WF] MAIN 0x1ED549 (read after 0x1E64B0, which clears it when +0x24 was set)
  }
}

// [WF] MAIN 0x1ED760 vehicleBurn(v, reward): count down +0x14; on expiry go to the
// next state and, if the killer +0x16 is one of the local player's four agents,
// add `reward` to dword [0x214B20].
function vehicleBurn(m, ctx, v, reward) {
  const h = ((m.u16(v + 0x14) - 1) << 16) >> 16; // [WF] MAIN 0x1ed767..0x1ed76c
  m.w16(v + 0x14, h);
  if (h < 0) { // [WF] MAIN 0x1ed770
    m.w8(v + 0x19, m.u8(v + 0x19) + 1); // [WF] MAIN 0x1ed775..0x1ed77e
    const killer = m.u16(v + 0x16); // [WF] MAIN 0x1ed77a
    if (killer !== 0) {
      // first agent index of the local player: byte [0x212581 + 1047 * i16 [0x214B46]] (outside the block)
      const base = ctx.globals.get("agentBase"); // [WF] MAIN 0x1ed786..0x1ed7ac
      if (base === null) throw new Unported("outside value", "byte [0x212581 + 1047*[0x214B46]] unknown");
      const k = m.g.x22013e + killer;
      if (k >= m.g.x220140 + base * 0x5c && k < m.g.x220140 + (base + 4) * 0x5c) ctx.globals.add("0x214B20", reward); // [WF] MAIN 0x1ed7b1..0x1ed7dc
    }
  }
  m.w16(v + 0xa, m.u16(v + 0xa) | 0x108); // [WF] MAIN 0x1ed7e2..0x1ed7ed
  advanceFrame(m, ctx, v); // [WF] MAIN 0x1ed7f1
  ejectOccupants(m, v); // [WF] MAIN 0x1ed7fa
}

// [WF] MAIN 0x1ED690 vehicleIdle(v, n)
function vehicleIdle(m, ctx, v, n) {
  if (m.i16(v + 0x14) < 0) { // [WF] MAIN 0x1ED69A..0x1ED6E1 (drafts/missions): wrecked -> state n, spawn effect 0xD
    const x = s16(m.u16(v + 4) + 1), y = s16(m.u16(v + 6) + 1), z = m.i16(v + 8); // [WF] MAIN 0x1ED6A1..0x1ED6BF (INC; CWDE)
    m.w16(v + 0x14, 0x64); // [WF] MAIN 0x1ED6B5
    m.w8(v + 0x19, n); // [WF] MAIN 0x1ED6BC
    m.w16(v + 0xa, m.u16(v + 0xa) | 0x108); // [WF] MAIN 0x1ED6AC / 0x1ED6C0..0x1ED6C7
    const e = effect1D9420(m, x, y, z); // [WF] MAIN 0x1ED6CB
    if (e) m.w8(e + 0x19, 0xd); // [WF] MAIN 0x1ED6D3..0x1ED6DB
    return false; // [WF] MAIN 0x1ED6DF / 0x1ED759: nothing else this pass
  }
  const driver = m.u16(v + 0x1c); // [WF] MAIN 0x1ed6e2
  if (driver !== 0) {
    const p = m.g.x22013e + driver;
    if (((m.u8(p + 0x1c) & 2) || n === 7 || n === 0xb) && m.u8(p + 0x54) >= 0x20) { // [WF] MAIN 0x1ed6f5..0x1ed709
      const g = ctx.globals; // [WF] MAIN 0x1ED70B..0x1ED735 (drafts/missions): run-over area hit, bits 1
      area1C68B0(m, ctx, v, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C"), 0xf0, 0xf0, 0x100, 1);
    }
  }
  m.w8(v + 0x1a, (m.u8(v + 0x1a) + 0x20) & 0xc0); // [WF] MAIN 0x1ed73d..0x1ed745
  advanceFrame(m, ctx, v); // [WF] MAIN 0x1ed748
  vehicleDamage(m, ctx, v); // [WF] MAIN 0x1ed751
  return true;
}
// [WF] MAIN 0x1D9420 effect1D9420(x, y, z) (drafts/missions): first free effect record
// (0x22DEA0..0x22FCA0, stride 0x1E), type 3, placed at (x, y, z); 0 if none.
function effect1D9420(m, x, y, z) {
  for (let e = m.g.x22dea0; e < m.g.x22fca0; e += 0x1e) { // [WF] MAIN 0x1D9421..0x1D9487
    if (m.u8(e + 0x18) !== 0) continue; // [WF] MAIN 0x1D942E
    m.w16(e + 4, x); m.w16(e + 6, y); m.w16(e + 8, z); // [WF] MAIN 0x1D9434..0x1D9448
    m.w8(e + 0x18, 3); // [WF] MAIN 0x1D9455
    m.w16(e + 0xa, 0); m.w16(e + 0x10, 0); m.w16(e + 0x12, 0xffff); // [WF] MAIN 0x1D945E..0x1D946C
    placeObject(m.level, e - m.base, m.i16(e + 4), m.i16(e + 6), m.i16(e + 8)); // [WF] MAIN 0x1D944C..0x1D9472 (0x1DD700)
    return e; // [WF] MAIN 0x1D947A
  }
  return 0; // [WF] MAIN 0x1D9489
}

export function updateVehicles(m, ctx, stats = {}) {
  const hit = (k) => (stats[k] = (stats[k] ?? 0) + 1);
  for (let v = m.g.x225d40; v < ctx.vehiclesEnd; v += STRIDE) { // [WF] MAIN 0x1ed8c3..0x1ed8ce, 0x1ededa..0x1edee5
    if (m.u8(v + 0x18) === 0) continue; // [WF] MAIN 0x1ed8d4
    let si = 0; // [WF] MAIN 0x1ed8e2
    const ref = m.u16(v + 0x20); // [WF] MAIN 0x1ed8de
    if (ref !== 0) { // [WF] MAIN 0x1ed8e9..0x1ed938: follow the ped at +0x20 with offset +0x22/+0x24/+0x26
      const p = m.g.x22013e + ref;
      const gx = s16(m.u16(p + 4) + m.u16(v + 0x22));
      const gy = s16(m.u16(p + 6) + m.u16(v + 0x24));
      const gz = s16(m.u16(p + 8) + m.u16(v + 0x26));
      ctx.globals.set("0x214B58", gx); ctx.globals.set("0x214B5A", gy); ctx.globals.set("0x214B5C", gz);
      placeRecord(m, v, gx, gy, gz);
    } else { // [WF] MAIN 0x1ed942..0x1ed95a
      ctx.globals.set("0x214B58", m.i16(v + 4)); ctx.globals.set("0x214B5A", m.i16(v + 6)); ctx.globals.set("0x214B5C", m.i16(v + 8));
    }
    const state = m.u8(v + 0x19); // [WF] MAIN 0x1ed960
    hit(`veh.state${state}`);
    const dir = () => m.u8(v + 0x1a);
    // [WF] helper shapes, e.g. A: MAIN 0x1ed978..0x1ed99b, C: MAIN 0x1ed9d7..0x1ed9f8, kind: MAIN 0x1eda90..0x1edb0a
    const A = (n, base) => { vehicleIdle(m, ctx, v, n); return base + oct(dir()); };
    const C = (base) => { advanceFrame(m, ctx, v); return base + quad(dir()); };
    const kind = (b0, b1, b2) => { // +0xE selects a sub-model, 1 facing bit each
      const k = m.u16(v + 0xe);
      return k === 0 ? b0 + half(dir()) : k === 1 ? b1 + half(dir()) : k === 2 ? b2 + half(dir()) : 0;
    };
    switch (state) { // [WF] MAIN 0x1ed963 CMP DL,0x2b; JA tail; JMP [0x1ed808 + 4*state]
      case 1: case 2: si = A(3, 0x190); break; // [WF] MAIN 0x1ed978
      case 5: case 6: vehicleIdle(m, ctx, v, 7); si = 0x1a0 + quad(dir()); break; // [WF] MAIN 0x1eda03 (note: quad, not oct)
      case 9: case 10: vehicleIdle(m, ctx, v, 0xb); si = kind(0x1ac, 0x1b2, 0x1b8); break; // [WF] MAIN 0x1eda88
      case 12: advanceFrame(m, ctx, v); si = kind(0x1b0, 0x1b6, 0x1bc); break; // [WF] MAIN 0x1edba3
      case 13: case 14: si = A(0xf, 0x1be); break; // [WF] MAIN 0x1edc2e
      case 16: si = 0x1ca + quad(dir()); break; // [WF] MAIN 0x1edc8d
      case 17: case 18: si = A(0x13, 0x206); break; // [WF] MAIN 0x1edcb0
      case 4: si = C(0x19c); break; // [WF] MAIN 0x1ed9d7
      case 8: si = C(0x1a8); break; // [WF] MAIN 0x1eda60
      case 20: si = C(0x212); break; // [WF] MAIN 0x1edd0d
      case 28: case 29: si = A(0x1e, 0x216); break; // [WF] MAIN 0x1edd35
      case 31: si = 0x222 + quad(dir()); break; // [WF] MAIN 0x1edd92
      case 36: case 37: si = A(0x26, 0x1d6); break; // [WF] MAIN 0x1eddb4
      case 39: si = C(0x1e2); break; // [WF] MAIN 0x1ede11
      case 40: case 41: si = A(0x2a, 0x1ee); break; // [WF] MAIN 0x1ede39
      case 43: si = C(0x1fa); break; // [WF] MAIN 0x1ede90
      case 3: vehicleBurn(m, ctx, v, 0x249f0); si = 0x198 + quad(dir()); break; // [WF] MAIN 0x1ed9a6
      case 7: vehicleBurn(m, ctx, v, 0x1e8480); si = 0x1a4 + quad(dir()); break; // [WF] MAIN 0x1eda30
      case 11: vehicleBurn(m, ctx, v, 0xdbba0); si = kind(0x1ae, 0x1b4, 0x1ba); break; // [WF] MAIN 0x1edb15
      case 15: vehicleBurn(m, ctx, v, 0x2328); si = 0x1c6 + quad(dir()); break; // [WF] MAIN 0x1edc5c
      case 19: vehicleBurn(m, ctx, v, 0xafc8); si = 0x20e + quad(dir()); break; // [WF] MAIN 0x1edcdd
      case 30: vehicleBurn(m, ctx, v, 0xc350); si = 0x21e + quad(dir()); break; // [WF] MAIN 0x1edd62
      case 38: vehicleBurn(m, ctx, v, 0x9c40); si = 0x1de + quad(dir()); break; // [WF] MAIN 0x1edde1
      case 42: vehicleBurn(m, ctx, v, 0x88b8); si = 0x1f6 + quad(dir()); break; // [WF] MAIN 0x1ede63
      default: break; // [WF] MAIN 0x1ed808[0, 21..27, 32..35] = 0x1edeb8 and 0x1ed966 JA: tail with si = 0
    }
    setAnim(m, ctx, v, si); // [WF] MAIN 0x1edeb8..0x1eded6
  }
}
