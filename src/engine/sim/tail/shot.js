// Bullet effect helpers called by effect states 29/30 (0x1D2FF3 / 0x1D3064):
// 0x1DD410 (step along a direction), 0x1C6180 (solid-tile probe) and 0x1C78A0
// (hit scan over the 128x128 thing grid). [WF] drafted from disassembly.
// Outside-block memory (MAIN data object, e.g. the tile-solid table 0x20E540)
// is read at its original address through ctx.data (Machine).
import { Unported, s16 } from "./mem.js";
import { random } from "../rng.js";

const tdiv2 = (v, n) => Math.trunc((v | 0) / 2 ** n); // SAR/SHL/SBB/SAR idiom: truncation toward 0
const irem = (a, b) => (a | 0) % (b | 0) | 0; // IDIV remainder, sign of dividend
const half = (v) => Math.trunc(s16(v) / 2); // MOVSX; SAR 31; SUB; SAR 1 (truncating /2)

// [WF] MAIN 0x1DD410(speed, dir, pitch): moves the scratch words by speed along
// dir (x: 0x20EB90, y: 0x20ED90) and pitch (z: 0x20EB90 indexed by pitch).
export function step1DD410(ctx, speed, dir, pitch) {
  const g = ctx.globals, d = ctx.data;
  const sp = speed & 0xffff; // [WF] MAIN 0x1DD41A MOV DX,[ESP+8] (EDX zeroed)
  const cx = Math.imul(d.i16(d.g.x20eb90 + 2 * (dir & 0xffff)), sp) >> 8; // [WF] MAIN 0x1DD41F..0x1DD431
  g.set("0x214B58", g.get("0x214B58") + cx); // [WF] MAIN 0x1DD42A..0x1DD436
  const cy = Math.imul(d.i16(d.g.x20ed90 + 2 * (dir & 0xffff)), sp) >> 8; // [WF] MAIN 0x1DD43C..0x1DD450
  g.set("0x214B5A", g.get("0x214B5A") + cy); // [WF] MAIN 0x1DD449..0x1DD455
  const cz = Math.imul(d.i16(d.g.x20eb90 + 2 * (pitch & 0xffff)), sp) >> 8; // [WF] MAIN 0x1DD45B..0x1DD474
  g.set("0x214B5C", g.get("0x214B5C") + cz); // [WF] MAIN 0x1DD46D..0x1DD479
}

// tile class solid? byte [0x20E540 + COL[tile]] ([0x214AF0] = COL01.DAT, [PROVEN])
function solid(ctx, idx, layer, at) {
  const tile = ctx.map.byte(ctx.map.columnPointer(idx, at) + layer, at); // [ESI + idx*4] -> column; + layer
  return ctx.data.u8(ctx.data.g.x20e540 + ctx.col[tile]) !== 0;
}

// [WF] MAIN 0x1C6180(x, y, z): 1 if any of the 4 tiles at (x|x+0x10, y|y+0x10)
// on layer z/128 is solid; 0 when z >= 0x600.
export function solid1C6180(ctx, x, y, z) {
  x = s16(x); y = s16(y); z = s16(z);
  if (z >= 0x600) return 0; // [WF] MAIN 0x1C6187 CMP word [ESP+0x24],0x600; JGE
  const row = tdiv2(irem(y, 0x6000), 8) << 7; // [WF] MAIN 0x1C6194..0x1C61B7
  const col = tdiv2(x & 0xff00, 8); // [WF] MAIN 0x1C61BA..0x1C61D5 (EBP)
  const layer = tdiv2(z, 7); // [WF] MAIN 0x1C61E9..0x1C61FE (ECX)
  if (solid(ctx, row + col, layer, 0x1c6204)) return 1; // [WF] MAIN 0x1C61D7..0x1C6228
  const row2 = tdiv2(irem((y + 0x10) | 0, 0x6000), 8) << 7; // [WF] MAIN 0x1C622D..0x1C624B (EBX)
  if (solid(ctx, row2 + col, layer, 0x1c6256)) return 1; // [WF] MAIN 0x1C624E..0x1C627B
  const col2 = tdiv2(((x + 0x10) | 0) & 0xff00, 8); // [WF] MAIN 0x1C627C..0x1C6293
  if (solid(ctx, row + col2, layer, 0x1c62a0)) return 1; // [WF] MAIN 0x1C6296..0x1C62C7
  if (solid(ctx, row2 + col2, layer, 0x1c62cf)) return 1; // [WF] MAIN 0x1C62C8..0x1C62EF
  return 0; // [WF] MAIN 0x1C62F0
}

// [WF] MAIN 0x1C78A0(e, x, y, z, w, h, d, bits): scans the grid cells covering
// [x-w, x+w] x [y-h, y+h] (cell steps of 0x100) and returns the LAST thing hit
// (ESI), 0 if none. Hits set +0xC |= bits and decrement +0x14 (health).
export function hit1C78A0(m, ctx, e, x, y, z, w, h, d, bits) {
  x = s16(x); y = s16(y); z = s16(z); w = s16(w); h = s16(h); d = s16(d);
  let esi = 0; // [WF] MAIN 0x1C78B7
  if (y - h <= 0) return 0; // [WF] MAIN 0x1C78AB..0x1C78BB (JLE -> return ESI = 0)
  const hw = half(w), hh = half(h);
  // box(thing, ex, ey, ez): |dx| <= hw + ex, |dy| <= hh + ey, tz + ez >= z, tz <= z + d
  const box = (t, ex, ey, ez) => {
    const tx = m.i16(t + 4), ty = m.i16(t + 6), tz = m.i16(t + 8);
    return tx + ex >= x - hw && tx - ex <= x + hw && ty + ey >= y - hh && ty - ey <= y + hh &&
      tz + ez >= z && tz <= z + d;
  };
  const hitWrite = (t) => { // +0xC |= bits; +0x14 -= 1 (word)
    m.w16(t + 0xc, m.u16(t + 0xc) | bits);
    m.w16(t + 0x14, m.u16(t + 0x14) - 1);
    esi = t;
  };
  for (let xs = ((x - w) | 0) & 0xff00; (((x + w) | 0) & 0xff00) >= xs; xs = (xs + 0x100) | 0) { // [WF] MAIN 0x1C78C1..0x1C78D7, 0x1C8551..0x1C8570
    const col = (xs >> 8) & 0x7f; // [WF] MAIN 0x1C78F7..0x1C7901
    for (let ys = ((y - h) | 0) & 0xff00; (((y + h) | 0) & 0xff00) >= ys; ys = (ys + 0x100) | 0) { // [WF] MAIN 0x1C78E0..0x1C78F3, 0x1C852C..0x1C854B
      let link = m.u16(m.g.x21813e + 2 * (((ys & 0x7f00) >> 1) | col)); // [WF] MAIN 0x1C790A..0x1C791B
      let n = 0; // [WF] MAIN 0x1C7923 [ESP+0x1C]
      while (link !== 0) { // [WF] MAIN 0x1C7927 / 0x1C8523
        const t = m.g.x22013e + link; // [WF] MAIN 0x1C7930..0x1C7939
        visit(t);
        link = m.u16(t); // [WF] MAIN 0x1C8510
        n++; // [WF] MAIN 0x1C8513..0x1C8518
        if ((n & 0xffff) >= 0x400) break; // [WF] MAIN 0x1C851C
      }
    }
  }
  return esi; // [WF] MAIN 0x1C8576

  function visit(t) {
    if (t === e) return; // [WF] MAIN 0x1C793F
    if (m.u8(t + 0xb) & 1) return; // [WF] MAIN 0x1C7947
    const type = m.u8(t + 0x18); // [WF] MAIN 0x1C7951
    if (type > 5) return; // [WF] MAIN 0x1C7954
    switch (type) { // [WF] MAIN 0x1C7961 table 0x1C77C4: 0,3 -> next; 1 ped; 2 vehicle; 4; 5 object
      case 1: return ped(t);
      case 2: return vehicle(t);
      case 4: return thing4(t);
      case 5: return object(t);
      default: return;
    }
  }

  function ped(t) { // [WF] MAIN 0x1C7969
    if (m.u8(t + 0xb) & 1) return; // [WF] MAIN 0x1C7969
    if (m.u8(t + 0xa) & 1) return; // [WF] MAIN 0x1C7973
    if (!box(t, 0x20, 0x20, 0x100)) return; // [WF] MAIN 0x1C797D..0x1C7A35
    const owner = m.g.x22013e + m.u16(e + 0x1c); // [WF] MAIN 0x1C7A3B..0x1C7A46 (ECX)
    const wl = m.u16(t + 0x44); // [WF] MAIN 0x1C7A48
    if (wl !== 0) {
      const w = m.g.x22013e + wl; // [WF] MAIN 0x1C7A53..0x1C7A5E
      if (m.u8(w + 0x19) === 0x11 && m.i16(w + 0x14) >= 0) { esi = t; return; } // [WF] MAIN 0x1C7A60..0x1C7A6B -> 0x1C850E
    }
    if (((t - m.g.x22013e) & 0xffff) === m.u16(e + 0x1c)) return; // [WF] MAIN 0x1C7A71..0x1C7A7F
    if (m.u8(t + 0x1c) & 2) { // [WF] MAIN 0x1C7A85
      const grp = (a) => tdiv2(Math.trunc(((a - m.g.x220140) | 0) / 0x5c), 3); // [WF] MAIN 0x1C7A8B..0x1C7AAE / 0x1C7AB1..0x1C7AD7
      if (grp(owner) === grp(t)) return; // [WF] MAIN 0x1C7ADA
    }
    if ((m.u8(t + 0x1c) & 0xc) && (m.u8(owner + 0x1c) & 0xc)) return; // [WF] MAIN 0x1C7AE3..0x1C7AED
    if (m.u16(t + 0x20) !== 0 || m.u16(owner + 0x20) !== 0) { // [WF] MAIN 0x1C7AF3..0x1C7AFF
      const v = (link) => Math.trunc(((((link & 0xffff) - 2) | 0) >>> 0) / 0x2e0); // SUB 2; DIV (unsigned)
      const a = v(owner - m.g.x22013e); // [WF] MAIN 0x1C7B05..0x1C7B22
      const b = v(m.u16(t + 0x20)); // [WF] MAIN 0x1C7B25..0x1C7B3F
      if (b === a) return; // [WF] MAIN 0x1C7B43
      const c = v(t - m.g.x22013e); // [WF] MAIN 0x1C7B4B..0x1C7B68
      const dd = v(m.u16(owner + 0x20)); // [WF] MAIN 0x1C7B6C..0x1C7B7C
      if (dd === c) return; // [WF] MAIN 0x1C7B7E
      if (dd === b) return; // [WF] MAIN 0x1C7B88
    }
    // [WF] MAIN 0x1C7B92..0x1C7B98: 0x1C67D0(e, t): t.+0x16 = e.+0x1C (attacker) when non-zero
    if (m.u16(e + 0x1c) !== 0) m.w16(t + 0x16, m.u16(e + 0x1c)); // [WF] MAIN 0x1C67D4..0x1C67E3
    const sel = (m.u8(t + 0x3c) & 0x60) >> 5; // [WF] MAIN 0x1C7B9D..0x1C7BAA
    // table 0x1C77DC: 0 -> 0x1C7C0B (always), 1/2/3 -> random(2/4/6) == 0 ([WF] MAIN 0x1C7BC1 / 0x1C7BF8 / 0x1C7C2F)
    if (sel !== 0 && random(m.level, [0, 2, 4, 6][sel]) !== 0) return;
    m.w16(t + 0x14, m.u16(t + 0x14) - 1); // [WF] MAIN 0x1C7BD8..0x1C7BE3 / 0x1C7C0B..0x1C7C14
    m.w16(t + 0xc, m.u16(t + 0xc) | bits); // [WF] MAIN 0x1C7BDC..0x1C7BE7 / 0x1C7C10..0x1C7C1E
    m.w8(t + 0x5b, m.u8(e + 0x1a)); // [WF] MAIN 0x1C7BEB..0x1C7BF0 (hit direction)
    esi = t; // [WF] MAIN 0x1C7BEE
  }

  function vehicle(t) { // [WF] MAIN 0x1C7D4E
    if (!box(t, 0x80, 0x80, 0x100)) return; // [WF] MAIN 0x1C7D4E..0x1C7E11
    if (m.u16(t + 0x1c) === m.u16(e + 0x1c)) return; // [WF] MAIN 0x1C7E17..0x1C7E1F
    m.w16(t + 0xc, m.u16(t + 0xc) | bits); // [WF] MAIN 0x1C7E25..0x1C7E31
    if (m.u16(e + 0x1c) !== 0) m.w16(t + 0x16, m.u16(e + 0x1c)); // [WF] MAIN 0x1C7E35 -> 0x1C67D0(e, t) (blame the shooter)
    m.w16(t + 0x14, m.u16(t + 0x14) - 1); // [WF] MAIN 0x1C7E3A..0x1C7E44
    esi = t; // [WF] MAIN 0x1C7E42 (DD 0x1C90E0 is the same code, [WF] instruction diff)
  }

  function thing4(t) { // [WF] MAIN 0x1C7C66
    if (m.u8(t + 0x19) !== 0xc) return; // [WF] MAIN 0x1C7C66
    if (m.u8(t + 0xa) & 1) return; // [WF] MAIN 0x1C7C70
    if (!box(t, 0x40, 0x40, 0x100)) return; // [WF] MAIN 0x1C7C7A..0x1C7D33
    m.w16(t + 0xc, m.u16(t + 0xc) | bits); // [WF] MAIN 0x1C7D39..0x1C7D45
    esi = t; // [WF] MAIN 0x1C7D43
  }

  function object(t) { // [WF] MAIN 0x1C7E4D
    const s = m.u8(t + 0x19);
    if (s > 0x2a) return; // [WF] MAIN 0x1C7E50
    const target = ctx.exe.u16(0x1c77ec + 4 * s) + ctx.exe.u16(0x1c77ec + 4 * s + 2) * 0x10000; // table 0x1C77EC
    switch (target) {
      case 0x1c8510: return;
      case 0x1c7e65: if (box(t, 0x40, 0x40, 0x100)) hitWrite(t); return; // [WF] MAIN 0x1C7E65..0x1C7F3C
      case 0x1c7f41: if (box(t, 0x20, 0x20, 0x190)) hitWrite(t); return; // [WF] MAIN 0x1C7F41..0x1C8018
      case 0x1c801d: if (box(t, 0x80, 0x80, 0x180)) hitWrite(t); return; // [WF] MAIN 0x1C801D..0x1C80DA
      // drafts/ai2: the remaining targets of table 0x1C77EC
      case 0x1c80df: // states 18, 19: hit without becoming the result (no MOV ESI,EBX before 0x1C8510)
        if (box(t, 0x40, 0x40, 0x80)) { m.w16(t + 0xc, m.u16(t + 0xc) | bits); m.w16(t + 0x14, m.u16(t + 0x14) - 1); } // [WF] MAIN 0x1C80DF..0x1C818E
        return;
      case 0x1c8193: if (box(t, 0x40, 0x40, 0x170)) hitWrite(t); return; // [WF] MAIN 0x1C8193..0x1C8244 (state 22)
      case 0x1c8249: if (box(t, 0x40, 0x40, 0x100)) esi = t; return; // [WF] MAIN 0x1C8249..0x1C82E1 -> 0x1C850E (state 25: no write)
      case 0x1c82e6: if (box(t, 0x40, 0x40, 0x100)) hitWrite(t); return; // [WF] MAIN 0x1C82E6..0x1C8397 (states 26, 27)
      case 0x1c839c: if (box(t, 0x80, 0x80, 0x100)) hitWrite(t); return; // [WF] MAIN 0x1C839C..0x1C8455 -> 0x1C850E (states 28..30)
      case 0x1c845a: // drafts/ai2 (state 38 in m19-ai): +0xC |= bits (no health change); blame via 0x1C67D0 when the shooter is type 3
        if (!box(t, 0x80, 0x80, 0x100)) return; // [WF] MAIN 0x1C845A..0x1C84EA
        m.w16(t + 0xc, m.u16(t + 0xc) | bits); // [WF] MAIN 0x1C84EC..0x1C84FA
        if (m.u8(e + 0x18) === 3 && m.u16(e + 0x1c) !== 0) m.w16(t + 0x16, m.u16(e + 0x1c)); // [WF] MAIN 0x1C84FE..0x1C8506 -> 0x1C67D0
        esi = t; // [WF] MAIN 0x1C850E
        return;
      default: throw new Unported(`0x${target.toString(16).toUpperCase()}`, `0x1C78A0 object state ${s}`);
    }
  }
}

export { random };
