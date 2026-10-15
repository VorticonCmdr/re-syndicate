// [WF] DRAFT (drafts/missions): MAIN 0x1C68B0 area hit, 0x1DF5F0 (four area
// hits around a moving object) and 0x1DF7B0 (object drift on tile 0x76).
// Used by static-object states 5..8 (0x1DFA77..0x1DFB5D).
import { Unported, s16 } from "./mem.js";
import { removeRecord } from "./anim.js";
import { atan203B09 } from "../peds.js";

const tdiv2 = (v, n) => Math.trunc((v | 0) / 2 ** n); // SAR/SHL/SBB/SAR idiom
const irem = (a, b) => (a | 0) % (b | 0) | 0; // IDIV remainder
const half = (v) => Math.trunc(s16(v) / 2); // MOVSX; SAR 31; SUB; SAR 1

// 0x1C67D0(src, t): t.+0x16 = src.+0x1C when non-zero.
function blame1C67D0(m, src, t) {
  const dx = m.u16(src + 0x1c); // [WF] MAIN 0x1C67D4
  if (dx !== 0) m.w16(t + 0x16, dx); // [WF] MAIN 0x1C67D8..0x1C67E3
}

// 0x1C68B0(src, x, y, z, w, h, d, bits): marks every thing in the 3x3 cells
// from (x - w/2 - 0x100, y - h/2 - 0x100) whose box overlaps; returns 1 if any.
export function area1C68B0(m, ctx, src, x, y, z, w, h, d, bits) {
  x = s16(x); y = s16(y); z = s16(z); d = s16(d);
  const hw = half(w), hh = half(h); // [WF] MAIN 0x1C68C5..0x1C68CF / 0x1C68EB..0x1C68FC
  let ecx = 0; // [WF] MAIN 0x1C68E1
  const yb = (y - hh - 0x100) | 0; // [WF] MAIN 0x1C68D1..0x1C68DB
  if (yb <= 0) return 0; // [WF] MAIN 0x1C68E3..0x1C68E5 (JLE -> return ECX = 0)
  const xb = (x - hw - 0x100) | 0; // [WF] MAIN 0x1C68FE..0x1C6908
  const start = m.g.x21813e + 2 * (((xb >> 8) & 0x7f) | ((yb & 0x7f00) >> 1)); // [WF] MAIN 0x1C690E..0x1C6925
  const box = (t, r, hz) => { // [WF] e.g. MAIN 0x1C6AC7..0x1C6B74
    const tx = m.i16(t + 4), ty = m.i16(t + 6), tz = m.i16(t + 8);
    return tx + r >= x - hw && tx - r <= x + hw && ty + r >= y - hh && ty - r <= y + hh && tz + hz >= z && tz <= z + d;
  };
  const or = (t) => m.w16(t + 0xc, m.u16(t + 0xc) | bits); // [WF] e.g. MAIN 0x1C6BA8..0x1C6BAF (OR word)
  const srcType = () => m.u8(src + 0x18);
  for (let r = 0; r < 3; r++) { // [WF] MAIN 0x1C77A7..0x1C77B4
    for (let c = 0; c < 3; c++) { // [WF] MAIN 0x1C777F..0x1C7797
      let link = m.u16(start + 0x100 * r + 2 * c); // [WF] MAIN 0x1C6935..0x1C693B (cell pointer +2, then +0xFA per row)
      let n = 0; // [WF] MAIN 0x1C693E
      while (link !== 0) { // [WF] MAIN 0x1C6942 / 0x1C7776
        const t = m.g.x22013e + link; // [WF] MAIN 0x1C694B..0x1C6951
        visit(t);
        n = (n + 1) & 0xffff; // [WF] MAIN 0x1C7764..0x1C7768
        link = m.u16(t); // [WF] MAIN 0x1C7769
        if (n >= 0x400) break; // [WF] MAIN 0x1C7770..0x1C7774
      }
    }
  }
  return ecx; // [WF] MAIN 0x1C77BA

  function hit(t, r, hz, mark, blame) {
    if (!box(t, r, hz)) return;
    if (mark) or(t);
    if (blame && srcType() === 3) blame1C67D0(m, src, t);
    ecx = 1;
  }
  function visit(t) {
    if (t === src) return; // [WF] MAIN 0x1C6957
    const type = m.u8(t + 0x18);
    if (type > 5) return; // [WF] MAIN 0x1C695F..0x1C6963
    switch (type) { // [WF] MAIN 0x1C696E table 0x1C67E8: 0, 3 -> next
      case 1: return ped(t); // 0x1C6976
      case 2: return hit(t, 0x80, 0x100, true, true); // [WF] MAIN 0x1C6CDE..0x1C6DDC
      case 4: // [WF] MAIN 0x1C6BE4..0x1C6CD9
        if (m.u8(t + 0x19) !== 0xc) return;
        return hit(t, 0x40, 0x100, true, false);
      case 5: return object(t); // 0x1C6DE1
      default: return;
    }
  }
  function ped(t) {
    if (m.u8(t + 0xb) & 1) return; // [WF] MAIN 0x1C6976
    if (m.u8(t + 0xa) & 1) return; // [WF] MAIN 0x1C6980
    if (srcType() === 3 && !(bits & 0x80)) { // [WF] MAIN 0x1C698A..0x1C699C
      const o = m.g.x22013e + m.u16(src + 0x1c); // [WF] MAIN 0x1C69A2..0x1C69B4
      if (m.u8(t + 0x1c) & 2) { // [WF] MAIN 0x1C69B8..0x1C69C0
        const grp = (a) => tdiv2(Math.trunc(((a - m.g.x220140) | 0) / 0x5c), 3); // [WF] MAIN 0x1C69C2..0x1C6A13
        if (grp(o) === grp(t)) return; // [WF] MAIN 0x1C6A16..0x1C6A1A
      }
      if (m.u16(t + 0x20) !== 0 || m.u16(o + 0x20) !== 0) { // [WF] MAIN 0x1C6A20..0x1C6A30
        const v = (link) => Math.trunc(((((link & 0xffff) - 2) | 0) >>> 0) / 0x2e0); // SUB 2; DIV (unsigned)
        const a = v(o - m.g.x22013e); // [WF] MAIN 0x1C6A36..0x1C6A55
        const b = v(m.u16(t + 0x20)); // [WF] MAIN 0x1C6A59..0x1C6A74
        if (b === a) return; // [WF] MAIN 0x1C6A78..0x1C6A7A
        const cc = v(t - m.g.x22013e); // [WF] MAIN 0x1C6A80..0x1C6A9C
        const dd = v(m.u16(o + 0x20)); // [WF] MAIN 0x1C6A9E..0x1C6AB1
        if (dd === cc) return; // [WF] MAIN 0x1C6AB5..0x1C6AB7
        if (dd === b) return; // [WF] MAIN 0x1C6ABD..0x1C6AC1
      }
    }
    if (!box(t, 0x20, 0x100)) return; // [WF] MAIN 0x1C6AC7..0x1C6B74
    if (srcType() === 3) { // [WF] MAIN 0x1C6B7A..0x1C6B7E
      if (((t - m.g.x22013e) & 0xffff) === m.u16(src + 0x1c) && !(bits & 0x80)) return; // [WF] MAIN 0x1C6B80..0x1C6B98
      blame1C67D0(m, src, t); // [WF] MAIN 0x1C6B9E..0x1C6BA0
    }
    or(t); // [WF] MAIN 0x1C6BA8..0x1C6BAF
    let al;
    if (srcType() === 2) al = m.u8(src + 0x1a); // [WF] MAIN 0x1C6BB3..0x1C6BB9
    else al = atan203B09(ctx.exe, s16(m.u16(t + 4) - m.u16(src + 4)), s16(m.u16(t + 6) - m.u16(src + 6))); // [WF] MAIN 0x1C6BBE..0x1C6BD4 (0x1DD490(dx, dy))
    m.w8(t + 0x5b, al); // [WF] MAIN 0x1C6BDC
    ecx = 1; // [WF] MAIN 0x1C775F
  }
  function object(t) {
    const s = m.u8(t + 0x19); // [WF] MAIN 0x1C6DE1
    if (s > 0x2a) return; // [WF] MAIN 0x1C6DE4..0x1C6DE7
    const target = ctx.exe.u16(0x1c6800 + 4 * s) + ctx.exe.u16(0x1c6800 + 4 * s + 2) * 0x10000; // [WF] MAIN 0x1C6DF1 table 0x1C6800
    switch (target) {
      case 0x1c7764: return;
      case 0x1c6df9: return hit(t, 0x40, 0x100, true, true); // [WF] MAIN 0x1C6DF9..0x1C6EF0
      case 0x1c6ef5: return hit(t, 0x40, 0x80, true, true); // [WF] MAIN 0x1C6EF5..0x1C6FCA
      case 0x1c6fcf: return hit(t, 0x20, 0x190, true, false); // [WF] MAIN 0x1C6FCF..0x1C70AF
      case 0x1c70b4: return hit(t, 0x80, 0x180, true, true); // [WF] MAIN 0x1C70B4..0x1C7193
      case 0x1c7198: return hit(t, 0x80, 0x180, true, true); // [WF] MAIN 0x1C7198..0x1C7274
      case 0x1c7279: return hit(t, 0x40, 0x80, true, true); // [WF] MAIN 0x1C7279..0x1C734A
      case 0x1c734f: return hit(t, 0x40, 0x170, true, true); // [WF] MAIN 0x1C734F..0x1C7420
      case 0x1c7425: return hit(t, 0x40, 0x100, false, false); // [WF] MAIN 0x1C7425..0x1C74D6 (no OR)
      case 0x1c74db: return hit(t, 0x40, 0x100, true, true); // [WF] MAIN 0x1C74DB..0x1C75AF
      case 0x1c75b4: return hit(t, 0x80, 0x100, true, true); // [WF] MAIN 0x1C75B4..0x1C7692
      case 0x1c7697: return hit(t, 0x80, 0x100, true, true); // [WF] MAIN 0x1C7697..0x1C775C
      default: throw new Unported(`0x${target.toString(16).toUpperCase()}`, `0x1C68B0 object state ${s}`);
    }
  }
}

// 0x1DF5F0(o, a, b, c, d): area hits on the four sides of o (flags 0x200).
export function sides1DF5F0(m, ctx, o, a, b, c, d) {
  const X = m.u16(o + 4), Y = m.u16(o + 6), Z = s16(m.u16(o + 8) - 0x100); // word arithmetic + CWDE
  if (a) area1C68B0(m, ctx, o, s16(X + 0x100), s16(Y + 0x240), Z, 0x80, 0x100, 0x100, 0x200); // [WF] MAIN 0x1DF5F5..0x1DF631
  if (b) area1C68B0(m, ctx, o, s16(X + 0x240), s16(Y - 0x100), Z, 0x100, 0x80, 0x100, 0x200); // [WF] MAIN 0x1DF639..0x1DF679
  if (c) area1C68B0(m, ctx, o, s16(X - 0x100), s16(Y - 0x240), Z, 0x80, 0x100, 0x100, 0x200); // [WF] MAIN 0x1DF681..0x1DF6C2
  if (d) area1C68B0(m, ctx, o, s16(X - 0x240), s16(Y + 0x100), Z, 0x100, 0x80, 0x100, 0x200); // [WF] MAIN 0x1DF6CA..0x1DF707
}

// 0x1EA930(a, b): move the low byte of a towards b by at most 0x20.
function snap1EA930(a, b) {
  const eax = a | 0;
  const edx = ((eax & ~0xff00) - (b | 0)) | 0; // [WF] MAIN 0x1EA935..0x1EA93D
  const ebx = (eax - edx) | 0; // [WF] MAIN 0x1EA93F..0x1EA941
  const dx = s16(edx);
  if (dx < 0) return dx < -0x20 ? (eax + 0x20) | 0 : ebx; // [WF] MAIN 0x1EA943..0x1EA956
  if (dx > 0) return dx > 0x20 ? (eax - 0x20) | 0 : ebx; // [WF] MAIN 0x1EA957..0x1EA964
  return eax; // [WF] MAIN 0x1EA966
}

// 0x1DF7B0(o): rise 0x10 while tile 0x76 is at z-0x80 or z-0x100, else sink 8;
// centre x/y in the cell; free the object below z = 0.
export function drift1DF7B0(m, ctx, o) {
  const yt = tdiv2(irem(m.i16(o + 6), 0x6000), 8); // [WF] MAIN 0x1DF7B7..0x1DF7D1
  const xt = tdiv2(m.i16(o + 4) & 0xff00, 8); // [WF] MAIN 0x1DF7D4..0x1DF7EA
  const col = ctx.map.columnPointer((yt << 7) + xt, 0x1df814); // [WF] MAIN 0x1DF7ED..0x1DF805
  const esi = m.i16(o + 8); // [WF] MAIN 0x1DF7F0
  if (ctx.map.byte(col + tdiv2(esi - 0x80, 7), 0x1df816) === 0x76) m.w16(o + 8, m.u16(o + 8) + 0x10); // [WF] MAIN 0x1DF802..0x1DF820
  else if (ctx.map.byte(col + tdiv2(esi - 0x100, 7), 0x1df837) === 0x76) m.w16(o + 8, m.u16(o + 8) + 0x10); // [WF] MAIN 0x1DF822..0x1DF841
  else m.w16(o + 8, m.u16(o + 8) - 8); // [WF] MAIN 0x1DF843
  m.w16(o + 4, snap1EA930(m.i16(o + 4), 0x80)); // [WF] MAIN 0x1DF848..0x1DF85A
  m.w16(o + 6, snap1EA930(m.i16(o + 6), 0x80)); // [WF] MAIN 0x1DF85E..0x1DF874
  if (m.i16(o + 8) < 0) removeRecord(m, o); // [WF] MAIN 0x1DF870..0x1DF87E
}
