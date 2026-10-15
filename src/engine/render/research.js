// [WF] DRAFT (subagent, drafts/team2 research fork): renderer of the research
// screen 0x1E8B00 (one iteration's drawing 0x1E9D77..0x1E987A + cursor), on
// the src/engine/render/menu.js primitives. Static transcription, no pixel
// check yet. DOM-free, integer-only. `m` is read only (the data effects of
// the drawing calls are in research.js drawEffects).
// Also exports the shared list/detail helpers 0x1D6A40 / 0x1D6EE0 / 0x1D7010
// (also called by the team screen 0x1D3BF0).
import {
  screen, cstring, blit, clipOf, line, textWidth, text, label, sprintf, restore, menuButton, clock, cursor, logo, wrapText,
} from "./menu.js";
import { name1EA380, pick1D6900, udec203D88, MODS_SIZE, EQUIP_SIZE } from "../frontend/research.js";

const s8 = (v) => (v << 24) >> 24;
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const i32 = (m, a) => m.view.getInt32(m.offset(a, 4), true);
const REC_SIZE = 0x417; // REC = g.x2124cc
const str = (m, table) => cstring(m, u32(m, table + 4 * m.u8(m.g.x20e53d)));
const btn = (m, i) => { const r = m.g.x20f6d0 + 10 * i; return [m.u16(r), m.u16(r + 2), m.u16(r + 4), m.u16(r + 6)]; };
const mouseIn = (m, x0, y0, x1, y1) => { const x = m.u16(m.g.x2093c0), y = m.u16(m.g.x2093c2); return y0 < y && y < y1 && x0 < x && x < x1; };
const hover = (m, x0, y0, x1, y1) => (mouseIn(m, x0, y0, x1, y1) ? 0x166 : 0x1ef);
const modName = (m, idx) => cstring(m, u32(m, m.g.x208a68 + 4 * (idx * 3 + m.u8(m.g.x20e53d))));
const itemName = (m, id) => cstring(m, u32(m, m.g.x208b40 + 4 * (id * 3 + m.u8(m.g.x20e53d))));
// [WF] MAIN 0x1ECED0: width up to ' ', LF, '\', '|' (the strings here have none)
function wordWidth(A, s, base, spacing) {
  let w = 0;
  for (const ch of s) { const c = ch.charCodeAt(0); if (c === 0x20 || c === 10 || c === 0x5c || c === 0x7c) break; w = (w + s8(spacing) + A.spr[(c + base - 0x20) & 0xffff].w2) & 0xffff; }
  return w;
}
const centred = (S, A, m, s, w, x, y) => // SAR with sign fix-up = truncation
  text(S, A, clipOf(m), s, (Math.trunc((w - wordWidth(A, s, 0x166, -2)) / 2) + x) & 0xffff, y, 0x10, 0x166, -2, 0xe);

// Background: FLIC mresrch.dat final frame + title 0x1ECA90 "RESEARCH" (0x1E8B4E).
export function researchBackground(flicFrame, A, m, addr) {
  const bg = screen(addr);
  bg.px.set(flicFrame);
  const t = str(m, m.g.x2085b8);
  const w = textWidth(A, t, 0x413, -2);
  text(bg, A, clipOf(m), t, Math.trunc((0x280 - w) / 2) & 0xffff, 0x30, 0x10, 0x413, -2, 0xc, 0, null); // [WF] MAIN 0x1ECA90
  return bg;
}

// [WF] MAIN 0x1D6A40(kind, k): detail panel of item k (1-based). kind 2 = equip table.
export function detail1D6A40(S, A, m, kind, k) {
  const clip = clipOf(m);
  const T = (s, x, y, lh, extra) => text(S, A, clip, s, x, y, lh, 0x54, -2, extra);
  if (kind === 2) {
    blit(S, A, 0x1f6, 0x6a, k === 0x11 ? 0x1d4 / 6 : k + 0x3f); // [WF] MAIN 0x1D6A52..0x1D6A89
    const r = m.g.x20bc24 + Math.imul(k - 1, EQUIP_SIZE);
    T(itemName(m, m.u8(r)), 0x1f8, 0xc4, 0xe, 6); // [WF] MAIN 0x1D6AF8 "%s"
    T(str(m, m.g.x2087d4), 0x1f8, 0xd0, 0xf, 8); // COST
    T(sprintf(":%d", i32(m, r + 1)), 0x22c, 0xd0, 0xe, 6); // [WF] MAIN 0x1D6B74
    let y = 0xdc;
    if (m.u8(m.g.x20e6ca + k) !== 0) { // [WF] MAIN 0x1D6B79
      T(str(m, m.g.x2087e0), 0x1f8, 0xdc, 0xf, 8); // AMMO
      T(sprintf(":%d", m.i16(r + 5) + 1), 0x22c, 0xdc, 0xe, 6); // [WF] MAIN 0x1D6BBB..0x1D6C00
      y = 0xe8;
    }
    T(str(m, m.g.x2087ec), 0x1f8, y, 0xf, 8); // RANGE
    T(sprintf(":%d", m.i16(r + 0xb)), 0x22c, y, 0xe, 6); // [WF] MAIN 0x1D6C4C..0x1D6C86
    y += 0xc;
    if (m.u8(m.g.x20e6ca + k) !== 0) {
      T(str(m, m.g.x2087f8), 0x1f8, y, 0xf, 8); // SHOT
      T(sprintf(":%d", i32(m, r + 7)), 0x22c, y, 0xe, 6); // [WF] MAIN 0x1D6CD1..0x1D6D08
    }
    return;
  }
  const r = m.g.x2097b0 + Math.imul(k - 1, MODS_SIZE);
  T(modName(m, m.u8(r)), 0x1f8, 0x6e, 0xe, 6); // [WF] MAIN 0x1D6D65
  T(str(m, m.g.x2087d4), 0x1f8, 0x7e, 0xf, 8); // [WF] MAIN 0x1D6D96
  T(sprintf(":%d", i32(m, r + 1)), 0x22c, 0x7e, 0xe, 6); // [WF] MAIN 0x1D6DD5
  const p = u32(m, m.g.x208990 + 12 * m.u8(r + 5) + 4 * m.u8(m.g.x20e53d)); // [WF] MAIN 0x1D6DDA..0x1D6E2C
  wrapText(S, A, m, p, 0x1f8, 0x8e, 0x78, 0xea, 0x54, 0xc, -2); // [WF] MAIN 0x1D6E34 0x1ECCC0
}
// [WF] MAIN 0x1D6EE0: completed mods list (state 0x960) + hover highlight.
export function list1D6EE0(S, A, m) {
  const clip = clipOf(m);
  let y = 0x70;
  for (let i = 0; m.u8(m.g.x2097b0 + i * MODS_SIZE) !== 0xff; i++) {
    if (m.i16(m.g.x2097b0 + i * MODS_SIZE + 8) !== 0x960) continue;
    text(S, A, clip, modName(m, m.u8(m.g.x2097b0 + i * MODS_SIZE)), 0x1f8, y, 0xe, 0xdd, -2, 6);
    y += 0xc;
  }
  const { k, row } = pick1D6900(m, 0x12, m.u16(m.g.x2093c0), m.u16(m.g.x2093c2), 0, 0xfa, 0x35, 0x139, 0xab, 0x38); // [WF] MAIN 0x1D6F91
  if (k !== 0) text(S, A, clip, modName(m, m.u8(m.g.x2097b0 + (k - 1) * MODS_SIZE)), 0x1f8, (row * 0xc + 0x70) & 0xffff, 0xe, 0x54, -2, 6);
}
// [WF] MAIN 0x1D7010: completed equip list (state 0x960); names via the MODS
// record's byte at the same index (the original indexes 0x2097B0 with 0x1EB).
export function list1D7010(S, A, m) {
  const clip = clipOf(m);
  let y = 0x70;
  for (let i = 0; m.u8(m.g.x20bc24 + i * EQUIP_SIZE) !== 0xff; i++) {
    if (m.i16(m.g.x20bc24 + i * EQUIP_SIZE + 0x11) !== 0x960) continue;
    text(S, A, clip, itemName(m, m.u8(m.g.x2097b0 + i * MODS_SIZE)), 0x1f8, y, 0xe, 0xdd, -2, 6); // [WF] MAIN 0x1D703D..0x1D7087
    y += 0xc;
  }
  const { k, row } = pick1D6900(m, 0x14, m.u16(m.g.x2093c0), m.u16(m.g.x2093c2), 0, 0xfa, 0x35, 0x139, 0xab, 0x38); // [WF] MAIN 0x1D70CB
  if (k !== 0) text(S, A, clip, itemName(m, m.u8(m.g.x2097b0 + (k - 1) * MODS_SIZE)), 0x1f8, (row * 0xc + 0x70) & 0xffff, 0xe, 0x54, -2, 6);
}

// One research iteration's drawing. `m`: state after the frame's data
// effects; L: researchLocals (frame = the counter after this frame's pacer call).
export function drawResearch(S, bg, A, m, L) {
  const clip = clipOf(m), p = Math.imul(m.i16(m.g.x214b46), REC_SIZE);
  restore(S, bg); // [WF] MAIN 0x1E9D77
  { // [WF] MAIN 0x1E9D7C 0x1ECB80 ACCEPT
    const x0 = m.u16(m.g.x20f6f8), y0 = m.u16(m.g.x20f6fa), x1 = m.u16(m.g.x20f6fc), y1 = m.u16(m.g.x20f6fe);
    label(S, A, clip, str(m, m.g.x2085d0), x0, y0, x1 - x0, hover(m, x0, y0, x1, y1), -2, 0xc);
  }
  menuButton(S, A, m); // [WF] MAIN 0x1E9D81
  const kind = m.u8(m.g.x2095c5);
  if (kind !== 0 && L.selected === 0) { // [WF] MAIN 0x1E9D86..0x1E9D97
    for (const [i, s] of [[0, m.g.x208660], [1, m.g.x20866c]]) { // FUNDING+ 0x1E8B9A, FUNDING- 0x1E8C2B
      const [x0, y0, x1, y1] = btn(m, i);
      label(S, A, clip, str(m, s), x0, y0, x1 - x0, hover(m, x0, y0, x1, y1), -2, 0xc);
    }
  }
  const [mx0, my0, mx1, my1] = btn(m, 2), [ex0, ey0, ex1, ey1] = btn(m, 3);
  label(S, A, clip, str(m, m.g.x208630), ex0, ey0, ex1 - ex0, L.mode === 1 ? 0x166 : 0x1ef, -2, 0xc); // [WF] MAIN 0x1E8C90 EQUIP
  label(S, A, clip, str(m, m.g.x208624), mx0, my0, mx1 - mx0, L.mode === 0 ? 0x166 : 0x1ef, -2, 0xc); // [WF] MAIN 0x1E8CD6 MODS
  if (mouseIn(m, mx0, my0, mx1, my1) && L.mode !== 0 && (L.frame & 1)) label(S, A, clip, str(m, m.g.x208624), mx0, my0, mx1 - mx0, 0x166, -2, 0xc); // [WF] MAIN 0x1E8D63
  if (mouseIn(m, ex0, ey0, ex1, ey1) && L.mode !== 1 && (L.frame & 1)) label(S, A, clip, str(m, m.g.x208630), ex0, ey0, ex1 - ex0, 0x166, -2, 0xc); // [WF] MAIN 0x1E8DF0
  clock(S, A, m); // [WF] MAIN 0x1E8DF8
  // BUILD: stride
  logo(S, A.logos, m.u8((m.g.x2124cc + 0x10) + p), m.u8((m.g.x2124cc + 0xf) + p), 9, 7, m, 0x20, 0x20); // [WF] MAIN 0x1E8E41
  // BUILD: stride
  centred(S, A, m, sprintf("%d", u32(m, m.g.x2124cc + p) | 0), 0x7c, 0x1f4, 0x58); // [WF] MAIN 0x1E8E79..0x1E8ED8
  if (kind !== 0) { // [WF] MAIN 0x1E8EE6
    const step = u32(m, m.g.x2095c7);
    const unit = m.u16((m.g.x20f98c + ((step * 2) >>> 0)) >>> 0); // [WF] MAIN 0x1E8EEE..0x1E8EF7 (step -1 reads 0x20F98A)
    centred(S, A, m, sprintf("%d", Math.imul(Math.imul(m.u16(m.g.x2095cb), unit), 24)), 0x82, 0x10, 0xf4); // [WF] MAIN 0x1E8F0A..0x1E8F88
    const name = kind === 1 ? modName(m, m.u8(m.g.x2097b0 + Math.imul(m.u8(m.g.x2095c6), MODS_SIZE))) : name1EA380(m, m.u8(m.g.x2095c6), false) ?? "";
    text(S, A, clip, sprintf("%s : %s", str(m, m.g.x208858), name), 0x9e, 0x58, 0x10, 0x166, -2, 0xe); // [WF] MAIN 0x1E9009..0x1E903A
    // [WF] MAIN 0x1E903F..0x1E9117 progress graph (until the first zero entry)
    let px = 0xcc, py = 0x15e, last = 0;
    outer: for (let i = 0; i < 10; i++) {
      let x = 0xcc + 24 * i;
      for (let j = 0; j < 24; j++, x++) {
        const v = m.u16(m.g.x2095cd + i * 48 + j * 2);
        if (v === 0) break outer; // [WF] MAIN 0x1E9087
        last = v;
        const y = 0x15e - Math.trunc(((v << 16) >> 16) / 10); // [WF] MAIN 0x1E908D..0x1E90A7
        line(S, clip, i + j === 0 ? px : px + 1, py, x, y, 0xfc); // [WF] MAIN 0x1E90AF..0x1E90E3
        px = x; py = y;
      }
    }
    const f = i32(m, m.g.x2095c7);
    if (f !== -1) { // [WF] MAIN 0x1E911D..0x1E9162 projection to 0x960 at this funding
      const dx = Math.trunc((0x960 - last) / ((f + 1) * 10));
      line(S, clip, px + 1, py, (dx + px) & 0xffff, 0x6e, 0x58);
    }
  }
  // [WF] MAIN 0x1E916A..0x1E92C5 right panel
  if (L.detail !== 0) {
    detail1D6A40(S, A, m, L.mode === 1 ? 2 : 1, L.detailItem);
    line(S, clip, 0x1f4, 0x13e, 0x272, 0x13e, 0x58);
    label(S, A, clip, str(m, m.g.x2085f4), 0x1f4, 0x13e, 0x7e, hover(m, 0x1f4, 0x13e, 0x272, 0x156), -2, 0xc); // CANCEL
  } else if (L.mode === 1) list1D7010(S, A, m);
  else list1D6EE0(S, A, m);
  if (L.selected !== 0) { // [WF] MAIN 0x1E92D4..0x1E965D
    text(S, A, clip, str(m, m.g.x208840), 0x14, 0x6a, 0x10, 0xdd, -2, 0xe); // MIN FUNDING
    text(S, A, clip, str(m, m.g.x20884c), 0x14, 0x82, 0x10, 0xdd, -2, 0xe); // MAX FUNDING
    let name, unit;
    if (L.mode === 1) { name = name1EA380(m, L.item, false) ?? ""; unit = i32(m, m.g.x20bc31 + Math.imul(L.item, EQUIP_SIZE)); } // [WF] MAIN 0x1E937D dword
    else { const r = m.g.x2097b0 + Math.imul(L.item, MODS_SIZE); name = modName(m, m.u8(r)); unit = m.u16(r + 6); } // [WF] MAIN 0x1E9459 word
    text(S, A, clip, name, 0x14, 0x56, 0x10, 0x54, -2, 0xe);
    text(S, A, clip, udec203D88(Math.imul(unit, 24)), 0x14, 0x76, 0x10, 0x54, -2, 0xe); // [WF] MAIN 0x1E939B / 0x1E9478
    text(S, A, clip, udec203D88(Math.imul(Math.imul(unit, 24), m.u16(m.g.x20f99e))), 0x14, 0x8e, 0x10, 0x54, -2, 0xe); // [WF] MAIN 0x1E93ED / 0x1E94CB
    for (let k = 0; k < 2; k++) for (const y of [0x64, 0x9e, 0xb6]) line(S, clip, 0x12, y, 0x8e, y, 0x58); // [WF] MAIN 0x1E9506..0x1E9587
    label(S, A, clip, str(m, m.g.x20860c), 0x10, 0x9e, 0x80, hover(m, 0x10, 0x9e, 0x92, 0xb8), -2, 0xc); // RESEARCH
    label(S, A, clip, str(m, m.g.x2085f4), 0x10, 0xb6, 0x80, hover(m, 0x10, 0xb6, 0x92, 0xd0), -2, 0xc); // CANCEL
  } else { // [WF] MAIN 0x1E9662..0x1E9877 researchable list + hover
    const eq = L.mode === 1;
    const base = eq ? m.g.x20bc24 : m.g.x2097b0, size = eq ? EQUIP_SIZE : MODS_SIZE, off = eq ? 0x11 : 8;
    const nm = (i) => (eq ? name1EA380(m, i, false) ?? "" : modName(m, m.u8(m.g.x2097b0 + i * MODS_SIZE)));
    let y = 0x56;
    for (let i = 0; m.u8(base + i * size) !== 0xff; i++) {
      const st = m.i16(base + i * size + off);
      if (st < 0 || st >= 0x64) continue;
      text(S, A, clip, nm(i), 0x14, y, 0xe, 0xdd, -2, 0xe);
      y += 0xc;
    }
    const { k, row } = pick1D6900(m, eq ? 0x14 : 0x12, m.u16(m.g.x2093c0), m.u16(m.g.x2093c2), 1, 8, 0x28, 0x48, 0x67, 0x2b);
    if (k !== 0 && k !== L.item + 1) text(S, A, clip, nm(k - 1), 0x14, (row * 0xc + 0x56) & 0xffff, 0xe, 0x54, -2, 0xe);
  }
  cursor(S, A, m); // [WF] MAIN 0x1E9D39
  return S;
}
