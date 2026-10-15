// [WF] DRAFT (subagent, drafts/team2; integrated in drafts/integrate2): team screen 0x1D3BF0 renderer for
// every mode (TEAM/cryo, MODS, EQUIP; list, item detail 0x1D6A40, BUY /
// SELL / RELOAD / INFO labels, dragged weapon), built on
// src/engine/render/menu.js primitives. The common part (buttons, agent
// boxes, selected agent, weapon slots) is a copy of menu.js teamFrame
// (pixel-exact on menu3 for the default EQUIP view); the mode branches
// 0x1D4EE0..0x1D5877 are new and unchecked. DOM-free, integer-only.
// Also re-exports the research renderer (render-research.js) and notes the
// world-map pieces (menu.js mapFrame already draws the tax arrows and takes
// opts.dayFills; map.js mapFrame returns that list via opts.out).
import {
  blit, text, label, line, fillRect, logo, clock, menuButton, cursor, restore, sprintf, cstring, clipOf,
  textWidth, wrapText, teamBackground,
} from "./menu.js";
import { run1D6900 } from "../frontend/team.js";
export * from "./research.js";
export { teamBackground };

const s8 = (v) => (v << 24) >> 24;
const s16 = (v) => (v << 16) >> 16;
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const REC_SIZE = 0x417; // REC = g.x2124cc
// AGENT = g.x2125e9
const str = (m, table) => cstring(m, u32(m, table + 4 * m.u8(m.g.x20e53d)));
const btn = (m, i) => { const r = m.g.x20f5e0 + 10 * i; return [m.u16(r), m.u16(r + 2), m.u16(r + 4), m.u16(r + 6)]; };
const mouseIn = (m, x0, y0, x1, y1) => { const x = m.u16(m.g.x2093c0), y = m.u16(m.g.x2093c2); return y0 < y && y < y1 && x0 < x && x < x1; };
const hov = (m, x0, x1, y0, y1) => (mouseIn(m, x0, y0, x1, y1) ? 0x166 : 0x1ef);
// duplicate of menu.js wordWidth (0x1ECED0) over a JS string
function wordWidthStr(A, s, base, spacing) {
  let w = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 0x20 || c === 10 || c === 0x5c || c === 0x7c) break;
    w = (w + s8(spacing) + A.spr[(c + base - 0x20) & 0xffff].w2) & 0xffff;
  }
  return w;
}
// duplicate of menu.js dashLine (0x1DD060)
function dashLine(S, clip, x0, y0, x1, y1, a, b, phase) {
  x0 &= 0xffff; y0 &= 0xffff; x1 &= 0xffff; y1 &= 0xffff;
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const col = () => ((phase & 4) ? b : a);
  const plot = (x, y, c) => { if (x < 0 || y < 0 || x >= clip.w || y >= clip.h) return; const p = (x >> 1) + (y >> 1) * 320; if (p >= 0 && p < 64000) S.px[p] = c & 0xff; };
  if (dx < dy) {
    let e = dx * 2 - dy, sx, x, y, yEnd;
    if (y1 < y0) { yEnd = y0; x = x1; y = y1; sx = x0 < x1 ? -2 : 2; } else { x = x0; yEnd = y1; y = y0; sx = x1 < x0 ? -2 : 2; }
    plot(x, y, col());
    if (yEnd <= y) return;
    do { y += 2; let d = dx * 2; if (e >= 0) { x += sx; d = (dx - dy) * 2; } e += d; plot(x, y, col()); phase = (phase + 1) & 0xffff; } while (y < yEnd);
    return;
  }
  let e = dy * 2 - dx, sy, x, y, xEnd;
  if (x1 < x0) { xEnd = x0; x = x1; y = y1; sy = y0 < y1 ? -2 : 2; } else { x = x0; xEnd = x1; y = y0; sy = y1 < y0 ? -2 : 2; }
  plot(x, y, col());
  if (xEnd <= x) return;
  do { x += 2; let d = dy * 2; if (e >= 0) { y += sy; d = (dy - dx) * 2; } e += d; plot(x, y, col()); phase = (phase - 1) & 0xffff; } while (x < xEnd);
}
// duplicate of menu.js ammoBar (0x1D6880)
function ammoBar(S, clip, x, y, max, ammo) {
  max = s16(max); ammo = s16(ammo);
  if (ammo < 0) return;
  if (max < ammo) ammo = max;
  const w = max === 0 ? (ammo < 0 ? 0 : 0x18) : Math.trunc(ammo * 0x18 / max);
  fillRect(S, clip, (x + 4) & 0xffff, (y + 0x16) & 0xffff, w & 0xffff, 6, 0xc);
}
const nameW = (m, i) => cstring(m, u32(m, m.g.x208b40 + 4 * (m.u8(m.g.x2097b0 + i * 0x1eb) * 3 + m.u8(m.g.x20e53d)))); // (sic: 0x1D7059 indexes the MOD table)
const nameM = (m, i) => cstring(m, u32(m, m.g.x208a68 + 4 * (m.u8(m.g.x2097b0 + i * 0x1eb) * 3 + m.u8(m.g.x20e53d))));
const modName = nameM;

// [WF] MAIN 0x1D7010 (weapons, n = 0x14) / 0x1D6EE0 (mods, n = 0x12): list of
// available entries from y = 0x70, hover row in base 0x54.
function itemList(S, A, m, mods) {
  const clip = clipOf(m);
  const [tab, stride, off, n] = mods ? [m.g.x2097b0, 0x1eb, 8, 0x12] : [m.g.x20bc24, 0x1f5, 0x11, 0x14];
  const name = mods ? nameM : nameW;
  let y = 0x70;
  for (let i = 0; m.u8(tab + i * stride) !== 0xff; i++) { // [WF] MAIN 0x1D6EF9 / 0x1D7029 end marker 0xFF
    if (m.i16(tab + off + i * stride) !== 0x960) continue;
    text(S, A, clip, name(m, i), 0x1f8, y, 0xe, 0xdd, -2, 6); // [WF] MAIN 0x1D6F58 / 0x1D7092
    y += 0xc;
  }
  const { idx, row } = run1D6900(m, n, m.u16(m.g.x2093c0), m.u16(m.g.x2093c2)); // [WF] MAIN 0x1D6F91 / 0x1D70CB
  if (idx !== 0) text(S, A, clip, name(m, idx - 1), 0x1f8, ((row & 0xffff) * 0xc + 0x70) & 0xffff, 0xe, 0x54, -2, 6); // [WF] MAIN 0x1D6FFB / 0x1D7136
}
// [WF] MAIN 0x1D6A40(mode, item): selected item detail panel.
function itemDetail(S, A, m, mode, item) {
  const clip = clipOf(m);
  const T = (s, x, y, lh, extra) => text(S, A, clip, s, x, y, lh, 0x54, -2, extra);
  const num = (v) => sprintf(cstring(m, m.g.x2041b4), v | 0);
  if (mode === 2) {
    const r = m.g.x20bc24 + 0x1f5 * (item - 1);
    blit(S, A, 0x1f6, 0x6a, item === 0x11 ? 0x1d4 / 6 : item + 0x3f); // [WF] MAIN 0x1D6A52..0x1D6A89
    T(sprintf(cstring(m, m.g.x2041cc), cstring(m, u32(m, m.g.x208b40 + 12 * m.u8(r) + 4 * m.u8(m.g.x20e53d)))), 0x1f8, 0xc4, 0xe, 6); // [WF] MAIN 0x1D6A91..0x1D6AF8
    T(str(m, m.g.x2087d4), 0x1f8, 0xd0, 0xf, 8); // [WF] MAIN 0x1D6B2C
    T(num(u32(m, r + 1)), 0x22c, 0xd0, 0xe, 6); // [WF] MAIN 0x1D6B74
    let y = 0xdc;
    const ammo = m.u8(m.g.x20e6ca + item) !== 0;
    if (ammo) { T(str(m, m.g.x2087e0), 0x1f8, 0xdc, 0xf, 8); T(num(m.i16(r + 5) + 1), 0x22c, 0xdc, 0xe, 6); y = 0xe8; } // [WF] MAIN 0x1D6B79..0x1D6C00
    T(str(m, m.g.x2087ec), 0x1f8, y, 0xf, 8); // [WF] MAIN 0x1D6C37
    T(num(m.i16(r + 0xb)), 0x22c, y, 0xe, 6); // [WF] MAIN 0x1D6C3F..0x1D6C86
    y += 0xc;
    if (ammo) { T(str(m, m.g.x2087f8), 0x1f8, y, 0xf, 8); T(num(u32(m, r + 7)), 0x22c, y, 0xe, 6); } // [WF] MAIN 0x1D6C8B..0x1D6D08
    return;
  }
  const r = m.g.x2097b0 + 0x1eb * (item - 1);
  T(cstring(m, u32(m, m.g.x208a68 + 12 * m.u8(r) + 4 * m.u8(m.g.x20e53d))), 0x1f8, 0x6e, 0xe, 6); // [WF] MAIN 0x1D6D18..0x1D6D65
  T(str(m, m.g.x2087d4), 0x1f8, 0x7e, 0xf, 8); // [WF] MAIN 0x1D6D96
  T(num(u32(m, r + 1)), 0x22c, 0x7e, 0xe, 6); // [WF] MAIN 0x1D6D9E..0x1D6DD5
  const p = u32(m, m.g.x208990 + 12 * m.u8(r + 5) + 4 * m.u8(m.g.x20e53d)); // [WF] MAIN 0x1D6DDA..0x1D6E2C
  wrapText(S, A, m, p, 0x1f8, 0x8e, 0x78, 0xea, 0x54, 0xc, -2); // [WF] MAIN 0x1D6E34 0x1ECCC0 (TAB -> space: none in the EXE strings)
}
const listLines = (S, clip) => { for (const y of [0x10e, 0x126, 0x13e]) line(S, clip, 0x1f6, y, 0x270, y, 0xea); }; // [WF] MAIN 0x1D51D4..0x1D522F / 0x1D5329..0x1D5384

// teamLocals shape: drafts/team2/team.js session.team ({slot, mode, item,
// owned, drag, all, sel, frame, dragId, dragAmmo}); menu.js teamLocals(m, ebp)
// gives the same fields from a live stop (plus dragAmmo = i16 [EBP-0x34]).
// One team iteration's drawing (0x1D3D88..0x1D5877).
export function drawTeam(S, bg, A, m, L) {
  const clip = clipOf(m), p = Math.imul(m.i16(m.g.x214b46), REC_SIZE);
  // BUILD: stride
  const agent = (a) => (m.g.x2124cc + 0x11d) + p + 0x28 * a;
  restore(S, bg); // [WF] MAIN 0x1D3D88
  { // [WF] MAIN 0x1ECB80 ACCEPT
    const x0 = m.u16(m.g.x20f6f8), y0 = m.u16(m.g.x20f6fa), x1 = m.u16(m.g.x20f6fc), y1 = m.u16(m.g.x20f6fe);
    label(S, A, clip, str(m, m.g.x2085d0), x0, y0, x1 - x0, mouseIn(m, x0, y0, x1, y1) ? 0x166 : 0x1ef, -2, 0xc);
  }
  menuButton(S, A, m);
  const [tx0, ty0, tx1, ty1] = btn(m, 4), [ux0, uy0, ux1, uy1] = btn(m, 5), [ex0, ey0, ex1, ey1] = btn(m, 6);
  if (L.mode === 2) label(S, A, clip, str(m, m.g.x208630), ex0, ey0, ex1 - ex0, 0x166, -2, 0xc); // [WF] MAIN 0x1D3D97..0x1D3E69
  else if (L.mode === 1) label(S, A, clip, str(m, m.g.x208624), ux0, uy0, ux1 - ux0, 0x166, -2, 0xc);
  else if (L.mode === 0) label(S, A, clip, str(m, m.g.x208618), tx0, ty0, (tx1 - ux0) & 0xffff, 0x166, -2, 0xc);
  if (m.u8(m.g.x214b75) === 0) {
    const x0 = m.u16(m.g.x20f6bc), y0 = m.u16(m.g.x20f6be), x1 = m.u16(m.g.x20f6c0), y1 = m.u16(m.g.x20f6c2);
    label(S, A, clip, str(m, m.g.x20860c), x0, y0, x1 - x0, mouseIn(m, x0, y0, x1, y1) ? 0x166 : 0x1ef, -2, 0xc);
  }
  label(S, A, clip, str(m, m.g.x208618), tx0, ty0, tx1 - tx0, L.mode === 0 ? 0x166 : 0x1ef, -2, 0xc);
  label(S, A, clip, str(m, m.g.x208630), ex0, ey0, ex1 - ex0, L.mode === 2 ? 0x166 : 0x1ef, -2, 0xc);
  label(S, A, clip, str(m, m.g.x208624), ux0, uy0, ux1 - ux0, L.mode === 1 ? 0x166 : 0x1ef, -2, 0xc);
  const blink = L.frame & 1;
  if (mouseIn(m, tx0, ty0, tx1, ty1) && L.mode !== 0 && blink) label(S, A, clip, str(m, m.g.x208618), tx0, ty0, tx1 - tx0, 0x166, -2, 0xc);
  if (mouseIn(m, ux0, uy0, ux1, uy1) && L.mode !== 1 && blink) label(S, A, clip, str(m, m.g.x208624), ux0, uy0, ux1 - ux0, 0x166, -2, 0xc);
  if (mouseIn(m, ex0, ey0, ex1, ey1) && L.mode !== 2 && blink) label(S, A, clip, str(m, m.g.x208630), ex0, ey0, ex1 - ex0, 0x166, -2, 0xc);
  clock(S, A, m);
  // BUILD: stride
  logo(S, A.logos, m.u8((m.g.x2124cc + 0x10) + p), m.u8((m.g.x2124cc + 0xf) + p), 9, 7, m, 0x20, 0x20);
  for (let i = 0; i < 4; i++) {
    const [x0, y0] = btn(m, i);
    const bx = x0 + (i & 1 ? 0x32 : 0x30);
    let c = 10;
    if (m.u8(agent(m.u8(m.g.x214ad4 + i)) + 7) !== 0) { blit(S, A, x0, y0, i + 1); c = 0xc; }
    fillRect(S, clip, s16(bx), (y0 + 4) & 0xffff, 6, 0x24, c);
  }
  {
    const [x0, y0, x1, y1] = btn(m, L.sel);
    dashLine(S, clip, x0, y0, x1 - 2, y0, 0x58, 0xfc, L.frame);
    dashLine(S, clip, x0, y0, x0, y1 - 2, 0x58, 0xfc, L.frame);
    dashLine(S, clip, x0, y1 - 2, x1 - 2, y1 - 2, 0x58, 0xfc, L.frame);
    dashLine(S, clip, x1 - 2, y0, x1 - 2, y1 - 2, 0x58, 0xfc, L.frame);
  }
  const a = agent(m.u8(m.g.x214ad4 + L.sel));
  if (m.i16(a + 1) >= 0) {
    const name = sprintf(cstring(m, m.g.x2041a8), str(m, m.g.x20875c), cstring(m, u32(m, m.g.x20f874 + 4 * m.u8(a))));
    text(S, A, clip, name, 0x9e, 0x58, 0xe, 0x166, -2, 10);
    const mods = m.u16(a + 3), lo = mods & 0xff, hi = mods >> 8;
    const sex = lo & 1, R = m.g.x20f58c + sex * 0x2a;
    const at = (o, idx) => blit(S, A, m.u16(R + o + 2), m.u16(R + o + 4), idx);
    at(0, m.u16(R) + sex);
    at(0xc, m.u16(R + 0xc) + ((lo & 0x18) >> 3));
    at(6, m.u16(R + 6) + ((lo & 6) >> 1));
    const T6 = (k, y) => text(S, A, clip, modName(m, k), 0x16e, y, 0xe, 0x54, -2, 6);
    if (lo & 0x18) T6(((lo & 0x18) >> 3) + 2, 0xe4);
    if (lo & 6) T6(((lo & 6) >> 1) - 1, 0xfc);
    if (hi & 0x18) { blit(S, A, m.u16(R + 0x26), m.u16(R + 0x28), ((hi & 0x18) >> 3) + 0x3b); T6(((hi & 0x18) >> 3) + 0xb, 0x8a); }
    if (hi & 6) { blit(S, A, m.u16(R + 0x20), m.u16(R + 0x22), ((hi & 6) >> 1) + 0x38); T6(((hi & 6) >> 1) + 0xe, 0x72); }
    if (lo & 0x60) { blit(S, A, m.u16(R + 0x14), m.u16(R + 0x16), m.u16(R + 0x12) + ((lo & 0x60) >> 5)); T6(((lo & 0x60) >> 5) + 5, 0xce); }
    if (mods & 0x180) { blit(S, A, m.u16(R + 0x1a), m.u16(R + 0x1c), ((mods & 0x180) >> 7) + 0x35); T6(((mods & 0x180) >> 7) + 8, 0xa2); }
  }
  for (const [x0, y0, x1] of [[0x16a, 0x7c, 0xfe], [0x16a, 0x84, 0x108], [0x16a, 0xae, 0x10a], [0x16a, 0xd2, 0xfc], [0x16a, 0xe8, 0x12e], [0x16a, 0x100, 0x108]])
    line(S, clip, x0, y0, x1, y0, 0x58);
  for (let k = 0, x = 0x16e, y = 0x134; k < 8; k++) {
    const id = m.u16(a + 0xa + 4 * k);
    if (id !== 0) {
      blit(S, A, x, y, id === 0x11 ? 0x1c : id + 0xd);
      if (m.u8(m.g.x20e6ca + id) !== 0) ammoBar(S, clip, x, y, m.i16(m.g.x20bc29 + (id - 1) * 0x1f5), m.i16(a + 8 + 4 * k));
    }
    x += 0x20;
    if (k === 3) { x = 0x16e; y += 0x20; }
  }
  // ---- mode branches [WF] MAIN 0x1D4EE0..0x1D571B (new)
  if (L.mode === 0) cryoList(S, A, m, p);
  else if (L.mode === 1) {
    if (L.item === 0) itemList(S, A, m, true); // [WF] MAIN 0x1D51CA 0x1D6EE0
    else {
      listLines(S, clip);
      itemDetail(S, A, m, 1, L.item); // [WF] MAIN 0x1D5242
      if (L.owned === 0) label(S, A, clip, str(m, m.g.x208648), 0x1f4, 0x13e, 0x7e, hov(m, 0x1f4, 0x272, 0x13e, 0x156), -2, 0xc); // [WF] MAIN 0x1D524A..0x1D52AE BUY
      label(S, A, clip, str(m, m.g.x2085f4), 0x1f4, 0x10e, 0x7e, hov(m, 0x1f4, 0x272, 0x10e, 0x126), -2, 0xc); // [WF] MAIN 0x1D52B6..0x1D5716 CANCEL
    }
  } else if (L.mode === 2) {
    if (L.item === 0) itemList(S, A, m, false); // [WF] MAIN 0x1D531F 0x1D7010
    else {
      listLines(S, clip);
      itemDetail(S, A, m, 2, L.item); // [WF] MAIN 0x1D5394
      label(S, A, clip, str(m, m.g.x2085f4), 0x1f4, 0x10e, 0x7e, hov(m, 0x1f4, 0x272, 0x10e, 0x126), -2, 0xc); // [WF] MAIN 0x1D539C..0x1D53FC
      const s = a + 8 + 4 * L.slot;
      const own = m.g.x20bc24 + 0x1f5 * (m.u16(s + 2) - 1);
      if (L.owned !== 0 && m.i16(s) < m.i16(own + 5)) { // [WF] MAIN 0x1D5401..0x1D5479
        text(S, A, clip, str(m, m.g.x208804), 0x1f8, 0x100, 0xf, 0x54, -2, 8); // [WF] MAIN 0x1D54AB
        const cost = Math.imul((m.i16(own + 5) - m.i16(s)) | 0, u32(m, m.g.x20bc24 + 0x1f5 * (L.item - 1) + 7)); // [WF] MAIN 0x1D54EA..0x1D5518
        text(S, A, clip, sprintf(cstring(m, m.g.x2041b4), cost | 0), 0x22c, 0x100, 0xe, 0x54, -2, 6); // [WF] MAIN 0x1D5555
      }
      label(S, A, clip, str(m, L.owned !== 0 ? m.g.x20863c : m.g.x208648), 0x1f4, 0x13e, 0x7e, hov(m, 0x1f4, 0x272, 0x13e, 0x156), -2, 0xc); // [WF] MAIN 0x1D555D..0x1D5623 SELL / BUY
      if (L.owned !== 0 && m.i16(own + 0x11) === 0x960 && m.i16(s) < m.i16(own + 5)) // [WF] MAIN 0x1D562B..0x1D56B4
        label(S, A, clip, str(m, m.g.x208654), 0x1f4, 0x126, 0x7e, hov(m, 0x1f4, 0x272, 0x126, 0x13c), -2, 0xc); // [WF] MAIN 0x1D5716 RELOAD
    }
  }
  // [WF] MAIN 0x1D571E..0x1D57B1: money, centred over 0x7C at y 0x58
  // BUILD: stride
  const sm = sprintf(cstring(m, m.g.x2041b0), u32(m, m.g.x2124cc + p) | 0);
  const w = wordWidthStr(A, sm, 0x166, -2);
  text(S, A, clip, sm, (Math.trunc((0x7c - w) / 2) + 500) & 0xffff, 0x58, 0x10, 0x166, -2, 0xe);
  if (L.all) blit(S, A, 0x14, 0x98, 0x1ce / 6); // [WF] MAIN 0x1D57B6..0x1D57D2
  if (m.u8(m.g.x214b70) !== 0 && L.drag) { // [WF] MAIN 0x1D57DA..0x1D5877: held weapon at the cursor
    const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
    blit(S, A, mx, my, L.item === 0x11 ? 0xa8 / 6 : L.item + 0xd);
    if (m.u8(m.g.x20e6ca + L.item) !== 0) ammoBar(S, clip, mx, my, m.i16(m.g.x20bc29 + (L.item - 1) * 0x1f5), s16(L.dragAmmo));
  }
  cursor(S, A, m); // [WF] MAIN 0x1D680D
  return S;
}
// [WF] MAIN 0x1D4F04..0x1D51BF: TEAM mode, the cryo chamber roster (18 agents).
function cryoList(S, A, m, p) {
  const clip = clipOf(m);
  text(S, A, clip, str(m, m.g.x20842c), 0x1f8, 0x6c, 0xe, 0x54, -2, 0xa, 0xfc); // [WF] MAIN 0x1D4F35 (underlined)
  const row = (k, y, base) => {
    for (let b = 0; b < 4; b++) if (m.u8(m.g.x214ad4 + b) === k) text(S, A, clip, sprintf(cstring(m, m.g.x2041b0), b + 1), 0x1f8, y, 0xe, base, -2, 6); // [WF] MAIN 0x1D4F50..0x1D4FAB / 0x1D50DB..0x1D5132
    // BUILD: stride
    const a = (m.g.x2124cc + 0x11d) + p + 0x28 * k;
    if (m.i16(a + 1) > -1) text(S, A, clip, cstring(m, u32(m, m.g.x20f874 + 4 * m.u8(a))), 0x208, y, 0xe, base, -2, 6); // [WF] MAIN 0x1D4FE5..0x1D5023 / 0x1D516C..0x1D51B7
    else if (base === 0xdd) text(S, A, clip, str(m, m.g.x208750), 0x208, y, 0xe, base, -2, 6); // [WF] MAIN 0x1D5025..0x1D5053
  };
  for (let k = 0, y = 0x7c; k < 0x12; k++, y += 0xc) row(k, y, 0xdd);
  const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
  if (mx > 0x1f4 && mx < 0x272 && my > 0x76 && my < 0x156) { // [WF] MAIN 0x1D5070..0x1D50A5
    const r = Math.trunc((my - 0x7c) / 0xc) & 0xffff; // [WF] MAIN 0x1D50AB..0x1D50C3 IDIV
    if (r < 0x12) row(r, r * 0xc + 0x7c, 0x54); // [WF] MAIN 0x1D50C7..0x1D51B7 (hover row; no "empty" text)
  }
}
export { textWidth };
