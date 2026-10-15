// [WF] DRAFT: computer-syndicate agent AI, MAIN 0x1C9C90 and callees.
// Called from 0x1C9B40 (0x1C9BF7) once per pass for each live slot record
// rec = 0x210398 + 0x14 * (8p + j) of an AI player p.
// Slot record (0x14 bytes): +0 target index (byte; 0xFF none) into the
// 0x233EE2 objective table (stride 0xF), +2/+5/+6/+8/+9 counters/flags,
// +3 state (0..0xC), +4 saved state, +7 player, +0xA target link word,
// +0xC ped pointer, +0x10 dword.
// Arguments (cdecl, all on the stack): rec, j (byte), p (byte),
// order record 0x214604 + 14p, flag (byte).
// Unported callees throw.
import { order1D9A40 } from "./orders.js";
import { random } from "./rng.js";
import { Mem as PedMem, los1E4EE0, los1E50F0, dist1CB540 } from "./peds.js";

// THING = g.x22013e
// OBJ = g.x233ee2 // 15-byte entries
// PEDS = g.x220140

export class Unported extends Error {
  constructor(address, what = "") {
    super(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
    this.address = address;
  }
}
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
const s16 = (v) => (v << 16) >> 16;
const jt = (ctx, table, i) => (ctx.exe.u16(table + 4 * i) | (ctx.exe.u16(table + 4 * i + 2) << 16)) >>> 0;

// 0x1C9C90
export function run1C9C90(m, ctx, rec, j, p, ord, flag) {
  const pedAt = () => u32(m, rec + 0xc);
  let ebp = pedAt(); // [WF] MAIN 0x1C9C9F
  if (m.u8(ebp + 0xb) & 1) { m.setU8(rec + 3, 5); return; } // [WF] MAIN 0x1C9CA2..0x1C9CAC
  let edi = m.g.x233ee2 + 15 * m.u8(rec); // [WF] MAIN 0x1C9CB1..0x1C9CC1
  const w = m.g.x22013e + m.u16(ebp + 0x3a); // [WF] MAIN 0x1C9CC3..0x1C9CD0 [ESP+8]
  m.setU16(w + 0x14, m.u16(m.g.x20e76a + 2 * m.u8(w + 0x19)) >> 2); // [WF] MAIN 0x1C9CD4..0x1C9CFD (SAR/SBB of a non-negative value)
  m.setU16(ord + m.build.order.x, j & 0xff); // [WF] MAIN 0x1C9D01..0x1C9D07; DD 0x1CB527 (+9)
  m.setU8(ord + m.build.order.code, 6); // [WF] MAIN 0x1C9D12
  order1D9A40(m, ctx, p); // [WF] MAIN 0x1C9D0E..0x1C9D16
  let toSwitch = false;
  const ped = pedAt(); // [WF] MAIN 0x1C9D1B
  if (m.u8(ped + 0xc) & 0x40) { // [WF] MAIN 0x1C9D1E..0x1C9D27
    if (m.i16(ped + 0x14) < 2) { // [WF] MAIN 0x1C9D29..0x1C9D2E (JGE signed)
      if (random(m.level, 0x64) < 5) { m.setU8(rec + 3, 4); toSwitch = true; } // [WF] MAIN 0x1C9D30..0x1C9D44 (CMP AX,5 JNC)
    } else {
      m.setU8(ord + m.build.order.code, 0x18); // [WF] MAIN 0x1C9D47
      order1D9A40(m, ctx, p); // [WF] MAIN 0x1C9D4B
      const e = pedAt(); // [WF] MAIN 0x1C9D50
      m.setU8(rec + 2, 1); // [WF] MAIN 0x1C9D53
      m.setU16(rec + 0xa, m.u16(e + 0x16)); // [WF] MAIN 0x1C9D5A..0x1C9D61
      const dh = m.u8(rec + 3); // [WF] MAIN 0x1C9D5E
      if (dh !== 0xc) { m.setU8(rec + 3, 0xc); m.setU8(rec + 8, 0xa); m.setU8(rec + 9, dh); } // [WF] MAIN 0x1C9D65..0x1C9D72
      m.setU8(rec + 5, 0); // [WF] MAIN 0x1C9D75
    }
  }
  if (!toSwitch && flag === 0 && m.u8(rec + 3) !== 0xc) return; // [WF] MAIN 0x1C9D79..0x1C9D84 -> 0x1CA280
  ebp = m.g.x22013e + m.u16(rec + 0xa); // [WF] MAIN 0x1C9D8A..0x1C9D91
  const st = m.u8(rec + 3);
  const call580 = () => run1CA580(m, ctx, ord, edi, p, j, rec, w);
  if (st <= 0xc) { // [WF] MAIN 0x1C9D97..0x1C9D99 JA 0x1CA238
    const t = jt(ctx, 0x1c9c3c, st); // [WF] MAIN 0x1C9DA4
    switch (t) {
      case 0x1c9dac: run1CAE70(m, ctx, rec); break; // [WF] MAIN 0x1C9DAC..0x1C9DB5
      case 0x1c9dba: m.setU8(rec + 3, 2); call580(); break; // [WF] MAIN 0x1C9DBA..0x1C9DDC
      case 0x1c9de1: // state 2
        if (objByte(m, ctx, edi + 6, 0x1c9de1) & 0x10) { // [WF] MAIN 0x1C9DE1..0x1C9DE5
          m.setU8(rec + 3, 0); // [WF] MAIN 0x1C9DF5
          const a = m.g.x210388 + 2 * m.u8(rec + 7); // [WF] MAIN 0x1C9DE7..0x1C9DF3
          if (m.u8(a)) m.setU8(a + 1, 0); // [WF] MAIN 0x1C9DF9..0x1C9DFE
          edi = run1CB280(m, ctx, edi); // [WF] MAIN 0x1C9E02..0x1C9E0B
        } else if (run1CAAE0(m, ctx, edi, rec, j, p, ord) & 0xff) { // [WF] MAIN 0x1C9E12..0x1C9E2D
          if (m.u16(edi) === 0) break; // [WF] MAIN 0x1C9E2F..0x1C9E33
          m.setU8(rec, m.u8(edi)); // [WF] MAIN 0x1C9E39..0x1C9E3D
          edi = m.g.x233ee2 + 15 * m.u16(edi); // [WF] MAIN 0x1C9E3F..0x1C9E4E
          if (objByte(m, ctx, edi + 7, 0x1c9e50) === 4) run1CB110(m, ctx, rec); // [WF] MAIN 0x1C9E50..0x1C9E5F
          else run1CB2D0(m, ctx, rec, edi); // [WF] MAIN 0x1C9E61..0x1C9E68
          call580(); // [WF] MAIN 0x1C9E6B..0x1C9E89
        } else {
          const k = (objByte(m, ctx, edi + 7, 0x1c9e8e) - 3) & 0xff; // [WF] MAIN 0x1C9E8E..0x1C9E95
          if (k <= 7) {
            const t2 = jt(ctx, 0x1c9c70, k); // [WF] MAIN 0x1C9E9C
            if (t2 === 0x1c9ea4) call580(); // [WF] MAIN 0x1C9EA4..0x1C9EBF
            else if (t2 !== 0x1c9ec2) throw new Unported(t2, "0x1C9C70 jump target");
          }
          run1CAAE0(m, ctx, edi, rec, j, p, ord); // [WF] MAIN 0x1C9EC2..0x1C9ED8
        }
        break;
      case 0x1c9ee0: m.setU8(ord + m.build.order.code, 0x10); order1D9A40(m, ctx, p); break; // [WF] MAIN 0x1C9EE0..0x1C9EF8
      case 0x1c9efd: { // state 6
        if (!(run1CA380(m, ctx, ord, ebp, rec, p) & 0xff)) break; // [WF] MAIN 0x1C9EFD..0x1C9F11
        const r = run1E4E70(m, ctx, u32(m, rec + 0xc), ebp, range(m, w)); // [WF] MAIN 0x1C9F17..0x1C9F4B
        m.setU8(rec + 3, r === ebp ? 10 : 9); // [WF] MAIN 0x1C9F4E..0x1C9F5B
        break;
      }
      case 0x1c9f63: { // state 10
        if (!(run1CA380(m, ctx, ord, ebp, rec, p) & 0xff)) break; // [WF] MAIN 0x1C9F63..0x1C9F7B
        const r = run1E4E70(m, ctx, u32(m, rec + 0xc), ebp, range(m, w)); // [WF] MAIN 0x1C9F81..0x1C9FB5
        if (r !== 0) { // [WF] MAIN 0x1C9FBC
          if (ebp === r) { // [WF] MAIN 0x1C9FC4
            if (run1CA290(m, ctx, rec, r, p) & 0xff) run1CA420(m, ctx, ord, u32(m, rec + 0xc), ebp, p, rec); // [WF] MAIN 0x1C9FC8..0x1C9FEF
            else run1CA3B0(m, ctx, rec, ord, p); // [WF] MAIN 0x1C9FF4..0x1CA003
          } else if (run1CA290(m, ctx, rec, r, p) & 0xff) run1CA420(m, ctx, ord, u32(m, rec + 0xc), r, p, rec); // [WF] MAIN 0x1CA008..0x1CA037
        } else if (run1CA290(m, ctx, rec, ebp, p) & 0xff) m.setU8(rec + 3, 9); // [WF] MAIN 0x1CA03C..0x1CA053
        else run1CA3B0(m, ctx, rec, ord, p); // [WF] MAIN 0x1CA058..0x1CA067
        break;
      }
      case 0x1ca06c: { // state 9
        if (!(run1CA380(m, ctx, ord, ebp, rec, p) & 0xff)) break; // [WF] MAIN 0x1CA06C..0x1CA084
        if (!(run1CA290(m, ctx, rec, ebp, p) & 0xff)) { run1CA3B0(m, ctx, rec, ord, p); break; } // [WF] MAIN 0x1CA08A..0x1CA09B / 0x1CA184..0x1CA193
        const r = run1E4E70(m, ctx, u32(m, rec + 0xc), ebp, range(m, w)); // [WF] MAIN 0x1CA0A1..0x1CA0DA
        if (r === 0) { // [WF] MAIN 0x1CA0E1..0x1CA0E3
          if (m.u8(rec + 5) !== 0) break; // [WF] MAIN 0x1CA136..0x1CA13A
          m.setU8(rec + 5, 1); // [WF] MAIN 0x1CA140
          orderAt(m, ord, 0x14, 0xff, 0x7f, 0x7f); // [WF] MAIN 0x1CA148..0x1CA15D; DD 0x1CB969..0x1CB97F
          order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA163
          m.setU8(ord + m.build.order.code, 4); // [WF] MAIN 0x1CA168
          m.setU16(ord + m.build.order.x, m.u16(rec + 0xa)); // [WF] MAIN 0x1CA16F..0x1CA174; DD 0x1CB996 (+9)
          order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA177
        } else if (r === ebp) run1CA420(m, ctx, ord, u32(m, rec + 0xc), ebp, p, rec); // [WF] MAIN 0x1CA0E5..0x1CA0FD
        else if (run1CA290(m, ctx, rec, r, p) & 0xff) run1CA420(m, ctx, ord, u32(m, rec + 0xc), r, p, rec); // [WF] MAIN 0x1CA102..0x1CA131
        break;
      }
      case 0x1ca198: call580(); m.setU8(rec + 3, 2); break; // [WF] MAIN 0x1CA198..0x1CA1BA
      case 0x1ca1bf: // state 11
        if (m.u8(pedAt() + 0x19) === 0) break; // [WF] MAIN 0x1CA1BF..0x1CA1C6
        m.setU8(ord + m.build.order.code, 0x18); // [WF] MAIN 0x1CA1D8
        order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA1DC
        m.setU8(rec, 0xff); m.setU8(rec + 2, 0); m.setU8(rec + 5, 0); m.setU8(rec + 6, 0); // [WF] MAIN 0x1CA1E1..0x1CA1EC
        m.setU16(rec + 0xa, 0); setU32(m, rec + 0x10, 0); // [WF] MAIN 0x1CA1F0..0x1CA1F9
        break;
      case 0x1ca202: { // state 12
        const s = m.u8(pedAt() + 0x19); // [WF] MAIN 0x1CA202..0x1CA205
        if (s === 0x16 || s === 0x12) break; // [WF] MAIN 0x1CA208..0x1CA210
        const cl = (m.u8(rec + 8) - 1) & 0xff; // [WF] MAIN 0x1CA212..0x1CA215
        m.setU8(rec + 8, cl); // [WF] MAIN 0x1CA217
        if (cl) break; // [WF] MAIN 0x1CA21A
        const al = m.u8(rec + 9); // [WF] MAIN 0x1CA21C
        m.setU8(rec + 3, al); // [WF] MAIN 0x1CA21F
        if (al === 6 || al === 9 || al === 0xa) break; // [WF] MAIN 0x1CA222..0x1CA22C
        m.setU8(rec + 3, 6); m.setU8(rec + 4, al); m.setU8(rec + 5, cl); // [WF] MAIN 0x1CA22E..0x1CA235
        break;
      }
      case 0x1ca238: break;
      default: throw new Unported(t, "0x1C9C3C jump target");
    }
  }
  // 0x1CA238: idle agent away from its guard point -> state 8.
  const e = pedAt(); // [WF] MAIN 0x1CA238
  // EDI is the entry computed on entry (0x1C9CB1) and is not refreshed when state 0
  // (0x1CAE70) picks a new rec[0]; for rec[0] == 0xFF on entry it points past MAIN's data.
  const ob = (a) => objByte(m, ctx, a, 0x1ca246);
  const ow = (a) => ob(a) | (ob(a + 1) << 8);
  if (m.u8(e + 0x19) !== 0 || m.u8(rec) === 0xff || ob(edi + 7) !== 1 || ob(edi + 8) !== 3) return; // [WF] MAIN 0x1CA23B..0x1CA250
  if (m.i16(e + 4) !== ow(edi + 9) || m.i16(e + 6) !== ow(edi + 0xb) || m.i16(e + 8) !== ow(edi + 0xd)) // [WF] MAIN 0x1CA252..0x1CA27A (MOVSX vs zero-extended)
    m.setU8(rec + 3, 8); // [WF] MAIN 0x1CA27C
}

// Byte read that may fall past MAIN's last object (0x234662): that memory is not
// part of the modelled region, so its value must come from ctx.outsideMain(a)
// (a live dump) or the path stays Unported.
function objByte(m, ctx, a, at) {
  if (a < m.g.x234662) return m.u8(a);
  const v = ctx.outsideMain?.(a);
  if (v === undefined) throw new Unported(at, `read of 0x${a.toString(16).toUpperCase()} past MAIN's data (stale objective entry, needs a live dump)`);
  return v & 0xff;
}

// u16 [0x20E6F2 + 2 * weapon type] * 9 / 10 (IDIV), then CWDE.
function range(m, w) {
  const d = m.u16(m.g.x20e6f2 + 2 * m.u8(w + 0x19)); // [WF] MAIN 0x1C9F1B..0x1C9F22
  return s16(((d * 9) / 10) | 0); // [WF] MAIN 0x1C9F2A..0x1C9F3F (non-negative IDIV, CWDE)
}

// ---------------------------------------------------------------- drafts/ai2
// Entry bytes/words of the 0x233EE2 table (the entry pointer may be stale, see objByte).
const eb = (m, ctx, a, at) => objByte(m, ctx, a, at);
const ew = (m, ctx, a, at) => objByte(m, ctx, a, at) | (objByte(m, ctx, a + 1, at) << 8);
function setEntryByte(m, a, v, at) {
  if (a >= m.g.x234662) throw new Unported(at, `write of 0x${a.toString(16).toUpperCase()} past MAIN's data`);
  m.setU8(a, v & 0xff);
}
// Order record words x/y/z and the code byte: base +0/+2/+4 and +0xD; DD +9/+0xB/+0xD and +8
// ([WF] DD 0x1CBDD2..0x1CBDE9, the counterpart of MAIN 0x1CA5F2..0x1CA608; m.build.order).
const orderAt = (m, ord, code, x, y, z) => {
  const o = m.build.order;
  m.setU8(ord + o.code, code);
  if (x !== undefined) m.setU16(ord + o.x, x & 0xffff);
  if (y !== undefined) m.setU16(ord + o.y, y & 0xffff);
  if (z !== undefined) m.setU16(ord + o.z, z & 0xffff);
};
// Objective record k of 0x233E6A (14 bytes: +4 kind word, +8/+0xA/+0xC position words).
// OREC = g.x233e6a

// 0x1CA580(ord, entry, p, j, rec, w): issue the order for the slot's current entry.
function run1CA580(m, ctx, ord, edx, p, j, rec, w) {
  const at = 0x1ca580;
  const ah = eb(m, ctx, edx + 7, at); // [WF] MAIN 0x1CA598
  if (ah === 1) { // [WF] MAIN 0x1CA59B
    const s = eb(m, ctx, edx + 8, at); // [WF] MAIN 0x1CA5A4
    if (s === 0xc || s === 0xd || s === 0xe) { setEntryByte(m, edx + 9, j, at); setEntryByte(m, edx + 0xa, 0, at); } // [WF] MAIN 0x1CA5A7..0x1CA5B8 (AX = j, AH = 0)
    if (eb(m, ctx, edx + 8, at) === 9) { // [WF] MAIN 0x1CA5BC..0x1CA5C0
      const t = m.g.x22013e + ew(m, ctx, edx + 9, at); // [WF] MAIN 0x1CA5C2..0x1CA5C8
      if (m.u8(t + 0xb) & 1) { // [WF] MAIN 0x1CA5CD..0x1CA5D1
        setEntryByte(m, edx + 8, 3, at); // [WF] MAIN 0x1CA5D3
        for (const [o, f] of [[9, 4], [0xb, 6], [0xd, 8]]) { const v = m.u16(t + f); setEntryByte(m, edx + o, v, at); setEntryByte(m, edx + o + 1, v >> 8, at); } // [WF] MAIN 0x1CA5D7..0x1CA5EB
      }
    }
    orderAt(m, ord, eb(m, ctx, edx + 8, at), ew(m, ctx, edx + 9, at), ew(m, ctx, edx + 0xb, at), ew(m, ctx, edx + 0xd, at)); // [WF] MAIN 0x1CA5EF..0x1CA608
    order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA60C..0x1CA618 (byte [ESP+0x1C] = p)
    m.setU8(rec + 3, 2); // [WF] MAIN 0x1CA620
    return;
  }
  const k = (ah - 2) & 0xff; // [WF] MAIN 0x1CA629..0x1CA62D
  if (k > 8) return; // [WF] MAIN 0x1CA62F JA 0x1CA94E
  const t = jt(ctx, 0x1ca514, k); // [WF] MAIN 0x1CA63A
  const ped = () => u32(m, rec + 0xc);
  switch (t) {
    case 0x1ca642: { // entry kind 2: hold the first carried weapon of type 0xC (order 0xA)
      let e = m.g.x22013e + m.u16(ped() + 0x3a); // [WF] MAIN 0x1CA642..0x1CA653
      if (m.u8(e + 0x19) !== 0xc) { // [WF] MAIN 0x1CA655..0x1CA65D (CL stays 0)
        for (;;) {
          const dx = m.u16(e + 0x1c); // [WF] MAIN 0x1CA65F
          if (dx === 0) return; // [WF] MAIN 0x1CA663..0x1CA67F (CL == 0 -> 0x1CA94E)
          e = m.g.x22013e + dx; // [WF] MAIN 0x1CA668..0x1CA670
          if (m.u8(e + 0x19) === 0xc) break; // [WF] MAIN 0x1CA675..0x1CA67B
        }
      }
      m.setU16(ord + m.build.order.x, (e - m.g.x22013e) & 0xffff); // [WF] MAIN 0x1CA685..0x1CA68A; DD 0x1CBE6B (+9)
      m.setU8(ord + m.build.order.code, 0xa); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA68D..0x1CA69D
      return;
    }
    case 0x1ca6aa: // entry kind 3: attack the agents of player rec[6]
      if (u32(m, rec + 0x10) !== 0) { run1CB330(m, ctx, rec, ord, p, w, 0); return; } // [WF] MAIN 0x1CA6AA..0x1CA6BB
      if (m.u8(rec + 6) === 0xff) m.setU8(rec + 6, eb(m, ctx, edx + 9, at)); // [WF] MAIN 0x1CA6C8..0x1CA6D1
      setU32(m, rec + 0x10, run1E85C0(m, m.u8(rec + 6))); // [WF] MAIN 0x1CA6D4..0x1CA6E7
      return;
    case 0x1ca6ef: { // entry kind 4: per objective record rec[6] (table 0x1CA538)
      const r = m.g.x233e6a + 14 * m.u8(rec + 6); // [WF] MAIN 0x1CA6EF..0x1CA6FD
      const kind = m.u16(r + 4); // [WF] MAIN 0x1CA6FF
      if (kind > 0x10) return; // [WF] MAIN 0x1CA706..0x1CA70A
      const t2 = jt(ctx, 0x1ca538, kind); // [WF] MAIN 0x1CA718
      if (t2 === 0x1ca94e) return;
      if (t2 === 0x1ca720) return run1CB330(m, ctx, rec, ord, p, w, 0); // [WF] MAIN 0x1CA720..0x1CA72C
      if (t2 === 0x1ca739) return run1CB330(m, ctx, rec, ord, p, w, 1); // [WF] MAIN 0x1CA739..0x1CA745
      if (t2 === 0x1ca84a) return run1CA960(m, ctx, rec, ord, p, w); // [WF] MAIN 0x1CA84A..0x1CA854
      if (t2 === 0x1ca752) return kind5at1CA752(m, ctx, rec, ord, p, w); // [WF] MAIN 0x1CA752
      if (t2 === 0x1ca861) { // objective kind 16: walk to the record position once
        if (m.u8(rec + 5) !== 0) return; // [WF] MAIN 0x1CA861..0x1CA865
        orderAt(m, ord, 3, m.u16(r + 8), m.u16(r + 0xa), m.u16(r + 0xc)); // [WF] MAIN 0x1CA86B..0x1CA8B9
        order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA8BD..0x1CA8C9
        m.setU8(rec + 5, 1); // [WF] MAIN 0x1CA8D1
        return;
      }
      throw new Unported(t2, "0x1CA538 jump target");
    }
    case 0x1ca8da: m.setU8(m.g.x210388 + 2 * m.u8(rec + 7), eb(m, ctx, edx + 9, at)); return; // [WF] MAIN 0x1CA8DA..0x1CA8E2
    case 0x1ca8ee: m.setU8(rec + 3, 4); return; // [WF] MAIN 0x1CA8EE
    case 0x1ca8f7: { // entry kind 7: count rec[6] down (from <= 0x64); 0 once the farthest local agent is within 0xF00
      const dl = m.u8(rec + 6); // [WF] MAIN 0x1CA8F7
      if (dl <= 0x64) m.setU8(rec + 6, (dl - 1) & 0xff); // [WF] MAIN 0x1CA8FA..0x1CA903 (JA unsigned)
      const e = ped();
      const t = run1E8850(m, ctx, e, m.u16(m.g.x214b46)); // [WF] MAIN 0x1CA906..0x1CA913
      if (t === 0) return; // [WF] MAIN 0x1CA91B..0x1CA91D
      const d = dist1CB540(ctx.exe, s16(m.u16(t + 4) - m.u16(e + 4)), s16(m.u16(t + 6) - m.u16(e + 6))) & 0xffff; // [WF] MAIN 0x1CA91F..0x1CA93C
      if (d < 0xf00) m.setU8(rec + 6, 0); // [WF] MAIN 0x1CA944..0x1CA94A (JNC)
      return;
    }
    case 0x1ca720: return run1CB330(m, ctx, rec, ord, p, w, 0); // [WF] MAIN 0x1CA720
    case 0x1ca739: return run1CB330(m, ctx, rec, ord, p, w, 1); // [WF] MAIN 0x1CA739
    case 0x1ca84a: return run1CA960(m, ctx, rec, ord, p, w); // [WF] MAIN 0x1CA84A
    default: throw new Unported(t, "0x1CA514 jump target");
  }
}

// 0x1CA752 (objective kind 5 of 0x1CA580): follow / shoot the holder of thing rec[0x10].
function kind5at1CA752(m, ctx, rec, ord, p, w) {
  if (m.u8(rec + 5) === 0) { // [WF] MAIN 0x1CA752..0x1CA756
    orderAt(m, ord, 0x14, 0xff, 0x7f, 0x7f); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA758..0x1CA779
    orderAt(m, ord, 5, u32(m, rec + 0x10) - m.g.x22013e); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA77E..0x1CA791
    m.setU8(rec + 5, 1); // [WF] MAIN 0x1CA799
    return;
  }
  const di = m.u16(u32(m, rec + 0x10) + 0x20); // [WF] MAIN 0x1CA7A2..0x1CA7A5
  if (di === 0) return; // [WF] MAIN 0x1CA7A9..0x1CA7AC
  const ebp = m.g.x22013e + di; // [WF] MAIN 0x1CA7D7..0x1CA7DB
  const ped = u32(m, rec + 0xc); // [WF] MAIN 0x1CA7E2
  const r = run1E4E70(m, ctx, ped, ebp, range(m, w)); // [WF] MAIN 0x1CA7B2..0x1CA7E6
  if (r === 0) { if (m.u8(ped + 0x19) === 0) m.setU8(rec + 5, 0); return; } // [WF] MAIN 0x1CA834..0x1CA842
  if (r === ebp) run1CA420(m, ctx, ord, ped, r, p, rec); // [WF] MAIN 0x1CA7F4..0x1CA823
  else if (run1CA290(m, ctx, rec, r, p) & 0xff) run1CA420(m, ctx, ord, ped, r, p, rec); // [WF] MAIN 0x1CA807..0x1CA823
  m.setU8(rec + 5, 1); // [WF] MAIN 0x1CA82B
}

// 0x1CB330(rec, ord, p, w, flag): attack the thing rec[0x10].
function run1CB330(m, ctx, rec, ord, p, w, flag) {
  const ecx = u32(m, rec + 0x10); // [WF] MAIN 0x1CB33C
  if (m.u8(ecx + 0xb) & 1) { // [WF] MAIN 0x1CB33F..0x1CB343: target dead
    setU32(m, rec + 0x10, 0); m.setU8(rec + 5, 0); // [WF] MAIN 0x1CB345..0x1CB350
    m.setU8(ord + m.build.order.code, 0xb); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CB35C..0x1CB360
    orderAt(m, ord, 0x14, 0x7f, 0x7f, 0x7f); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CB365..0x1CB37E
    return;
  }
  const ped = u32(m, rec + 0xc);
  if (m.u8(rec + 5) === 0) { // [WF] MAIN 0x1CB38B..0x1CB38F
    if (m.u16(ecx + 4) === m.u16(ped + 4) && m.u16(ped + 6) === m.u16(ecx + 6) && m.u16(ped + 8) === m.u16(ecx + 8)) { // [WF] MAIN 0x1CB395..0x1CB3B4
      const t = u32(m, rec + 0x10);
      orderAt(m, ord, 3, m.u16(t + 4) + 0x80, m.u16(t + 6), m.u16(t + 8)); // [WF] MAIN 0x1CB3B6..0x1CB3DB
    } else {
      orderAt(m, ord, 0x14, 0xff, 0x7f, 0x7f); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CB3ED..0x1CB40E
      orderAt(m, ord, 4, u32(m, rec + 0x10) - m.g.x22013e); // [WF] MAIN 0x1CB413..0x1CB423
    }
    order1D9A40(m, ctx, p); // [WF] MAIN 0x1CB426
    m.setU8(rec + 5, 1); // [WF] MAIN 0x1CB42E
    return;
  }
  const r = run1E4E70(m, ctx, ped, ecx, flag ? 0x100 : range(m, w)); // [WF] MAIN 0x1CB437..0x1CB47E
  if (r === 0) { if (m.u8(ped + 0x19) === 0) m.setU8(rec + 5, 0); return; } // [WF] MAIN 0x1CB488..0x1CB529
  const ebp = u32(m, rec + 0x10); // [WF] MAIN 0x1CB490
  if (r === ebp) { // [WF] MAIN 0x1CB493
    if (!flag) run1CA420(m, ctx, ord, ped, ebp, p, rec); // [WF] MAIN 0x1CB49E..0x1CB4E5
    else run1CA4B0(m, ctx, ord, ped, ebp, p, rec); // [WF] MAIN 0x1CB4AD..0x1CB4BB
    m.setU8(rec + 5, 1); // [WF] MAIN 0x1CB4ED
  } else if (!flag && run1CA290(m, ctx, rec, r, p) & 0xff) { // [WF] MAIN 0x1CB4C2..0x1CB4DB
    run1CA420(m, ctx, ord, ped, r, p, rec); // [WF] MAIN 0x1CB4DD..0x1CB4E5
    m.setU8(rec + 5, 1); // [WF] MAIN 0x1CB4ED
  }
  orderAt(m, ord, 0x14, 0xff, 0x7f, 0x7f); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CB4F1..0x1CB512
}

// 0x1CA420(ord, ped, target, p, rec): draw the first carried weapon, set modifiers, fire at target.
function run1CA420(m, ctx, ord, ped, target, p, rec) {
  m.setU8(rec + 5, 0); // [WF] MAIN 0x1CA42F
  orderAt(m, ord, 7, m.u16(ped + 0x3a)); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA437..0x1CA44E
  orderAt(m, ord, 0x14, 0x7f, 0x7f, 0xff); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA453..0x1CA46C
  orderAt(m, ord, 8, m.u16(target + 4), m.u16(target + 6), m.u16(target + 8) + 0x80); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA471..0x1CA496
}
// 0x1CA4B0(ord, ped, target, p, rec): hold the first carried weapon of type 1 (or the last one).
function run1CA4B0(m, ctx, ord, ped, target, p, rec) {
  m.setU8(rec + 5, 0); // [WF] MAIN 0x1CA4B8
  let e = m.g.x22013e + m.u16(ped + 0x3a); // [WF] MAIN 0x1CA4C0..0x1CA4CC
  while (m.u8(e + 0x19) !== 1 && m.u16(e + 0x1c) !== 0) e = m.g.x22013e + m.u16(e + 0x1c); // [WF] MAIN 0x1CA4D1..0x1CA4F2
  orderAt(m, ord, 7, e - m.g.x22013e); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA4BC / 0x1CA4F4..0x1CA508
}
// 0x1CA290(rec, target, p): may the slot attack target? (rec[1] = attack mask)
function run1CA290(m, ctx, rec, target, p) {
  const cl = m.u8(target + 0x1c); // [WF] MAIN 0x1CA29E
  const mask = m.u8(rec + 1);
  if (cl & 4) return mask & 1 ? 1 : 0; // [WF] MAIN 0x1CA2A4..0x1CA2B3
  if (cl & 2) { // [WF] MAIN 0x1CA2B8
    const q = Math.trunc(Math.trunc((target - m.g.x220140) / 0x5c) / 8); // [WF] MAIN 0x1CA2C1..0x1CA2DD (IDIV, then signed /8)
    // BUILD: stride
    if (m.u8(((m.g.x2124cc + 0xe) + m.build.player.stride * q) >>> 0) & 2) { // [WF] MAIN 0x1CA2E0..0x1CA300 (player +0xE bit 1: computer)
      if (q === (p & 0xff)) return 0; // [WF] MAIN 0x1CA302..0x1CA311
      return mask & 4 ? 1 : 0; // [WF] MAIN 0x1CA316..0x1CA31C
    }
    return mask & 2 ? 1 : 0; // [WF] MAIN 0x1CA328..0x1CA32E
  }
  if (cl & 1) return mask & 0x10 ? 1 : 0; // [WF] MAIN 0x1CA33A..0x1CA345
  if (cl & 8) return mask & 0x20 ? 1 : 0; // [WF] MAIN 0x1CA351..0x1CA35C
  if (cl & 0x10) return mask & 0x40 ? 1 : 0; // [WF] MAIN 0x1CA368..0x1CA36D
  return 1; // [WF] MAIN 0x1CA373
}
// 0x1CA380(ord, target, rec, p): 0 (and 0x1CA3B0) when target is dead, else 1.
function run1CA380(m, ctx, ord, target, rec, p) {
  if (!(m.u8(target + 0xb) & 1)) return 1; // [WF] MAIN 0x1CA385..0x1CA38A
  run1CA3B0(m, ctx, rec, ord, p); // [WF] MAIN 0x1CA38C..0x1CA39F
  return 0; // [WF] MAIN 0x1CA39D
}
// 0x1CA3B0(rec, ord, p): drop the target, back to the saved state.
function run1CA3B0(m, ctx, rec, ord, p) {
  m.setU16(rec + 0xa, 0); m.setU8(rec + 2, 0); // [WF] MAIN 0x1CA3BB..0x1CA3C1
  m.setU8(rec + 5, 0); m.setU8(rec + 3, m.u8(rec + 4)); // [WF] MAIN 0x1CA3C5..0x1CA3CC
  orderAt(m, ord, 0x14, 0x7f, 0x7f, 0x7f); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA3CF..0x1CA3F1
  m.setU8(ord + m.build.order.code, 0xb); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA3F9..0x1CA3FE
  if (m.u8(rec + 3) === 2) m.setU8(rec + 3, 8); // [WF] MAIN 0x1CA403..0x1CA40E
}
// 0x1E4E70(ped, target, range): target if a shot from ped would reach it (vehicle chains via 0x1E50F0), else 0.
function run1E4E70(m, ctx, ped, target, rng) {
  if (m.u8(target + 0x19) === 0x17) return 0; // [WF] MAIN 0x1E4E7E..0x1E4E88
  let ax = m.u16(target + 0x24); // [WF] MAIN 0x1E4E89
  if (ax === 0) return los1E4EE0(new PedMem(m.level), pedsCtx(m, ctx), ped, target, s16(rng)) >>> 0; // [WF] MAIN 0x1E4EC5..0x1E4ECB
  // [WF] MAIN 0x1E4E92..0x1E4EAC: follow the +0x24 chain to a vehicle (+0x18 == 2); EBX keeps the last link
  let ebx;
  while (ax !== 0) {
    ebx = m.g.x22013e + ax; // [WF] MAIN 0x1E4E97..0x1E4E9C
    if (m.u8(ebx + 0x18) === 2) break; // [WF] MAIN 0x1E4EA2..0x1E4EA6
    ax = m.u16(ebx + 0x24); // [WF] MAIN 0x1E4EA8
  }
  const r = los1E50F0(new PedMem(m.level), pedsCtx(m, ctx), ped, ebx, s16(rng)); // [WF] MAIN 0x1E4EAE..0x1E4EB9
  return r === ebx ? target : 0; // [WF] MAIN 0x1E4EBC..0x1E4EC0 / 0x1E4E84
}
function pedsCtx(m, ctx) {
  return { ...ctx.peds, map: ctx.mapFor(m.level.u16(113960)), data: { g: m.g, build: m.build, u8: (a) => m.u8(a) } }; // as step.js runPeds
}
// 0x1E85C0(p): the live agent of player p with the lowest threat score (weapons x mods x health).
const SCORE = { 2: 1, 3: 0x3e8, 4: 7, 5: 3, 6: 0xe, 7: 0x70, 8: 2, 9: 5 }; // [WF] table 0x1E8598
function run1E85C0(m, p) {
  // BUILD: stride
  const first = m.u8((m.g.x2124cc + 0xb5) + m.build.player.stride * (p & 0xffff)); // [WF] MAIN 0x1E85C3..0x1E85E5
  let esi = 0x989680, edi = 0; // [WF] MAIN 0x1E85EE..0x1E85F3
  for (let c = m.g.x220140 + 0x5c * first; c < m.g.x220140 + 0x5c * (first + 8); c += 0x5c) { // [WF] MAIN 0x1E85F5 / 0x1E86AC..0x1E86E4
    if (!(m.u8(c + 0x1d) & 4) || m.u8(c + 0xb) & 1) continue; // [WF] MAIN 0x1E8600..0x1E860E
    let eax = 0;
    for (let dx = m.u16(c + 0x3a); dx !== 0;) { // [WF] MAIN 0x1E8614..0x1E8626
      const e = m.g.x22013e + dx; // [WF] MAIN 0x1E8628..0x1E862E
      if (m.i16(e + 0x14) > 0) eax = (eax + (SCORE[m.u8(e + 0x19)] ?? 0)) >>> 0; // [WF] MAIN 0x1E8634..0x1E8677 (JLE signed; type - 2 > 7 skips)
      dx = m.u16(e + 0x1c); // [WF] MAIN 0x1E867C
    }
    eax = Math.imul(eax, ((m.u8(c + 0x3c) & 0x60) >> 5) + 1) >>> 0; // [WF] MAIN 0x1E8682..0x1E8695
    if (m.i16(c + 0x14) > 4) eax = (eax * 2) >>> 0; // [WF] MAIN 0x1E8698..0x1E869F
    if (eax < esi) { esi = eax; edi = c; } // [WF] MAIN 0x1E86A1..0x1E86A7 (JNC)
  }
  return edi; // [WF] MAIN 0x1E86EA
}
// 0x1E8850(ped, p): the live agent (first four of player p) farthest from ped; 0 if none.
function run1E8850(m, ctx, ped, p) {
  // BUILD: stride
  const first = m.u8((m.g.x2124cc + 0xb5) + m.build.player.stride * (p & 0xffff)); // [WF] MAIN 0x1E8858..0x1E8878
  let ebp = 0, esi = 0; // [WF] MAIN 0x1E888B..0x1E888D
  for (let b = m.g.x220140 + 0x5c * first; b < m.g.x220140 + 0x5c * (first + 4); b += 0x5c) { // [WF] MAIN 0x1E8886..0x1E8905 (JC)
    if (!(m.u8(b + 0x1d) & 4) || m.u8(b + 0xb) & 1) continue; // [WF] MAIN 0x1E8893..0x1E889D
    const d = dist1CB540(ctx.exe, s16(m.u16(b + 4) - m.u16(ped + 4)), s16(m.u16(b + 6) - m.u16(ped + 6))) & 0xffff; // [WF] MAIN 0x1E889F..0x1E88BA
    if (d > esi) { ebp = b; esi = d; } // [WF] MAIN 0x1E88C2..0x1E88C8 (JBE)
  }
  return ebp; // [WF] MAIN 0x1E8907
}
// 0x1CB280(e): follow the +2 links of entry e to the last one.
function run1CB280(m, ctx, e) {
  while (ew(m, ctx, e + 2, 0x1cb284) !== 0) e = m.g.x233ee2 + 15 * ew(m, ctx, e + 2, 0x1cb28d); // [WF] MAIN 0x1CB284..0x1CB2A2
  return e;
}
// 0x1CAAE0(entry, rec, j, p, ord): is the slot's entry done? 1 = done (and, for a
// last entry, the slot is reset and the chain is marked +6 |= 0x10).
function run1CAAE0(m, ctx, ebx, esi, j, p, ord) {
  const at = 0x1caae0;
  const dl = eb(m, ctx, ebx + 7, at); // [WF] MAIN 0x1CAAEF
  const ped = () => u32(m, esi + 0xc);
  let done = 0; // [ESP]
  if (dl === 1) { // [WF] MAIN 0x1CAAF9
    const al = eb(m, ctx, ebx + 8, at); // [WF] MAIN 0x1CAB02
    if (al < 9) { // [WF] MAIN 0x1CAB05..0x1CAB45
      if (al === 3) { if (m.u8(ped() + 0x19) === 0) done = 1; } // [WF] MAIN 0x1CAB4A..0x1CAB57
      else if (al === 4) { // [WF] MAIN 0x1CAB60..0x1CAB9D (MOVSX thing vs zero-extended entry words)
        const v9 = ew(m, ctx, ebx + 9, at), t = m.g.x22013e + v9;
        if (m.i16(t + 4) === v9 && m.i16(t + 6) === ew(m, ctx, ebx + 0xb, at) && m.i16(t + 8) === ew(m, ctx, ebx + 0xd, at)) done = 1;
      }
    } else if (al === 9) { if (ew(m, ctx, ebx + 9, at) === m.u16(ped() + 0x24)) done = 1; } // [WF] MAIN 0x1CABAC..0x1CABBD ([ESP] = DL = 1)
    else if (al < 0x14) { if (al >= 0xb && al <= 0xe) done = 1; } // [WF] MAIN 0x1CAB26..0x1CAB32
    else if (al === 0x14 || al === 0x19) done = 1; // [WF] MAIN 0x1CAB13..0x1CAB1B
  } else {
    const k = (dl - 2) & 0xff; // [WF] MAIN 0x1CABC5..0x1CABC9
    if (k <= 8) { // [WF] MAIN 0x1CABCB
      const t = jt(ctx, 0x1caa74, k); // [WF] MAIN 0x1CABD6
      switch (t) {
        case 0x1cac1f: done = 1; break; // [WF] MAIN 0x1CAC1F (kinds 2, 5)
        case 0x1cabde: { // kind 3: no live ped of player rec[6]
          let dh = 0;
          for (let i = 0, a = m.g.x220140 + 0x2e0 * m.u8(esi + 6); i < 8; i++, a += 0x5c) // [WF] MAIN 0x1CABDE..0x1CAC15
            if (m.u8(a + 0x18) !== 0 && !(m.u8(a + 0xb) & 1)) dh++; // [WF] MAIN 0x1CABFF..0x1CAC0B
          if ((dh & 0xff) === 0) done = 1; // [WF] MAIN 0x1CAC17..0x1CAC1F
          break;
        }
        case 0x1cac28: { // kind 4: objective record rec[6]
          const r = 14 * m.u8(esi + 6); // [WF] MAIN 0x1CAC28..0x1CAC36
          const kind = m.u16(m.g.x233e6a + 4 + r); // [WF] MAIN 0x1CAC38
          let hit = 0;
          if (kind <= 0x10) { // [WF] MAIN 0x1CAC3F..0x1CAC43
            const t2 = jt(ctx, 0x1caa98, kind); // [WF] MAIN 0x1CAC4E
            const th = () => u32(m, esi + 0x10);
            switch (t2) {
              case 0x1cad01: break;
              case 0x1cac56: hit = u32(m, esi + 0x10) === 0 ? 1 : 0; break; // [WF] MAIN 0x1CAC56..0x1CAC5A
              case 0x1cac69: { const dx = m.u16(th() + 0x20); hit = dx !== 0 && m.g.x22013e + dx === ped() ? 1 : 0; break; } // [WF] MAIN 0x1CAC69..0x1CAC8B
              case 0x1cac9a: hit = ((ped() - m.g.x22013e) & 0xffff) === m.u16(th() + 0x20) ? 1 : 0; break; // [WF] MAIN 0x1CAC9A..0x1CACAB
              case 0x1cacb3: { const e = ped(); hit = m.i16(e + 4) === m.u16(m.g.x233e6a + 8 + r) && m.i16(e + 6) === m.u16(m.g.x233e6a + 0xa + r) && m.i16(e + 8) === m.u16(m.g.x233e6a + 0xc + r) ? 1 : 0; break; } // [WF] MAIN 0x1CACB3..0x1CACEA
              case 0x1cacf2: hit = m.u8(th() + 0xb) & 1 ? 1 : 0; break; // [WF] MAIN 0x1CACF2..0x1CACF9
              default: throw new Unported(t2, "0x1CAA98 jump target");
            }
          }
          if (!hit) break; // [WF] MAIN 0x1CAD01..0x1CAD05 ([ESP] is 0 here)
          const ch = (m.u8(esi + 6) + 1) & 0xff; // [WF] MAIN 0x1CAD0B..0x1CAD10
          m.setU8(esi + 6, ch); // [WF] MAIN 0x1CAD1D
          if (m.u16(m.g.x233e6a + 4 + 14 * ch) !== 0) { run1CB110(m, ctx, esi); return 0; } // [WF] MAIN 0x1CAD20..0x1CAD3A (AL = [ESP] = 0)
          m.setU8(esi + 6, (ch - 1) & 0xff); // [WF] MAIN 0x1CAD3F..0x1CAD43
          done = 1;
          break;
        }
        case 0x1cad46: break; // kind 6
        case 0x1cadd1: if (m.u8(esi + 6) === 0) done = 1; break; // [WF] MAIN 0x1CADD1..0x1CADDB (kind 7)
        case 0x1cade4: if (u32(m, esi + 0x10) === 0) done = 1; break; // [WF] MAIN 0x1CADE4..0x1CADEE (kind 8)
        case 0x1cadf7: { // kind 9: the agent holds thing rec[0x10]
          const dx = m.u16(u32(m, esi + 0x10) + 0x20); // [WF] MAIN 0x1CADF7..0x1CADFA
          if (dx === 0 || m.g.x22013e + dx !== ped()) break; // [WF] MAIN 0x1CADFE..0x1CAE19
          setU32(m, esi + 0x10, 0); // [WF] MAIN 0x1CAE2E
          m.setU8(ord + m.build.order.code, 0xb); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CAE1F..0x1CAE3A
          done = 1; // [WF] MAIN 0x1CAE3F..0x1CAE44
          break;
        }
        case 0x1cae4c: if (m.u8(u32(m, esi + 0x10) + 0xb) & 1) done = 1; break; // [WF] MAIN 0x1CAE4C..0x1CAE59 (kind 10)
        default: throw new Unported(t, "0x1CAA74 jump target");
      }
    }
  }
  if (!done) return 0; // [WF] MAIN 0x1CAD46..0x1CAD4A
  if (ew(m, ctx, ebx, at) !== 0) return 1; // [WF] MAIN 0x1CAD50..0x1CAD56 (another entry follows)
  m.setU8(esi, 0xff); m.setU8(esi + 2, 0); m.setU8(esi + 3, 0); m.setU8(esi + 5, 0); m.setU8(esi + 6, 0); // [WF] MAIN 0x1CAD58..0x1CAD67
  setU32(m, esi + 0x10, 0); m.setU16(esi + 0xa, 0); // [WF] MAIN 0x1CAD6B / 0x1CAD73 (AX = 0)
  let e = run1CB280(m, ctx, ebx); // [WF] MAIN 0x1CAD72..0x1CAD77
  setEntryByte(m, e + 6, eb(m, ctx, e + 6, at) | 0x10, at); // [WF] MAIN 0x1CAD7C
  while (ew(m, ctx, e, at) !== 0) { // [WF] MAIN 0x1CAD83..0x1CADAC
    e = m.g.x233ee2 + 15 * ew(m, ctx, e, at); // [WF] MAIN 0x1CAD8D..0x1CADA2
    setEntryByte(m, e + 6, eb(m, ctx, e + 6, at) | 0x10, at); // [WF] MAIN 0x1CADA4
  }
  const a = m.g.x210388 + 2 * m.u8(esi + 7); // [WF] MAIN 0x1CADAE..0x1CADB3
  if (m.u8(a) !== 0) m.setU8(a + 1, 0); // [WF] MAIN 0x1CADB5..0x1CADC0
  return 1; // [WF] MAIN 0x1CADC6
}
// 0x1CB110(rec): entry kind 4 setup: rec[6] = the first of the eight objective records
// 0x233E6A (14 bytes: dword +0 done flag, word +4 kind, word +6 thing) still to act on. An
// open record (dword 0) stops the scan unless it is kind 5 ("get thing +6") and the agent
// already carries the thing (0x1CB230); a done record is skipped unless it is kind 5 and the
// agent no longer carries it. Then rec[5] = 0 and rec[0x10] = the record's thing for kinds
// 1, 2, 5, 14, 15 (else 0). Jump tables 0x1CB038 / 0x1CB07C / 0x1CB0C0; DD 0x1CC8F0 is the
// same code (tables 0x1CC818 / 0x1CC85C / 0x1CC8A0).
function run1CB110(m, ctx, rec) {
  const R = (i) => m.g.x233e6a + 14 * i; // [WF] MAIN 0x1CB11D..0x1CB12B (EAX = 14 * rec[6])
  m.setU8(rec + 6, 0); // [WF] MAIN 0x1CB119
  for (;;) {
    const r = R(m.u8(rec + 6));
    const open = u32(m, r) === 0; // [WF] MAIN 0x1CB12D..0x1CB134 ([ESP] = 1 / 0 at 0x1CB13F / 0x1CB173)
    const kind = m.u16(r + 4); // [WF] MAIN 0x1CB138 / 0x1CB176
    let next = !open; // [WF] MAIN 0x1CB1AB..0x1CB1AF: a JA / default target goes on only for a done record
    if (kind <= 0x10) { // [WF] MAIN 0x1CB142..0x1CB146 / 0x1CB176..0x1CB17E
      const t = jt(ctx, open ? 0x1cb038 : 0x1cb07c, kind); // [WF] MAIN 0x1CB14D / 0x1CB189
      if (t === 0x1cb155 || t === 0x1cb191) { // [WF] MAIN 0x1CB155..0x1CB16F / 0x1CB191..0x1CB1A9: kind 5
        const has = carries1CB230(m, rec, m.u16(r + 6)); // [WF] MAIN 0x1CB155..0x1CB163 / 0x1CB191..0x1CB19F
        next = has; // [WF] MAIN 0x1CB16B..0x1CB16F (open: carried -> next, else stop) / 0x1CB1A7..0x1CB1A9 (done: not carried -> stop, else next)
      } else if (t !== 0x1cb1ab) throw new Unported(t, open ? "0x1CB038 jump target" : "0x1CB07C jump target");
    }
    if (!next) break; // [WF] MAIN 0x1CB1AB..0x1CB1AF / 0x1CB1A9
    const ch = (m.u8(rec + 6) + 1) & 0xff; // [WF] MAIN 0x1CB1B1..0x1CB1B4
    m.setU8(rec + 6, ch); // [WF] MAIN 0x1CB1B6
    if (ch >= 8) break; // [WF] MAIN 0x1CB1B9..0x1CB1BC
  }
  const r = R(m.u8(rec + 6)); // [WF] MAIN 0x1CB1C2..0x1CB1D4
  m.setU8(rec + 5, 0); // [WF] MAIN 0x1CB1D0
  setU32(m, rec + 0x10, 0); // [WF] MAIN 0x1CB1D6
  const kind = m.u16(r + 4); // [WF] MAIN 0x1CB1DD
  if (kind > 0x10) return; // [WF] MAIN 0x1CB1E4..0x1CB1E8
  const t = jt(ctx, 0x1cb0c0, kind); // [WF] MAIN 0x1CB1EF
  if (t === 0x1cb1f7 || t === 0x1cb207) setU32(m, rec + 0x10, m.g.x22013e + m.u16(r + 6)); // [WF] MAIN 0x1CB1F7..0x1CB21A (0x1CB207: EAX is already 14 * rec[6])
  else if (t !== 0x1cb21d) throw new Unported(t, "0x1CB0C0 jump target");
}
// 0x1CB230(rec, link): 1 if the slot's ped carries the thing `link` (chain +0x3A, next +0x1C).
// The chain head is compared even when +0x3A is 0 (link 0 then matches). DD 0x1CCA10 same code.
function carries1CB230(m, rec, link) {
  let ax = m.u16(u32(m, rec + 0xc) + 0x3a); // [WF] MAIN 0x1CB235..0x1CB240
  for (;;) {
    const t = m.g.x22013e + ax; // [WF] MAIN 0x1CB251
    if (ax === (link & 0xffff)) return true; // [WF] MAIN 0x1CB256..0x1CB265
    ax = m.u16(t + 0x1c); // [WF] MAIN 0x1CB269
    if (ax === 0) return false; // [WF] MAIN 0x1CB26D..0x1CB272
  }
}
// 0x1CA960(rec, ord, p, w): attack the thing rec[0x10] once the agent can reach it (DD 0x1CC140,
// identical but for the order-slot offsets).
function run1CA960(m, ctx, rec, ord, p, w) {
  if (m.u8(rec + 5) === 0) { // [WF] MAIN 0x1CA96B..0x1CA96F
    orderAt(m, ord, 4, u32(m, rec + 0x10) - m.g.x22013e); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA971..0x1CA98C
    m.setU8(rec + 5, 1); // [WF] MAIN 0x1CA994
    return;
  }
  const ped = u32(m, rec + 0xc), t = u32(m, rec + 0x10);
  const r = los1E50F0(new PedMem(m.level), pedsCtx(m, ctx), ped, t, range(m, w)); // [WF] MAIN 0x1CA99C..0x1CA9D3 (range: 0x1CA9A7..0x1CA9C4)
  if (r === 0) { // [WF] MAIN 0x1CA9D6..0x1CA9D8
    if (m.u8(ped + 0x19) === 0) m.setU8(rec + 5, 0); // [WF] MAIN 0x1CAA61..0x1CAA6B
    return;
  }
  m.setU8(ord + m.build.order.code, 0x18); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA9EA..0x1CA9EE
  orderAt(m, ord, 7, m.u16(ped + 0x3a)); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CA9F3..0x1CAA05
  orderAt(m, ord, 0x14, 0x7f, 0x7f, 0xff); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CAA0A..0x1CAA23
  orderAt(m, ord, 8, m.u16(t + 4), m.u16(t + 6), m.u16(t + 8) + 0x80); order1D9A40(m, ctx, p); // [WF] MAIN 0x1CAA28..0x1CAA55
}

// 0x1CAE70(rec): pick the next objective entry (0x233EE2 + 15i, i >= 1) for the slot.
// Pass 1 prefers entries whose +4 is 0, pass 2 takes any; a pending per-player
// entry [0x210389 + 2p] (when [0x210388 + 2p] != 0) is resumed directly.
function run1CAE70(m, ctx, rec) {
  let l4 = 1, l0 = 1, found = 0; // [WF] MAIN 0x1CAE7A..0x1CAE80 / 0x1CAE96..0x1CAE9A
  const edi = m.g.x210388 + 2 * m.u8(rec + 7); // [WF] MAIN 0x1CAE83..0x1CAE8F
  let ebx = m.g.x233ee2 + 15; // [WF] MAIN 0x1CAE91
  const cl = m.u8(edi); // [WF] MAIN 0x1CAE98
  if (cl !== 0 && m.u8(edi + 1) !== 0) { // [WF] MAIN 0x1CAE9E..0x1CAEA7
    const ch = m.u8(edi + 1);
    ebx = m.g.x233ee2 + 15 * ch + 15; // [WF] MAIN 0x1CAEA9..0x1CAEC7
    found = 1; // [WF] MAIN 0x1CAEC1
    l0 = (ch + 1) & 0xff; // [WF] MAIN 0x1CAEBF..0x1CAECA
  }
  while (!found) { // [WF] MAIN 0x1CAECD..0x1CAED2
    const dh = m.u8(ebx + 6); // [WF] MAIN 0x1CAED8
    if (!(dh & 0x10) && !(dh & 0x40) && m.u16(ebx + 2) === 0 && test1CAFE0(m, rec, ebx)) { // [WF] MAIN 0x1CAEDB..0x1CAEF8
      if (l4 ? m.u8(ebx + 4) === 0 : true) found = 1; // [WF] MAIN 0x1CAEFA..0x1CAF0E
    }
    l0 = (l0 + 1) & 0xff; ebx += 15; // [WF] MAIN 0x1CAF13..0x1CAF1F
    if (found) break; // [WF] MAIN 0x1CAF22..0x1CAF24
    if (ebx !== m.g.x234662) continue; // [WF] MAIN 0x1CAF26..0x1CAF2C
    if (!l4) break; // [WF] MAIN 0x1CAF2E..0x1CAF33
    ebx = m.g.x233ee2 + 15; l0 = 1; l4 = 0; // [WF] MAIN 0x1CAF35..0x1CAF40 -> 0x1CAECA
  }
  if (!found) { // [WF] MAIN 0x1CAF42..0x1CAF48
    m.setU8(rec + 3, 1); setU32(m, rec + 0x10, 0); m.setU8(rec, 0); m.setU8(rec + 5, 0); // [WF] MAIN 0x1CAF4A..0x1CAF57
    if (any1CB5B0(m)) { m.setU8(rec + 6, 0xff); return; } // [WF] MAIN 0x1CAF5A..0x1CAF67
    m.setU8(m.g.x233ee8, 0); m.setU8(m.g.x233ee9, 1); m.setU8(m.g.x233eea, 3); // [WF] MAIN 0x1CAF69..0x1CAF7A (entry 0: +6 = AL = 0, +7 = 1, +8 = 3)
    m.setU16(m.g.x233eeb, 0); m.setU16(m.g.x233eef, 0); m.setU16(m.g.x233eed, 0); // [WF] MAIN 0x1CAF80..0x1CAF92
    return;
  }
  m.setU8(rec, (l0 - 1) & 0xff); // [WF] MAIN 0x1CAF9B..0x1CAFA0
  const e = ebx - 15; // [WF] MAIN 0x1CAFA5
  m.setU8(e + 4, (m.u8(e + 4) + 1) & 0xff); // [WF] MAIN 0x1CAFA2..0x1CAFAB
  m.setU8(rec + 3, 1); // [WF] MAIN 0x1CAFAF
  run1CB2D0(m, ctx, rec, e); // [WF] MAIN 0x1CAFB3
  if (m.u8(edi) !== 0 && m.u8(edi + 1) === 0) m.setU8(edi + 1, m.u8(rec)); // [WF] MAIN 0x1CAFB8..0x1CAFC9
}
// 0x1CAFE0(rec, e): may slot rec take entry e?
function test1CAFE0(m, rec, e) {
  if (m.u8(e + 5) !== 0xff && m.u8(rec + 7) !== m.u8(e + 5)) return 0; // [WF] MAIN 0x1CAFE9..0x1CAFF9 (entry owner)
  if (m.u8(e + 7) === 3 && m.u16(e + 9) === m.u8(rec + 7)) return 0; // [WF] MAIN 0x1CAFFB..0x1CB012
  if (m.u8(e + 6) & 8 && !carries1EE060(m, u32(m, rec + 0xc), 0xc)) return 0; // [WF] MAIN 0x1CB014..0x1CB02F
  return 1; // [WF] MAIN 0x1CB031
}
// 0x1EE060(ped, type): 1 if the ped carries a weapon of this type.
function carries1EE060(m, ped, type) {
  let ax = m.u16(ped + 0x3a); // [WF] MAIN 0x1EE069
  while (ax !== 0) { // [WF] MAIN 0x1EE072
    const w = m.g.x22013e + ax; // [WF] MAIN 0x1EE077..0x1EE07E
    if (m.u8(w + 0x19) === (type & 0xffff)) return 1; // [WF] MAIN 0x1EE085..0x1EE08F
    ax = m.u16(w + 0x1c); // [WF] MAIN 0x1EE096
  }
  return 0; // [WF] MAIN 0x1EE09C
}
// 0x1CB5B0(): 1 if any of peds 0..3 is alive (+0xB bit 0 clear).
function any1CB5B0(m) {
  for (let i = 0; i < 4; i++) if (!(m.u8(m.g.x220140 + 0x5c * i + 0xb) & 1)) return 1; // [WF] MAIN 0x1CB5B0..0x1CB5D5
  return 0; // [WF] MAIN 0x1CB5D7
}
// 0x1CB2D0(rec, e): slot setup for the entry kind e[7] (table 0x1CB2A8).
function run1CB2D0(m, ctx, rec, e) {
  const bl = (m.u8(e + 7) - 1) & 0xff; // [WF] MAIN 0x1CB2D9..0x1CB2DC
  if (bl > 9) return; // [WF] MAIN 0x1CB2DE..0x1CB2E1
  const t = jt(ctx, 0x1cb2a8, bl); // [WF] MAIN 0x1CB2E9
  switch (t) {
    case 0x1cb329: return;
    case 0x1cb2f1: setU32(m, rec + 0x10, 0); m.setU8(rec + 6, 0xff); m.setU8(rec + 5, 0); return; // [WF] MAIN 0x1CB2F1..0x1CB2FC
    case 0x1cb30a: return run1CB110(m, ctx, rec); // [WF] MAIN 0x1CB30A..0x1CB30B
    case 0x1cb302: m.setU8(rec + 6, m.u8(e + 9)); return; // [WF] MAIN 0x1CB302..0x1CB305
    case 0x1cb315: setU32(m, rec + 0x10, m.g.x22013e + m.u16(e + 9)); return; // [WF] MAIN 0x1CB315..0x1CB326
    default: throw new Unported(t, "0x1CB2A8 jump target");
  }
}
