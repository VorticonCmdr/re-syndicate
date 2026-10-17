// [WF] DRAFT (subagent, drafts/menus2; integrated in drafts/integrate2): mode-13h renderers for the main menu,
// configure company, load/save, debrief and the front-end exit text, built on
// the ported primitives of src/engine/render/menu.js (RLE blitter 0x20101C,
// text 0x1ECF80, labels 0x1ECAF0, lines 0x1CF3D0, rectangles 0x1CC7D0, logos
// 0x1CC720). Transcribed from ndisasm of game/flat/MAIN.canon.bin; not
// compared against any recorded back buffer yet. DOM-free, integer-only.
//
// Each *Frame(S, bg, A, m, D) draws one loop iteration into S (the back
// buffer [0x209398]) from the restored background bg ([0x2093A0]); `m` is the
// machine after the iteration's data step and D the `draw` snapshot the
// matching menus.js function left (values the original read before its own
// edits in that iteration). Some screens draw their title into bg itself
// (0x1ECA90 has the to-background flag), exactly like the original.
import * as R from "./menu.js";

const { screen, blit, text, label, textWidth, rect, line, logo, clipOf, cstring, restore, menuButton, cursor, sprintf } = R;
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const s16 = (v) => (v << 16) >> 16;
const s8 = (v) => (v << 24) >> 24;
const REC_SIZE = 0x417; // REC = g.x2124cc
const str = (m, table) => cstring(m, u32(m, table + 4 * m.u8(m.g.x20e53d)));
const mouseIn = (m, x0, y0, x1, y1) => { const x = m.u16(m.g.x2093c0), y = m.u16(m.g.x2093c2); return x > x0 && x < x1 && y > y0 && y < y1; };
// Plain 0x1ECF80 call (no underline, back buffer).
const T = (S, A, m, s, x, y, base, extra = 0xe, lineH = 0x10, underline = 0) => text(S, A, clipOf(m), s, x & 0xffff, y & 0xffff, lineH, base, -2, extra, underline, null);

// [WF] MAIN 0x1ECA90(str): centred screen title at y 0x30, base 0x413, drawn into the background.
export function titleToBackground(bg, A, m, s) {
  const w = textWidth(A, s, 0x413, -2) & 0xffff; // [WF] MAIN 0x1ECAB8 0x1ECF30
  text(bg, A, clipOf(m), s, Math.trunc((0x280 - w) / 2) & 0xffff, 0x30, 0x10, 0x413, -2, 0xc, 0, null); // [WF] MAIN 0x1ECAE0 (flag 1)
}
// [WF] MAIN 0x1ECB80: ACCEPT label in the rectangle at 0x20F6F8, hover from the live mouse.
export function acceptButton(S, A, m) {
  const x0 = m.u16(m.g.x20f6f8), y0 = m.u16(m.g.x20f6fa), x1 = m.u16(m.g.x20f6fc), y1 = m.u16(m.g.x20f6fe);
  label(S, A, clipOf(m), str(m, m.g.x2085d0), x0, y0, (x1 - x0) & 0xffff, mouseIn(m, x0, y0, x1, y1) ? 0x166 : 0x1ef, -2, 0xc);
}
const button = (m, table, i) => { const r = table + 10 * i; return [m.u16(r), m.u16(r + 2), m.u16(r + 4), m.u16(r + 6)]; };
function buttonLabel(S, A, m, table, i, strTable) { // 0x1ECAF0 with hover on the button's own rectangle
  const [x0, y0, x1, y1] = button(m, table, i);
  label(S, A, clipOf(m), str(m, strTable), x0, y0, (x1 - x0) & 0xffff, mouseIn(m, x0, y0, x1, y1) ? 0x166 : 0x1ef, -2, 0xc);
}

// Background of a screen after its 0x1EBF20 entry: the entry FLIC's last
// frame (0x1EBE70 saves the back buffer), plus what the screen's prologue
// draws into [0x2093A0].
export function stateBackground(flicLast, A, m, state, files = {}) {
  const bg = screen(u32(m, m.g.x2093a0));
  bg.px.set(flicLast);
  if (state === 1) { // [WF] MAIN 0x1CB689..0x1CB6A3 read(data/mconscr.dat, [0x2093A0], 0xFA00): raw picture replaces the background
    const raw = files["mconscr.dat"];
    if (raw) bg.px.set(raw.subarray(0, 0xfa00));
  }
  if (state === 3) titleToBackground(bg, A, m, str(m, m.g.x208588)); // [WF] MAIN 0x1DAFAD..0x1DAFBC "LOAD-SAVE GAME"
  if (state === 8) titleToBackground(bg, A, m, str(m, m.g.x2085c4)); // [WF] MAIN 0x1CD7A8..0x1CD7BD "MISSION DEBRIEFING"
  if (state === 12) titleToBackground(bg, A, m, str(m, m.dg.d20bdd0)); // [STATIC] DD 0x1E00E9..0x1E0100 0x1EFA40 "MULTI PLAYER"
  return bg;
}

// ------------------------------------------------------------ DD multiplayer map screen (state 12)
// [STATIC] DD 0x1E02D2..0x1E02AC: restore, ACCEPT / MENU, my logo, the ten level rows (the picked one
// in base 0x166), the player-count arrows with their hover sprites, "NUMBER OF PLAYERS n" (0x166 while
// an arrow is hovered), cursor. The rows' positions come from the button table 0x217F7E.
export function multiFrame(S, bg, A, m, opts = {}) {
  restore(S, bg); // [STATIC] DD 0x1E02D2 0x1EED10
  acceptButton(S, A, m); // [STATIC] DD 0x1E02D7 0x1EFB30
  menuButton(S, A, m); // [STATIC] DD 0x1E02DC 0x1EFBD0
  const r = m.build.player.stride * m.i16(m.g.x214b46);
  logo(S, A.logos, m.u8((m.g.x2124cc + 0x10) + r), m.u8((m.g.x2124cc + 0xf) + r), 9, 7, m, 0x20, 0x20); // [STATIC] DD 0x1E02E1..0x1E0314 0x1CDE90
  const picked = m.u8(m.dg.d20c8a4) - 1, row = str(m, m.dg.d20bc14);
  for (let i = 0; i < 10; i++) { // [STATIC] DD 0x1E0320..0x1E03BD
    const e = m.dg.d217f7e + 10 * i;
    T(S, A, m, sprintf(cstring(m, m.dg.d20b024), row, i + 1), (m.u16(e) + 2) & 0xffff, (m.u16(e + 2) + 6) & 0xffff, i === picked ? 0x166 : 0x1ef); // 0x1EFF30
  }
  blit(S, A, 0x1c4, 0x15c, 0x24 / 6); // [STATIC] DD 0x1E03C3..0x1E03D6
  blit(S, A, 0x1a6, 0x15c, 0x1e / 6); // [STATIC] DD 0x1E03DB..0x1E03F6
  const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2), inY = my > 0x15c && my < 0x172;
  let base = 0x1ef;
  if (mx >= 0x1a6 && mx < 0x1c4 && inY) { blit(S, A, 0x1a6, 0x15c, 0x30 / 6); base = 0x166; } // [STATIC] DD 0x1E03FE..0x1E044D -> 0x1E014C
  else if (mx >= 0x1c4 && mx < 0x1e0 && inY) { blit(S, A, 0x1c4, 0x15c, 0x36 / 6); base = 0x166; } // [STATIC] DD 0x1E010D..0x1E0151
  T(S, A, m, sprintf(cstring(m, m.dg.d20b02c), str(m, m.dg.d20bc5c), m.i16(m.dg.d20c8a6)), 0xac, 0x162, base); // [STATIC] DD 0x1E0159..0x1E01A8
  if (opts.cursorAt) cursor(S, A, m, ...opts.cursorAt); else cursor(S, A, m); // [STATIC] DD 0x1E02AC 0x1F870E
  return S;
}

// ------------------------------------------------------------ main menu (state 0)
// [WF] MAIN 0x1EB8D7..0x1EB9BA: restore, title into the background (visible
// from the next iteration on), 5 items (item 3 MULTIPLAYER GAME skipped),
// hover row from the live mouse y, then the cursor (0x1EBC4C).
export function mainMenuFrame(S, bg, A, m) {
  restore(S, bg); // [WF] MAIN 0x1EB8D7
  titleToBackground(bg, A, m, str(m, m.g.x20857c)); // [WF] MAIN 0x1EB8F5..0x1EB902 "MAIN MENU"
  const my = m.u16(m.g.x2093c2);
  let row = 0; // [WF] MAIN 0x1EB90A..0x1EB93E
  if (my > 0x7c && my < 0x148) { row = Math.trunc((my - 0x5a) / 0x22); if (row > 3) row++; }
  const hover = row - 1; // EBP
  let y = 0x8c; // DI
  for (let i = 0; i < 6; i++) { // [WF] MAIN 0x1EB947..0x1EB9BA
    if (i === 3) continue; // [WF] MAIN 0x1EB94B..0x1EB94E (y not advanced)
    const s = cstring(m, u32(m, m.g.x208c30 + 12 * i + 4 * m.u8(m.g.x20e53d)));
    T(S, A, m, s, 0xd0, y, i === hover ? 0x278 : 0x301); // [WF] MAIN 0x1EB960..0x1EB9AB
    y += 0x22;
  }
  cursor(S, A, m); // [WF] MAIN 0x1EBC4C
  return S;
}
// [WF] MAIN 0x1EBC88..0x1EBDD8: exit text at y 0xBE, base 0x38A, into the back
// buffer, then presented. kind: "quit" (state 6, LOGGING OUT), "multiplayer", "game".
export function logoutFrame(S, A, m, kind = "quit") {
  const table = kind === "quit" ? m.g.x208864 : kind === "multiplayer" ? m.g.x208870 : m.g.x20887c;
  const s = str(m, table);
  const w = textWidth(A, s, 0x38a, -2) & 0xffff; // [WF] MAIN 0x1EBCC0
  T(S, A, m, s, Math.trunc((0x280 - w) / 2), 0xbe, 0x38a); // [WF] MAIN 0x1EBDD0
  return S;
}

// ------------------------------------------------------------ text field 0x1ED0F0 (drawing half)
// [WF] MAIN 0x1ED3A5..0x1ED4BC: the window text, then (field active) the
// cursor underline from the glyph widths of the first `pos` window chars.
export function textFieldDraw(S, A, m, view, x, y, lineH, base, spacing, extra) {
  if (!view) return;
  text(S, A, clipOf(m), view.text, x & 0xffff, y & 0xffff, lineH, base, spacing, extra, 0, null); // [WF] MAIN 0x1ED3ED
  if (!view.active) return; // [WF] MAIN 0x1ED3F5..0x1ED400
  const ch = (i) => (i < view.text.length ? view.text.charCodeAt(i) : 0);
  const w2 = (c) => A.spr[(base + c - 0x20) & 0xffff].w2;
  let w = 0;
  for (let i = 0; i < view.pos; i++) w = (w + w2(ch(i)) + s8(spacing)) | 0; // [WF] MAIN 0x1ED412..0x1ED44F
  const x0 = (w + x) | 0; // [WF] MAIN 0x1ED49D
  const x1 = s16(w2(ch(view.pos)) + x0 + s8(spacing)); // [WF] MAIN 0x1ED474..0x1ED4B0
  const ly = s16((lineH & 0xff) + y - 2); // [WF] MAIN 0x1ED451..0x1ED46A
  line(S, clipOf(m), s16(x0), ly, x1, ly, view.colour); // [WF] MAIN 0x1ED4B7 0x1CF3D0
}

// ------------------------------------------------------------ configure company 0x1CB5F0
// [WF] MAIN 0x1CC280(mode, logoEdit, colourEdit, name, company): the right-hand panel.
function configurePanel(S, A, m, mode, logoEdit, colourEdit) {
  const clip = clipOf(m);
  rect(S, clip, 0x118, 0x16, 0x264, 0x96, 0x58); // [WF] MAIN 0x1CC289 0x1CC6A0(2) -> 0x1CC6F0(0x58)
  if (mode === 0) { // [WF] MAIN 0x1CC2A8..0x1CC3BF
    T(S, A, m, str(m, m.g.x208768), 0x12c, 0x22, 0x166); // SELECT DETAIL TO CHANGE
    T(S, A, m, str(m, m.g.x208774), 0x16a, 0x46, 0x1ef); blit(S, A, 0x144, 0x40, 7); // COLOUR AND LOGO
    T(S, A, m, str(m, m.g.x208780), 0x16a, 0x5e, 0x1ef); blit(S, A, 0x144, 0x58, 7); // COMPANY NAME
    T(S, A, m, str(m, m.g.x20878c), 0x16a, 0x76, 0x1ef); blit(S, A, 0x144, 0x70, 7); // YOUR NAME
  } else if (mode === 1) { // [WF] MAIN 0x1CC3C4..0x1CC4E5
    T(S, A, m, str(m, m.g.x208798), 0x12e, 0x22, 0x166);
    T(S, A, m, str(m, m.g.x2087a4), 0x1dc, 0x3c, 0x166);
    T(S, A, m, str(m, m.g.x2087b0), 0x1dc, 0x5e, 0x166);
    logo(S, A.logos, logoEdit, colourEdit, 0xaa, 0x1a, m, 0x20, 0x20); // [WF] MAIN 0x1CC47D
    blit(S, A, 0x198, 0x38, 5); blit(S, A, 0x1b6, 0x38, 6); blit(S, A, 0x198, 0x5a, 5); blit(S, A, 0x1b6, 0x5a, 6);
  } else if (mode === 2 || mode === 3) { // [WF] MAIN 0x1CC4EA..0x1CC55F
    if (mode === 2) T(S, A, m, str(m, m.g.x2087c8), 0x158, 0x22, 0x166); // ENTER YOUR NAME
    else T(S, A, m, str(m, m.g.x2087bc), 0x142, 0x22, 0x166); // CHANGE COMPANY NAME
    rect(S, clip, 0x130, 0x4a, 0x24c, 0x62, 0xea);
  }
  if (mode === 0) return;
  rect(S, clip, 0x122, 0x78, 0x1a2, 0x90, 0xea); // [WF] MAIN 0x1CC56F..0x1CC585
  rect(S, clip, 0x1da, 0x78, 0x25a, 0x90, 0xea); // [WF] MAIN 0x1CC58D..0x1CC5A3
  label(S, A, clip, str(m, m.g.x2085e8), 0x122, 0x78, 0x80, mouseIn(m, 0x122, 0x78, 0x1a2, 0x90) ? 0x166 : 0x1ef, -2, 0xc); // OK
  label(S, A, clip, str(m, m.g.x2085f4), 0x1da, 0x78, 0x80, mouseIn(m, 0x1da, 0x78, 0x25a, 0x90) ? 0x166 : 0x1ef, -2, 0xc); // CANCEL
}
// One configure iteration 0x1CB7D9..0x1CBC46 (+ cursor).
export function configureFrame(S, bg, A, m, D) {
  const clip = clipOf(m);
  restore(S, bg); // [WF] MAIN 0x1CB7D9
  acceptButton(S, A, m); // [WF] MAIN 0x1CB7DE
  menuButton(S, A, m); // [WF] MAIN 0x1CB7E3
  logo(S, A.logos, D.logo, D.colour, 0xe, 0xb, m, 0x20, 0x20); // [WF] MAIN 0x1CB7E8..0x1CB812
  if (D.company) T(S, A, m, D.company, 0x1c, 0x5e, 0x54, 8); // [WF] MAIN 0x1CB81A..0x1CB840
  else rect(S, clip, 0x1c, 0x5a, 0xac, 0x6c, 0x1e); // [WF] MAIN 0x1CB84A..0x1CB857
  if (D.name) T(S, A, m, D.name, 0x1c, 0x74, 0x54, 8); // [WF] MAIN 0x1CB85F..0x1CB888
  else rect(S, clip, 0x1c, 0x70, 0xac, 0x82, 0x1e); // [WF] MAIN 0x1CB892..0x1CB8A2
  configurePanel(S, A, m, D.mode, D.logoEdit, D.colourEdit); // [WF] MAIN 0x1CB8AA..0x1CB8D5
  if (D.mode === 2 || D.mode === 3) textFieldDraw(S, A, m, D.field, 0x136, 0x52, 0xf, 0x166, -2, 0xe); // [WF] MAIN 0x1CB934 / 0x1CB9C4
  else if (D.mode === 1) { // [WF] MAIN 0x1CB9FE..0x1CBAF5 arrow hover (first match only)
    if (mouseIn(m, 0x198, 0x38, 0x1b4, 0x4c)) blit(S, A, 0x198, 0x38, 8);
    else if (mouseIn(m, 0x1b6, 0x38, 0x1d2, 0x4c)) blit(S, A, 0x1b6, 0x38, 9);
    else if (mouseIn(m, 0x198, 0x5a, 0x1b4, 0x6e)) blit(S, A, 0x198, 0x5a, 8);
    else if (mouseIn(m, 0x1b6, 0x5a, 0x1d2, 0x6e)) blit(S, A, 0x1b6, 0x5a, 9);
  }
  if (D.mode === 0) { // [WF] MAIN 0x1CBAFD..0x1CBC33 item hover: highlighted text + marker
    const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
    if (mx > 0x144 && mx < 0x242) {
      const rows = [[0x40, 0x56, m.g.x208774, 0x46], [0x58, 0x6e, m.g.x208780, 0x5e], [0x70, 0x86, m.g.x20878c, 0x76]];
      for (const [y0, y1, s, ty] of rows) if (my > y0 && my < y1) { T(S, A, m, str(m, s), 0x16a, ty, 0x166); blit(S, A, 0x144, y0, 10); break; }
    }
  }
  cursor(S, A, m); // [WF] MAIN 0x1CBC46
  return S;
}

// ------------------------------------------------------------ load / save 0x1DAF20
export function loadSaveFrame(S, bg, A, m, D) {
  restore(S, bg); // [WF] MAIN 0x1DAFD8
  buttonLabel(S, A, m, m.g.x20f7ac, 11, m.g.x208690); // [WF] MAIN 0x1DAFDD..0x1DB063 LOAD
  buttonLabel(S, A, m, m.g.x20f7ac, 12, m.g.x20869c); // [WF] MAIN 0x1DB06B..0x1DB0F1 SAVE
  menuButton(S, A, m); // [WF] MAIN 0x1DB0F9
  for (let i = 0; i < 10; i++) { // [WF] MAIN 0x1DB100..0x1DB178 slot names
    const [x0, y0] = button(m, m.g.x20f7ac, i);
    T(S, A, m, D.names[i], x0 + 6, y0 + 6, i === D.slot ? 0x166 : 0x1ef);
  }
  if (D.slot < 10) { const [x0, y0] = button(m, m.g.x20f7ac, D.slot); textFieldDraw(S, A, m, D.field, (x0 + 6) & 0xffff, (y0 + 6) & 0xffff, 0xf, 0x166, -2, 0xe); } // [WF] MAIN 0x1DB1EE
  cursor(S, A, m); // [WF] MAIN 0x1DB2DD
  return S;
}

// ------------------------------------------------------------ debrief 0x1CD020
// 0x203D88 itoa: decimal, leading zeros suppressed, signed-subtract digits.
export function itoa203D88(v) {
  let eax = v | 0, s = "";
  for (let p = 1000000000; p >= 1; p = Math.trunc(p / 10)) { // table 0x203DD3
    let d = 0;
    for (;;) { const r = (eax - p) | 0; if (r < 0) break; eax = r; d++; } // [WF] MAIN 0x203D9B..0x203DA7 (JS)
    if (d === 0 && s === "") continue; // [WF] MAIN 0x203DB0..0x203DBA
    s += String.fromCharCode(0x30 + d);
  }
  return s === "" ? "0" : s; // [WF] MAIN 0x203DC4..0x203DCD
}
// One debrief iteration 0x1CD7D0..0x1CE198 (+ cursor). D: days, hours, submitted.
export function debriefFrame(S, bg, A, m, D) {
  const clip = clipOf(m);
  // BUILD: stride
  const r = m.g.x2124cc + Math.imul(m.i16(m.g.x214b46), REC_SIZE);
  restore(S, bg); // [WF] MAIN 0x1CD7D0
  acceptButton(S, A, m); // [WF] MAIN 0x1CD7D5
  menuButton(S, A, m); // [WF] MAIN 0x1CD7DA
  logo(S, A.logos, m.u8(r + 0x10), m.u8(r + 0xf), 9, 7, m, 0x20, 0x20); // [WF] MAIN 0x1CD7DF..0x1CD823
  if (m.u8(r + 0x23) !== 0) T(S, A, m, cstring(m, r + 0x23), 0x12, 0x52, 0x54, 8); // [WF] MAIN 0x1CD848..0x1CD875 company
  T(S, A, m, str(m, m.g.x208984), 0x12, 0x64, 0x166, 0xe, 0x10, 0xfc); // [WF] MAIN 0x1CD87D..0x1CD8A9 MISSION STATISTICS, underlined
  T(S, A, m, str(m, m.g.x208888), 0x12, 0x78, 0x166); // [WF] MAIN 0x1CD8B1..0x1CD8DF MISSION STATUS:
  const st = m.u8(m.g.x214b2c); // [WF] MAIN 0x1CD8E4..0x1CD981
  const status = st & 2 ? m.g.x208894 : st & 8 ? m.g.x2088a0 : st & 4 ? m.g.x2088ac : 0;
  if (status) T(S, A, m, str(m, status), 0x140, 0x78, 0x166);
  let y = 0x78, buf = "";
  const row = (labelTable, value) => { // label at x 0x12, value at x 0x140, rows 0xE apart
    y += 0xe;
    T(S, A, m, str(m, labelTable), 0x12, y, 0x166);
    if (value !== null) { buf = value; T(S, A, m, buf, 0x140, y, 0x166); }
  };
  row(m.g.x2088b8, itoa203D88(m.u8(m.g.x2095c2))); // [WF] MAIN 0x1CD989..0x1CD9FB AGENTS USED
  row(m.g.x2088c4, itoa203D88(m.u8(m.g.x214b2b))); // [WF] MAIN 0x1CDA03..0x1CDA75 NEW AGENTS GAINED
  row(m.g.x2088d0, sprintf(cstring(m, m.g.x2040b0), D.hours & 0xffff, str(m, m.g.x2088dc), D.days & 0xffff, str(m, m.g.x2088e8))); // [WF] MAIN 0x1CDA7D..0x1CDB10 TIME IN MISSION
  row(m.g.x208900, itoa203D88(m.u8(m.g.x214b28))); // [WF] MAIN 0x1CDB18..0x1CDB8A ENEMY AGENTS KILLED
  row(m.g.x20890c, itoa203D88(m.u8(m.g.x214b27))); // [WF] MAIN 0x1CDB92..0x1CDC04 CRIMINALS
  row(m.g.x208918, itoa203D88(m.u8(m.g.x214b24))); // [WF] MAIN 0x1CDC0C..0x1CDC7E CIVILIANS
  row(m.g.x208924, itoa203D88(m.u8(m.g.x214b25))); // [WF] MAIN 0x1CDC86..0x1CDCF8 POLICE
  row(m.g.x208930, itoa203D88(m.u8(m.g.x214b26))); // [WF] MAIN 0x1CDD00..0x1CDD72 GUARDS
  row(m.g.x20893c, itoa203D88(m.u8(m.g.x214b2d))); // [WF] MAIN 0x1CDD7A..0x1CDDEC PEOPLE PERSUADED
  row(m.g.x208948, null); // [WF] MAIN 0x1CDDF4..0x1CDE24 HIT ACCURACY
  const shots = u32(m, m.g.x214b32), hits = u32(m, m.g.x214b2e);
  if (shots !== 0) { // [WF] MAIN 0x1CDE2C..0x1CDE9B
    buf = itoa203D88(hits === 0 ? 0 : Math.trunc((Math.imul(hits, 100) >>> 0) / shots)) + cstring(m, m.g.x2040c0);
    T(S, A, m, buf, 0x140, y, 0x166);
  } else T(S, A, m, str(m, m.g.x208954), 0x140, y, 0x166); // NO BULLETS FIRED
  if (m.u8(m.g.x2095c4) === 1) { // [WF] MAIN 0x1CDECD..0x1CDFB4 research line (buf keeps its last text for other fields)
    const field = m.u8(m.g.x2095c5), item = m.u8(m.g.x2095c6), lang = m.u8(m.g.x20e53d);
    let name = null;
    if (field === 1) name = cstring(m, u32(m, m.g.x208a68 + 4 * (m.u8(m.g.x2097b0 + Math.imul(item, 0x1eb)) * 3 + lang)));
    else if (field === 2) name = cstring(m, u32(m, m.g.x208b40 + 4 * (m.u8(m.g.x20bc24 + Math.imul(item, 0x1f5)) * 3 + lang)));
    if (name !== null) buf = sprintf(cstring(m, m.g.x2040c4), str(m, m.g.x208960), name, str(m, m.g.x208894));
    T(S, A, m, buf, 0x12, 0x120, 0x166);
  }
  if (D.submitted) { // [WF] MAIN 0x1CDFB7..0x1CE021
    T(S, A, m, str(m, m.g.x20896c), 0x12, 0x138, 0x166);
    T(S, A, m, str(m, m.g.x208978), 0x12, 0x144, 0x166);
  }
  if (m.u8(m.g.x214b2c) !== 2 && m.u8(m.g.x214b78) !== 0) { // [WF] MAIN 0x1CE024..0x1CE106 REPLAY (DO IT AGAIN)
    const [x0, y0, x1, y1] = button(m, m.g.x20f838, 0);
    rect(S, clip, x0, y0, (x1 - 2) & 0xffff, (y1 - 2) & 0xffff, 0xea);
    buttonLabel(S, A, m, m.g.x20f838, 0, m.g.x2086b4);
  }
  cursor(S, A, m); // [WF] MAIN 0x1CE198
  return S;
}
