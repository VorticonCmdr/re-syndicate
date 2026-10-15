// [WF] DRAFT (subagent): menu-screen renderers for MAIN's front end in VGA
// mode 13h (320x200, 1 byte per pixel). DOM-free, integer-only. Everything
// here is transcribed from the disassembly of /flat/MAIN.canon.bin
// (canonical-boot linear addresses); no original machine code is executed.
//
// Screen model: MAIN keeps a 64,000-byte back buffer at [0x209398] and a
// saved background at [0x2093A0] (= back + 0xFA00, MAIN 0x1EB739). Each
// pacer-screen iteration restores the background into the back buffer
// (0x1EBE20), draws, draws the cursor (0x1F568E) and presents (0x1EBEC0,
// 64,000-byte copy to 0xA0000). Drawing coordinates are mostly in the
// 640x400 "mouse" space and halved by the primitives.
//
// A `Screen` is { px: Uint8Array(64000), addr: linear address of byte 0 }.
// The address matters only for the 16-bit `ADD DI,BX` quirk of the clipped
// RLE blitter (MAIN 0x2010E7).
//
// Assets object A (build with menuAssets(files)):
//   spr   MSPR-0.DAT + MSPR-0.TAB after the dispatcher fix-up (MAIN
//         0x1EB6A8..0x1EB6D8: offset += data base, w/h bytes doubled mod 256)
//   mask  MMAPBLK.DAT (50 x 0xB00 country masks, [0x211F48])
//   logo  MMINLOGO.DAT (16x16 logos, [0x211F44])
//   flic(name) -> Uint8Array of a FLIC file (for the transition renderer)

export const W = 320, H = 200, SIZE = W * H;
export const screen = (addr = 0) => ({ px: new Uint8Array(SIZE), addr });

const s8 = (v) => (v << 24) >> 24;
const s16 = (v) => (v << 16) >> 16;
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const i32 = (m, a) => m.view.getInt32(m.offset(a, 4), true);
export const cstring = (m, a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; };
const REC_SIZE = 0x417; // REC = g.x2124cc
// COUNTRY = g.x2093cc // 50 x 10: +0 i16 status/happiness, +2 owner, +3 tax (s8), +6 u32 population
// CTAB = g.x20f090 // 50 x 19: +0 x, +2 y, +4 dx, +6 dy, +8 logo slot, +9 neighbours[8], +0x11 mission flag, +0x12 name index

// ------------------------------------------------------------------ assets
export function menuAssets(files) {
  const tab = files["mspr-0.tab"], dat = files["mspr-0.dat"];
  const n = Math.trunc(tab.length / 6);
  const spr = [];
  for (let i = 0; i < n; i++) {
    const o = tab[6 * i] | (tab[6 * i + 1] << 8) | (tab[6 * i + 2] << 16) | (tab[6 * i + 3] << 24);
    // [WF] MAIN 0x1EB6A8..0x1EB6D8: SHL byte [+4],1 / SHL byte [+5],1 (mod 256)
    spr.push({ off: o >>> 0, w2: (tab[6 * i + 4] << 1) & 0xff, h2: (tab[6 * i + 5] << 1) & 0xff });
  }
  return { spr, dat, mask: files["mmapblk.dat"], logo: files["mminlogo.dat"], logos: files["mlogos.dat"], col: files["col01.dat"], maps: files.maps ?? {}, files };
}

// ------------------------------------------------------------------ primitives
// [WF] MAIN 0x200FB0 -> 0x20101C: RLE sprite into [0x209398]. x, y are
// 640x400 coordinates (SAR 1), the w/h bytes are halved (SHR 1). Row
// format: n > 0 copy n bytes, n < 0 skip -n pixels, 0 = end of row.
export function blit(S, A, x, y, index) {
  const g = A.spr[index];
  return blitData(S, A.dat, g.off, s16(x) >> 1, s16(y) >> 1, g.w2 >> 1, g.h2 >> 1);
}
export function blitData(S, dat, off, x, y, w, h) {
  const px = S.px;
  let si = off;
  let rows = h; // DH
  if (y >= 200) return; // [WF] MAIN 0x201024
  if (y < 0) { // [WF] MAIN 0x201153: skip rows above the screen
    let r = h + y;
    if (r <= 0) return;
    rows = r;
    let cy = y;
    while (cy !== 0) {
      const n = s8(dat[si++] ?? 0);
      if (n === 0) cy++;
      else if (n > 0) si += n;
    }
    y = 0;
  } else if (s16(s8(rows) + y) >= 200) rows = 200 - y; // [WF] MAIN 0x201039..0x201044, 0x201171 (CBW of DH)
  rows &= 0xff;
  if (x >= 320) return; // [WF] MAIN 0x20104A
  let edi = S.addr + y * 320;
  const put = (a, v) => { const p = a - S.addr; if (p >= 0 && p < SIZE) px[p] = v; };
  if (x < 0) { // [WF] MAIN 0x2010A7: left-clipped
    if (w + x < 0) return; // [WF] MAIN 0x2010AA..0x2010AC (JS)
    let ebp = edi;
    const bl0 = x & 0xff;
    let bl = bl0;
    for (let ch = rows; ;) {
      const n = s8(dat[si++] ?? 0);
      if (n === 0) { // [WF] MAIN 0x2010F5
        ebp += 320; edi = ebp; bl = bl0;
        ch = (ch - 1) & 0xff;
        if (ch === 0) return;
        continue;
      }
      if (n > 0) { // [WF] MAIN 0x2010CC..0x2010D6
        for (let k = n; k > 0; k--) {
          const v = dat[si++] ?? 0;
          const r = s8(bl) + 1; bl = r & 0xff; // INC BL; JLE: math result <= 0
          if (r > 0) { put(edi, v); edi++; }
        }
        continue;
      }
      // [WF] MAIN 0x2010DA..0x2010F1: skip
      const bh = s8(bl);
      const r = bh - n; bl = r & 0xff; // SUB BL,AL; JLE
      if (r <= 0) continue;
      if (bh < 0) edi = (edi & ~0xffff) | ((edi + (bl & 0xff)) & 0xffff); // ADD DI,BX with BH = 0 (16-bit)
      else edi += -n;
    }
  }
  if (s16(s8(w) + x) >= 320) { // [WF] MAIN 0x20105B..0x201066 -> 0x201105 right-clipped
    edi += x;
    const bl0 = (320 - x) & 0xff;
    let bl = bl0, ebp = edi;
    for (let ch = rows; ;) {
      const n = s8(dat[si++] ?? 0);
      if (n === 0) {
        ebp += 320; edi = ebp; bl = bl0;
        ch = (ch - 1) & 0xff;
        if (ch === 0) return;
        continue;
      }
      if (n > 0) {
        for (let k = n; k > 0; k--) {
          const v = dat[si++] ?? 0;
          bl = (bl - 1) & 0xff; // DEC BL; JS (sign of the wrapped byte)
          if (!(bl & 0x80)) { put(edi, v); edi++; }
        }
        continue;
      }
      const r = s8(bl) + n; bl = r & 0xff; // ADD BL,AL; JLE
      if (r <= 0) continue;
      edi += -n;
    }
  }
  // [WF] MAIN 0x20106C..0x2010A0: unclipped
  edi += x;
  let ebp = edi;
  for (let bh = rows; ;) {
    const n = s8(dat[si++] ?? 0);
    if (n === 0) {
      ebp += 320; edi = ebp;
      bh = (bh - 1) & 0xff;
      if (bh === 0) return;
      continue;
    }
    if (n > 0) { for (let k = 0; k < n; k++) put(edi++, dat[si++] ?? 0); continue; }
    edi += -n;
  }
}

// [WF] MAIN 0x1F6B1E (mode 13h path): plot at (x/2, y/2) if 0 <= x < [0x2093B8], 0 <= y < [0x2093BC].
export function plot(S, clip, x, y, c) {
  if (x < 0 || y < 0 || x >= clip.w || y >= clip.h) return;
  const p = (x >> 1) + (y >> 1) * 320;
  if (p >= 0 && p < SIZE) S.px[p] = c & 0xff;
}
export const clipOf = (m) => ({ w: i32(m, m.g.x2093b8), h: i32(m, m.g.x2093bc) });
// [WF] MAIN 0x1CF3D0: Bresenham line, step 2 in mode 13h ([0x218135] & 5).
export function line(S, clip, x0, y0, x1, y1, c) {
  x0 = s16(x0); y0 = s16(y0); x1 = s16(x1); y1 = s16(y1);
  const st = 2;
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0); // 0x1F17C0 abs
  if (dx < dy) {
    let e = dx * 2 - dy, sx = st, x, y, yEnd;
    if (y1 < y0) { y = y1; yEnd = y0; x = x1; if (x0 < x1) sx = -st; }
    else { y = y0; yEnd = y1; x = x0; if (x1 < x0) sx = -st; }
    plot(S, clip, x, y, c);
    while (y < yEnd) {
      y += st;
      let d = dx * 2;
      if (e >= 0) { x += sx; d = (dx - dy) * 2; }
      e += d;
      plot(S, clip, x, y, c);
    }
  } else {
    let e = dy * 2 - dx, sy = st, x, y, xEnd;
    if (x1 < x0) { x = x1; xEnd = x0; y = y1; if (y0 < y1) sy = -st; }
    else { x = x0; xEnd = x1; y = y0; if (y1 < y0) sy = -st; }
    plot(S, clip, x, y, c);
    while (x < xEnd) {
      x += st;
      let d = dy * 2;
      if (e >= 0) { y += sy; d = (dy - dx) * 2; }
      e += d;
      plot(S, clip, x, y, c);
    }
  }
}
// [WF] MAIN 0x1CC7D0: rectangle outline from four lines.
export function rect(S, clip, x0, y0, x1, y1, c) {
  line(S, clip, x0, y0, x1, y0, c);
  line(S, clip, x1, y0, x1, y1, c);
  line(S, clip, x1, y1, x0, y1, c);
  line(S, clip, x0, y1, x0, y0, c);
}

// ------------------------------------------------------------------ text
// [WF] MAIN 0x1ECF30: width = sum over chars (until 0 or LF) of glyph w + spacing (16-bit).
export function textWidth(A, str, base, spacing) {
  let w = 0;
  for (const ch of str) {
    const c = ch.charCodeAt(0);
    if (c === 10) break;
    w = (w + A.spr[(base + c - 0x20) & 0xffff].w2 + s8(spacing)) & 0xffff;
  }
  return w;
}
// [WF] MAIN 0x1ECF80(str, x, y, lineH, base, tab, spacing, extra, underline, toBackground)
// toBackground: draws into [0x2093A0] instead (the caller passes `bg`).
export function text(S, A, clip, str, x, y, lineH, base, spacing, extra = 0, underline = 0, bg = null) {
  let bx = x;
  for (let i = 0; i < str.length && i < 256; i++) {
    const c = str.charCodeAt(i);
    if (c === 0) return;
    if (c === 10) { y = (y + (lineH & 0xff)) | 0; bx = x; continue; } // [WF] MAIN 0x1ECFAE..0x1ECFBE
    if (underline & 0xff) { // [WF] MAIN 0x1ECFD3..0x1ED01C
      const ly = s16((lineH & 0xff) + y - 2);
      const gw = A.spr[(c + base - 0x20) & 0xffff].w2;
      line(S, clip, s16(bx), ly, s16(s8(spacing) + gw + bx), ly, underline & 0xff); // [WF] MAIN 0x1ED00A: MOVSX [ESP+0x38] after the PUSH at 0x1ECFD7 = the spacing argument, not `extra` (debrief check, drafts/debrief-check)
    }
    if (c === 0x20) { bx = (bx + A.spr[base & 0xffff].w2 + s8(spacing)) | 0; continue; } // [WF] MAIN 0x1ED0BA..0x1ED0D8
    const gi = (base + c - 0x20) & 0xffff;
    const g = A.spr[gi];
    blit(bg ?? S, A, bx & 0xffff, (y + 0xc - g.h2) & 0xffff, gi); // [WF] MAIN 0x1ED06F..0x1ED08D
    bx = (bx + s8(spacing) + g.w2) | 0; // [WF] MAIN 0x1ED095..0x1ED0A6 (only BX is used later)
  }
}
// [WF] MAIN 0x1ECAF0(str, x, y, w, base, spacing, extra): centred label at y + 8, line height 10.
export function label(S, A, clip, str, x, y, w, base, spacing, extra) {
  const tw = textWidth(A, str, base, spacing) & 0xffff;
  const d = (w & 0xffff) - tw;
  const cx = (Math.trunc(d / 2) + (x & 0xffff)) & 0xffff; // SAR with sign fix-up = truncation
  text(S, A, clip, str, cx, (y + 8) & 0xffff, 10, base, spacing, extra, 0, null);
}
// Watcom sprintf subset used by the menus (%d, %02d, %s, %%).
export function sprintf(fmt, ...args) {
  let k = 0;
  return fmt.replace(/%(0?)(\d*)([dsu%])/g, (_, z, w, t) => {
    if (t === "%") return "%";
    let v = args[k++];
    let s = t === "s" ? v : String(t === "u" ? v >>> 0 : v | 0);
    if (w) s = s.padStart(Number(w), z ? "0" : " ");
    return s;
  });
}

// ------------------------------------------------------------------ shared screen pieces
// [WF] MAIN 0x1EBE20: restore background.
export const restore = (S, bg) => S.px.set(bg.px);
// [WF] MAIN 0x1ECC20: MENU button, hover from the live mouse position [0x2093C0/C2].
export function menuButton(S, A, m) {
  const x0 = m.u16(m.g.x20f702), y0 = m.u16(m.g.x20f704), x1 = m.u16(m.g.x20f706), y1 = m.u16(m.g.x20f708);
  const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
  const base = y0 < my && my < y1 && x0 < mx && mx < x1 ? 0x166 : 0x1ef; // [WF] MAIN 0x1ECC2x
  label(S, A, clipOf(m), cstring(m, u32(m, m.g.x2085dc + 4 * m.u8(m.g.x20e53d))), x0, y0, x1 - x0, base, -2, 0xc);
}
// [WF] MAIN 0x1CCF60: clock "HH:D:YYNC" at (500, 10).
export function clock(S, A, m) {
  // BUILD: stride
  const r = m.g.x2124cc + Math.imul(m.i16(m.g.x214b46), REC_SIZE);
  let h = Math.trunc(u32(m, r + 4) / 0xa8) & 0xffff;
  if (h === 0x18) h = 0x17;
  const s = sprintf(cstring(m, m.g.x2040a0), s16(h), s16(m.u16(r + 8)), s16(m.u16(r + 10)));
  text(S, A, clipOf(m), s, 500, 10, 0x10, 0x166, -2, 0xe, 0, null);
}
// [WF] MAIN 0x1F568E (mode 1): cursor sprite [0x209354] (= tab + 0x17A, index 63) at the mouse position.
export function cursor(S, A, m, x = m.u16(m.g.x2093c0), y = m.u16(m.g.x2093c2)) {
  blit(S, A, x, y, 0x17a / 6);
}

// ------------------------------------------------------------------ world map (0x1DBE30)
// BUILD: stride
const playerColour = (m, p) => m.u8(m.g.x20f49a + m.u8((m.g.x2124cc + 0xf) + Math.imul(p, REC_SIZE)));
// [WF] MAIN 0x1DCCE0(c, colour, buffer): 64x44 mask at x/2 + (y*320)/2.
export function countryFill(S, A, m, c, colour) {
  const cx = m.u16(m.g.x20f090 + 19 * c), cy = m.u16(m.g.x20f090 + 19 * c + 2);
  let p = (cx >>> 1) + ((cy * 0x140) >>> 1); // [WF] MAIN 0x1DCCE0.. (unsigned halves)
  let k = c * 0xb00;
  for (let r = 0; r < 44; r++, p += 320 - 64)
    for (let i = 0; i < 64; i++, p++, k++) if (A.mask[k] !== 0 && p < SIZE) S.px[p] = colour;
}
// [WF] MAIN 0x1DC5B0: every country in its owner's colour, into the background.
export function mapFills(bg, A, m) {
  for (let c = 0; c < 50; c++) countryFill(bg, A, m, c, playerColour(m, m.u8(m.g.x2093cc + 10 * c + 2)));
}
// [WF] MAIN 0x1DCD90(c): may the player brief country c.
export function avail(m, c) {
  if (m.u8(m.g.x2093ca) !== 0) return 1;
  const p = m.i16(m.g.x214b46);
  const own = (k) => m.u8(m.g.x2093cc + 2 + 10 * k) === (p & 0xff) && m.i16(m.g.x2093cc + 10 * k) !== 0xff;
  if (own(c)) return 0;
  if (m.u8(m.g.x20f090 + 19 * c + 0x11) === 1 || m.i16(m.g.x2093cc + 10 * c) === 0xff) return 1;
  for (let k = 0; k < 0x32; k++) {
    if (!own(k)) continue;
    for (let i = 0; i < 8; i++) if (((m.u8(m.g.x20f090 + 9 + 19 * k + i) - 1) & 0xff) === c) return 1;
  }
  return 0;
}
const owned = (m, c) => m.u8(m.g.x2093cc + 10 * c + 2) === (m.i16(m.g.x214b46) & 0xff) && m.i16(m.g.x2093cc + 10 * c) !== 0xff;
// [WF] MAIN 0x1DCB20(sel, frame): neighbour / free-country highlights, blinking with frame & 4.
function highlights(S, A, m, sel, frame) {
  if (owned(m, sel)) {
    for (let i = 0; i < 8; i++) {
      const n = m.u8(m.g.x20f090 + 19 * sel + 9 + i);
      if (n === 0) continue;
      let col = playerColour(m, m.u8(m.g.x2093cc + 10 * (n - 1) + 2));
      if (frame & 4) col = 0;
      if (avail(m, (n - 1) & 0xff)) countryFill(S, A, m, (n - 1) & 0xff, col);
    }
  }
  for (let c = 0; c < 50; c++) {
    if (m.i16(m.g.x2093cc + 10 * c) !== 0xff) continue;
    let col = playerColour(m, m.i16(m.g.x214b46));
    if (frame & 4) col = 0;
    countryFill(S, A, m, c, col);
  }
}
const T = (S, A, m, s, x, y, base) => text(S, A, clipOf(m), s, x, y, 0xf, base, -2, 8, 0, null);
const str = (m, table) => cstring(m, u32(m, table + 4 * m.u8(m.g.x20e53d)));
// [WF] MAIN 0x1DC640(sel): info panel texts and the BRIEF button.
function infoPanel(S, A, m, sel) {
  const lang = m.u8(m.g.x20e53d);
  const nameP = u32(m, m.g.x2081d4 + 4 * (m.u8(m.g.x20f090 + 19 * sel + 0x12) * 3 + lang));
  const name = cstring(m, nameP);
  const w = textWidth(A, name, 0x54, -2) & 0xffff; // [WF] MAIN 0x1DC640.. 0x1ECF30
  T(S, A, m, name, ((Math.trunc((0x118 - w) / 2) + 0xb8) & 0xffff), 0x13a, 0x54);
  T(S, A, m, str(m, m.g.x2086cc), 0xc2, 0x14e, 0x166);
  T(S, A, m, sprintf("%d", u32(m, m.g.x2093cc + 10 * sel + 6) | 0), 0x10c, 0x14e, 0x54);
  T(S, A, m, str(m, m.g.x2086e4), 0xc2, 0x15c, 0x166);
  const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
  const hover = !(my < 0x15b || my > 0x173 || mx < 0x11 || mx > 0x91) ? 0x166 : 0x1ef;
  let brief = false;
  if (owned(m, sel) || m.i16(m.g.x2093cc + 10 * sel) === 0xff) {
    taxPanel(S, A, m, sel);
    T(S, A, m, str(m, m.g.x2086d8), 0xc2, 0x16a, 0x166);
    brief = m.i16(m.g.x2093cc + 10 * sel) === 0xff;
  } else {
    T(S, A, m, str(m, m.g.x2086fc), 0x10c, 0x15c, 0x54);
    T(S, A, m, str(m, m.g.x2086f0), 0xc2, 0x16a, 0x166);
    brief = avail(m, sel) === 1;
  }
  if (brief) label(S, A, clipOf(m), str(m, m.g.x208600), 0x10, 0x15a, 0x82, hover, -2, 0xc);
  let s;
  if (owned(m, sel) || m.i16(m.g.x2093cc + 10 * sel) === 0xff) {
    const v = m.i16(m.g.x2093cc + 10 * sel);
    const t = v < 0x2f ? m.g.x208708 : v < 0x5f ? m.g.x208714 : v < 0xa0 ? m.g.x208720 : v < 0xd1 ? m.g.x20872c : v < 0xfe ? m.g.x208738 : m.g.x208744;
    s = str(m, t);
  // BUILD: stride
  } else s = cstring(m, (m.g.x2124cc + 0x23) + Math.imul(m.u8(m.g.x2093cc + 10 * sel + 2), REC_SIZE));
  T(S, A, m, s, 0x10c, 0x16a, 0x54);
}
// [WF] MAIN 0x1DCEC0(sel): tax income, rate and the +/- arrows.
function taxPanel(S, A, m, sel) {
  const pop = u32(m, m.g.x2093cc + 10 * sel + 6) >>> 0, tax = s8(m.u8(m.g.x2093cc + 10 * sel + 4));
  const income = Math.trunc(Math.imul(Math.imul(Math.trunc(pop / 1000000), 0xe), tax) / 10);
  T(S, A, m, sprintf("%d", income), 0x10c, 0x15c, 0x54);
  T(S, A, m, sprintf("%d%%", tax), 0x184, 0x15c, 0x54);
  T(S, A, m, cstring(m, m.g.x20769c), 0x160, 0x15c, 0x54);
  if (owned(m, sel)) {
    blit(S, A, 0x176, 0x15a, 0x42 / 6);
    blit(S, A, 0x1b4, 0x15a, 0x48 / 6);
  }
}
// [WF] MAIN 0x1DD060: dashed line from the logo box to the country; colour a/b by (phase & 4).
function dashLine(S, clip, x0, y0, x1, y1, a, b, phase) {
  x0 &= 0xffff; y0 &= 0xffff; x1 &= 0xffff; y1 &= 0xffff;
  const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
  const col = () => ((phase & 4) ? b : a);
  if (dx < dy) {
    let e = dx * 2 - dy, sx, x, y, yEnd;
    if (y1 < y0) { yEnd = y0; x = x1; y = y1; sx = x0 < x1 ? -2 : 2; }
    else { x = x0; yEnd = y1; y = y0; sx = x1 < x0 ? -2 : 2; }
    plot(S, clip, x, y, col());
    if (yEnd <= y) return;
    do {
      y += 2;
      let d = dx * 2;
      if (e >= 0) { x += sx; d = (dx - dy) * 2; }
      e += d;
      plot(S, clip, x, y, col());
      phase = (phase + 1) & 0xffff;
    } while (y < yEnd);
    return;
  }
  let e = dy * 2 - dx, sy, x, y, xEnd;
  if (x1 < x0) { xEnd = x0; x = x1; y = y1; sy = y0 < y1 ? -2 : 2; }
  else { x = x0; xEnd = x1; y = y0; sy = y1 < y0 ? -2 : 2; }
  plot(S, clip, x, y, col());
  if (xEnd <= x) return;
  do {
    x += 2;
    let d = dy * 2;
    if (e >= 0) { y += sy; d = (dy - dx) * 2; }
    e += d;
    plot(S, clip, x, y, col());
    phase = (phase - 1) & 0xffff;
  } while (x < xEnd);
}
// [WF] MAIN 0x1CC720(logo, colour, x, y, w, h, data): one byte per pixel, 0 -> colour 0, else 0x20F49A[colour].
export function logo(S, data, logoIndex, colourIndex, x, y, m, w = 16, h = 16) {
  const c = m.u8(m.g.x20f49a + colourIndex);
  let src = logoIndex * w * h;
  let p = (x & 0xffff) + (y & 0xffff) * 320;
  for (let r = 0; r < h; r++, p += 320 - w) for (let i = 0; i < w; i++, p++, src++) if (p >= 0 && p < SIZE) S.px[p] = data[src] === 0 ? 0 : c;
}
// Map background after the entry: FLIC mmap.dat final frame + 0x1DC5B0 fills.
export function mapBackground(flicFrame, A, m, addr) {
  const bg = screen(addr);
  bg.px.set(flicFrame);
  mapFills(bg, A, m);
  return bg;
}
// One map iteration's drawing (0x1DBE78 .. 0x1DC14B). `m`: state at the
// draw (after this iteration's pacer call); loc: { frame: BH (local
// counter), si: SI (decremented per frame) } from the stop registers;
// menuMouse: mouse position at 0x1ECC20 (default: the live one).
// Returns { back (after the cursor), bg (updated when a day passed) }.
export function mapFrame(S, bg, A, m, loc, opts = {}) {
  restore(S, bg); // [WF] MAIN 0x1DBE78
  menuButton(S, A, opts.menuMouse ? { ...m, u16: (a) => (a === m.g.x2093c0 ? opts.menuMouse[0] : a === m.g.x2093c2 ? opts.menuMouse[1] : m.u16(a)), u8: m.u8.bind(m), view: m.view, offset: m.offset.bind(m) } : m); // [WF] MAIN 0x1DBE7D
  if (opts.dayFills) for (const c of opts.dayFills) if (c < 0x32) countryFill(bg, A, m, c, playerColour(m, m.u8(m.g.x2093cc + 10 * c + 2))); // [WF] MAIN 0x1DBEB6..0x1DBF3C (into [0x2093A0])
  clock(S, A, m); // [WF] MAIN 0x1DBF42
  const sel = m.u8(m.g.x209060);
  highlights(S, A, m, sel, loc.frame & 0xff); // [WF] MAIN 0x1DBF55
  infoPanel(S, A, m, sel); // [WF] MAIN 0x1DBF9A
  const slot = m.u8(m.g.x20f090 + 19 * sel + 8);
  const lx = m.u16(m.g.x20f446 + 4 * slot), ly = m.u16(m.g.x20f448 + 4 * slot);
  dashLine(S, clipOf(m), ((lx + 8) * 2) & 0xffff, ((ly + 8) * 2) & 0xffff,
    (m.u16(m.g.x20f090 + 19 * sel) + m.u16(m.g.x20f090 + 19 * sel + 4)) & 0xffff,
    (m.u16(m.g.x20f090 + 19 * sel + 2) + m.u16(m.g.x20f090 + 19 * sel + 6)) & 0xffff, 0x58, 0xfc, loc.si & 0xffff); // [WF] MAIN 0x1DC02F
  rect(S, clipOf(m), s16((lx - 1) * 2), s16((ly - 1) * 2), s16((lx + 0x10) * 2), s16((ly + 0x10) * 2), 0xfc); // [WF] MAIN 0x1DC0B5 (DI = 0x10)
  const r = Math.imul(m.i16(m.g.x214b46), REC_SIZE);
  // BUILD: stride
  logo(S, A.logo, m.u8((m.g.x2124cc + 0x10) + r), m.u8((m.g.x2124cc + 0xf) + r), lx, ly, m); // [WF] MAIN 0x1DC13E
  cursor(S, A, m); // [WF] MAIN 0x1DC146
  return S;
}

// [WF] MAIN 0x1F6428 (mode 13h path): filled rectangle; coordinates rounded
// down to even, clip test on [0x2093B8]/[0x2093BC], but the fill itself uses
// the unclipped (even) arguments.
export function fillRect(S, clip, x, y, w, h, c) {
  x &= ~1; y &= ~1; w &= ~1; h &= ~1; // [WF] MAIN 0x1F6446..0x1F6467
  if (w === 0) return;
  if (w < 0) { w = -w; x -= w; }
  if (h === 0) return;
  if (h < 0) { h = -h; y -= h; }
  let x0 = x, x1 = x + w, y0 = y, y1 = y + h;
  if (x0 >= clip.w || x1 < 0) return; // [WF] MAIN 0x1F64A8..0x1F64B7
  if (x0 < 0) x0 = 0;
  if (x1 >= clip.w) x1 = clip.w;
  if (y1 < 0) return;
  if (y0 < 0) y0 = 0;
  if (y0 >= clip.h) return;
  if (y1 >= clip.h) y1 = clip.h;
  if (x0 === x1 || y1 - y0 <= 0) return; // [WF] MAIN 0x1F651F..0x1F652A
  let p = (y >> 1) * 320 + (x >> 1); // [WF] MAIN 0x1F6755..0x1F6767
  const cols = w >> 1, rows = h >> 1;
  for (let r = 0; r < rows; r++, p += 320) for (let i = 0; i < cols; i++) if (p + i >= 0 && p + i < SIZE) S.px[p + i] = c & 0xff;
}

// ------------------------------------------------------------------ mission brief (0x1C4E90)
// [WF] MAIN 0x1ECED0(word, tab, base, spacing): width of the word up to ' ', LF, '\\', '|'.
function wordWidth(A, m, p, base, spacing) {
  let w = 0;
  for (let c; (c = m.u8(p)) !== 0 && c !== 0x20 && c !== 10 && c !== 0x5c && c !== 0x7c; p++)
    w = (w + s8(spacing) + A.spr[(c + base - 0x20) & 0xffff].w2) & 0xffff;
  return w;
}
// [WF] MAIN 0x1ECCC0(text, x0, y0, w, h, tab, base, lineH, spacing, extra, &next):
// word-wrapped page. Returns { done (1 = end of text or '|'), next (page
// pointer stored when the page overflows) }. TAB bytes are turned into
// spaces in the text (a data effect; `m` is written).
export function wrapText(S, A, m, p, x0, y0, w, h, base, lineH, spacing) {
  let x = x0, y = y0;
  for (;;) {
    let c = m.u8(p);
    if (c === 0 || c === 0x7c) return { done: 1, next: null };
    const ww = wordWidth(A, m, p, base, spacing);
    if ((w & 0xffff) + (x0 & 0xffff) < (x & 0xffff) + ww) { y = (y + (lineH & 0xff)) >>> 0; x = x0 & 0xffff; } // [WF] MAIN 0x1ECCxx wrap
    if ((y0 & 0xffff) + (h & 0xffff) < (y & 0xffff)) return { done: 0, next: p };
    for (; (c = m.u8(p)) !== 0 && c !== 0x20 && c !== 10 && c !== 0x5c && c !== 0x7c; p++) {
      if (c === 9) { m.setU8(p, 0x20); c = 0x20; }
      const gi = (base + c - 0x20) & 0xffff;
      blit(S, A, x & 0xffff, ((y & 0xffff) + 0xc - A.spr[gi].h2) & 0xffff, gi);
      x = (x + (s16(spacing) & 0xffff) + A.spr[gi].w2) >>> 0;
    }
    x = (x + A.spr[base & 0xffff].w2) >>> 0;
    for (;;) {
      c = m.u8(p);
      if (!(c === 0x20 || c === 10 || c === 0x5c || c === 0x7c)) break;
      if (c === 10 && m.u8(p + 1) === 10) { y = (y + 2 * (lineH & 0xff)) >>> 0; x = x0; }
      if (c === 0x5c) { y = (y + (lineH & 0xff)) >>> 0; x = x0; }
      if (c === 0x7c) break;
      p++;
      if (m.u8(p) === 0) break;
    }
  }
}
// Brief locals ([EBP+k] with EBP = entry ESP - 0x7A; the stop log gives EBP).
export function briefLocals(m, ebp) {
  const d = (k) => u32(m, ebp + k), b = (k) => m.u8(ebp + k);
  const arr = (k) => Array.from({ length: 10 }, (_, i) => u32(m, ebp + k + 4 * i));
  return {
    page: b(0x62), pages: arr(-0xa), info: arr(-0x32), enh: arr(-0x5a), nInfo: b(0x6a), nEnh: b(0x5e),
    sx: d(0x52) | 0, sy: d(0x4a) | 0, l3c: d(0x4e), frame: d(0x56), flagO: b(0x76), flagA: b(0x5a),
  };
}
// Brief background: FLIC mbrief.dat final frame + title 0x1ECA90 (drawn into [0x2093A0]).
export function briefBackground(flicFrame, A, m, addr) {
  const bg = screen(addr);
  bg.px.set(flicFrame);
  const t = str(m, m.g.x2085a0);
  const w = textWidth(A, t, 0x413, -2);
  text(bg, A, clipOf(m), t, Math.trunc((0x280 - w) / 2) & 0xffff, 0x30, 0x10, 0x413, -2, 0xc, 0, null); // [WF] MAIN 0x1ECA90 (bg flag 1)
  return bg;
}
const hoverIn = (m, x0, x1, y0, y1) => { const x = m.u16(m.g.x2093c0), y = m.u16(m.g.x2093c2); return !(y < y0 || y > y1 || x < x0 || x > x1); };
// [WF] MAIN 0x1C5AA0(sx, sy, zoom, ax, ay, _, _, frame, flagO, flagA): minimap.
export function minimap(S, A, m, mapBytes, sx, sy, zoom, frame, flagA) {
  const clip = clipOf(m);
  const n = Math.trunc(0x80 / zoom); // [WF] MAIN 0x1C5AAB..0x1C5ABA (IDIV)
  const half = Math.trunc(s16(n) / 2);
  let x0 = s16(sx - half);
  if (x0 < 0) x0 = 0; else if (s16(n) + x0 > 0x80) x0 = 0x80 - n;
  const x1 = x0 + n;
  let y0 = s16(sy - half);
  if (y0 < 0) y0 = 0; else if (s16(n) + y0 > 0x60) y0 = 0x60 - n;
  const y1 = y0 + n;
  const c = s8(Math.trunc((0x80 - s16(n) * zoom) / 2)); // [WF] MAIN 0x1C5B58..0x1C5B8B (byte)
  fillRect(S, clip, 500, 0xd8, 0x80, 0x80, 8); // [WF] MAIN 0x1C5B8F
  const mv = new DataView(mapBytes.buffer, mapBytes.byteOffset, mapBytes.byteLength);
  for (let i = 0; i < s16(n); i++) for (let j = 0; j < s16(n); j++) {
    const ty = Math.trunc((((s16(y0) + i) << 8) % 0x6000) / 256); // [WF] MAIN 0x1C5BB3..0x1C5BD8
    const tx = ((s16(x0) + j) << 8 & 0xff00) >> 8; // [WF] MAIN 0x1C5BDB..0x1C5BFA
    const tile = mapBytes[12 + mv.getUint32(12 + 4 * (tx + (ty << 7)), true)]; // [[0x209388] + 4*idx]
    const t = A.col[tile];
    const colour = [-1, 15, 15, 15, 15, 7, 10, 10, 10, 10, 0, 10, -1, 15, 7, 10][t] ?? -1; // jump table 0x1C5A54
    if (t > 15 || colour < 0) continue;
    fillRect(S, clip, c + 500 + j * zoom, c + 0xd8 + i * zoom, zoom, zoom, colour);
  }
  for (let s = 0; s < 0x40; s++) { // [WF] MAIN 0x1C5D30..0x1C5E38
    const r = m.g.x220140 + s * 0x5c;
    if (!(m.u8(r + 0x1c) & 2)) continue;
    const ax = Math.trunc(m.i16(r + 4) / 256), ay = Math.trunc(m.i16(r + 6) / 256);
    if (ax < s16(x0) || ax >= s16(x1) || ay < s16(y0) || ay >= s16(y1)) continue;
    let col = s < 8 ? 0xc : 6;
    if (frame & 4) col = 0xe;
    if (s >= 8 && !flagA) continue;
    fillRect(S, clip, (ax - s16(x0)) * zoom + c + 500, (ay - s16(y0)) * zoom + c + 0xd8, zoom, zoom, col);
  }
  rect(S, clip, 500, 0xd8, 0x272, 0x156, 0x18); // [WF] MAIN 0x1C5E54
}
// One brief iteration's drawing (0x1C50CF .. 0x1C59B3). `m`: state after
// the pacer call; L: briefLocals at the draw. mapBytes: MAPnn.DAT ([0x233E60]).
export function briefFrame(S, bg, A, m, L, mapBytes) {
  const clip = clipOf(m);
  restore(S, bg); // [WF] MAIN 0x1C50CF
  { // [WF] MAIN 0x1ECB80 ACCEPT button
    const x0 = m.u16(m.g.x20f6f8), y0 = m.u16(m.g.x20f6fa), x1 = m.u16(m.g.x20f6fc), y1 = m.u16(m.g.x20f6fe);
    const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
    label(S, A, clip, str(m, m.g.x2085d0), x0, y0, x1 - x0, y0 < my && my < y1 && x0 < mx && mx < x1 ? 0x166 : 0x1ef, -2, 0xc);
  }
  menuButton(S, A, m);
  label(S, A, clip, str(m, m.g.x2086a8), 0x94, 0x15a, 0x62, hoverIn(m, 0x95, 0xf5, 0x15b, 0x171) ? 0x166 : 0x1ef, -2, 0xc);
  label(S, A, clip, str(m, m.g.x208678), 500, 0x6c, 0x7e, hoverIn(m, 0x1f5, 0x271, 0x6d, 0x9d) ? 0x166 : 0x1ef, -2, 0xc);
  label(S, A, clip, str(m, m.g.x208684), 500, 0xa2, 0x7e, hoverIn(m, 0x1f5, 0x271, 0xa3, 0xd3) ? 0x166 : 0x1ef, -2, 0xc);
  clock(S, A, m);
  const r = Math.imul(m.i16(m.g.x214b46), REC_SIZE);
  // BUILD: stride
  logo(S, A.logos, m.u8((m.g.x2124cc + 0x10) + r), m.u8((m.g.x2124cc + 0xf) + r), 9, 7, m, 0x20, 0x20); // [WF] MAIN 0x1CC720 with [0x215C10]
  const page = wrapText(S, A, m, L.pages[L.page], 0x18, 0x5a, 0x1d6, 0xd0, 0x166, 0x10, -2); // [WF] MAIN 0x1ECCC0
  const pages = L.pages.slice();
  if (page.next !== null && L.page + 1 < 10) pages[L.page + 1] = page.next;
  const centred = (v, y) => {
    const s = sprintf(cstring(m, m.g.x20405c), v | 0);
    const w = wordWidth(A, { u8: (a) => (a < s.length ? s.charCodeAt(a) : 0) }, 0, 0x166, -2);
    text(S, A, clip, s, (Math.trunc((0x7c - w) / 2) + 500) & 0xffff, y, 0x10, 0x166, -2, 0xe);
  };
  // BUILD: stride
  centred(u32(m, m.g.x2124cc + r), 0x58);
  if (L.info[L.nInfo] !== 0) centred(L.info[L.nInfo], 0x8e);
  if (L.enh[L.nEnh] !== 0) centred(L.enh[L.nEnh], 0xc4);
  const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
  const inY = 0x13c < my && my < 0x152;
  if (L.page !== 0) blit(S, A, 0x1ac, 0x13c, 0x1ac < mx && mx < 0x1ca && inY ? 0x50 : 0x52);
  if (pages[L.page + 1] !== 0) blit(S, A, 0x1ce, 0x13c, 0x1ce < mx && mx < 0x1ec && inY ? 0x4f : 0x51);
  minimap(S, A, m, mapBytes, L.sx, L.sy, ((5 - L.nEnh) * 2) & 0xffff, L.frame & 0xffff, L.flagA);
  cursor(S, A, m);
  return S;
}

// ------------------------------------------------------------------ team selection (0x1D3BF0)
// Locals at [EBP-k] (EBP = entry ESP after 4 pushes; the stop log gives it).
export function teamLocals(m, ebp) {
  const b = (k) => m.u8(ebp - k);
  return {
    button: b(8), mode: b(0xc), item: b(0x10), owned: b(0x14), exit: b(0x18), drag: b(0x1c), all: b(0x20),
    sel: b(0x24), slot: b(4), frame: m.u16(ebp - 0x2c),
  };
}
// AGENT = g.x2125e9 // + 0x417 p + 0x28 a: +0 name, +1 i16 health, +3 u16 mods, +7 team slot, +8 4-byte weapon slots {i16 ammo, u16 id}
// Team background: FLIC mselect.dat final frame + title 0x1ECA90 into [0x2093A0].
export function teamBackground(flicFrame, A, m, addr) {
  const bg = screen(addr);
  bg.px.set(flicFrame);
  const t = str(m, m.g.x2085ac);
  const w = textWidth(A, t, 0x413, -2);
  text(bg, A, clipOf(m), t, Math.trunc((0x280 - w) / 2) & 0xffff, 0x30, 0x10, 0x413, -2, 0xc, 0, null); // [WF] MAIN 0x1D3D51
  return bg;
}
const btn = (m, i) => { const r = m.g.x20f5e0 + 10 * i; return [m.u16(r), m.u16(r + 2), m.u16(r + 4), m.u16(r + 6)]; };
const mouseIn = (m, x0, y0, x1, y1) => { const x = m.u16(m.g.x2093c0), y = m.u16(m.g.x2093c2); return y0 < y && y < y1 && x0 < x && x < x1; };
// [WF] MAIN 0x1D6880(x, y, max, ammo): ammo bar.
function ammoBar(S, clip, x, y, max, ammo) {
  max = s16(max); ammo = s16(ammo);
  if (ammo < 0) return;
  if (max < ammo) ammo = max;
  const w = max === 0 ? (ammo < 0 ? 0 : 0x18) : Math.trunc(ammo * 0x18 / max);
  fillRect(S, clip, (x + 4) & 0xffff, (y + 0x16) & 0xffff, w & 0xffff, 6, 0xc);
}
// [WF] MAIN 0x1D6900(n, mx, my, &row, 0, 0xFA, 0x35, 0x139, 0xAB, 0x38) for n = 0x14 (weapons).
function listPick(m, n, mx, my) {
  if (!(0xfa * 2 < mx && mx < 0x139 * 2 && 0x35 * 2 < my && my < 0xab * 2)) return { idx: 0, row: null };
  const v = Math.trunc((my - 0x38 * 2) / 0xc);
  const row = v & 0xff;
  let k = 0;
  if (s8(v) < n && n === 0x14) {
    let c = v & 0xff;
    for (let rec = m.g.x20bc24; s8(c) >= 0 && ++k < 0x15; rec += 0x1f5) if (m.i16(rec + 0x11) === 0x960) c = (c - 1) & 0xff;
    if (n < k) k = 0;
  } else if (n !== 0x14) throw new Error(`0x1D6900 list ${n} not ported`);
  return { idx: k, row };
}
// [WF] MAIN 0x1D7010: weapon list (EQUIP mode, nothing selected) with hover highlight.
function weaponList(S, A, m) {
  const clip = clipOf(m), lang = m.u8(m.g.x20e53d);
  let y = 0x70;
  for (let i = 0; m.u8(m.g.x20bc24 + i * 0x1f5) !== 0xff; i++) {
    if (m.i16(m.g.x20bc35 + i * 0x1f5) !== 0x960) continue;
    text(S, A, clip, cstring(m, u32(m, m.g.x208b40 + 4 * (m.u8(m.g.x2097b0 + i * 0x1eb) * 3 + lang))), 0x1f8, y, 0xe, 0xdd, -2, 6);
    y += 0xc;
  }
  const { idx, row } = listPick(m, 0x14, m.u16(m.g.x2093c0), m.u16(m.g.x2093c2));
  if (idx !== 0)
    text(S, A, clip, cstring(m, u32(m, m.g.x208b40 + 4 * (lang + m.u8(m.g.x2097b0 + (idx - 1) * 0x1eb) * 3))), 0x1f8, (row * 0xc + 0x70) & 0xffff, 0xe, 0x54, -2, 6);
}
const modName = (m, k) => cstring(m, u32(m, m.g.x208a68 + 4 * (m.u8(m.g.x2097b0 + k * 0x1eb) * 3 + m.u8(m.g.x20e53d))));
// One team iteration's drawing (0x1D3D88 .. 0x1D57D5), default paths only
// (no item selected, no drag). `m`: state after the pacer call; L: teamLocals.
export function teamFrame(S, bg, A, m, L) {
  const clip = clipOf(m), p = Math.imul(m.i16(m.g.x214b46), REC_SIZE);
  // BUILD: stride
  const agent = (a) => (m.g.x2124cc + 0x11d) + p + 0x28 * a;
  restore(S, bg); // [WF] MAIN 0x1D3D88
  { // [WF] MAIN 0x1ECB80 ACCEPT
    const x0 = m.u16(m.g.x20f6f8), y0 = m.u16(m.g.x20f6fa), x1 = m.u16(m.g.x20f6fc), y1 = m.u16(m.g.x20f6fe);
    label(S, A, clip, str(m, m.g.x2085d0), x0, y0, x1 - x0, mouseIn(m, x0, y0, x1, y1) ? 0x166 : 0x1ef, -2, 0xc);
  }
  menuButton(S, A, m);
  const [tx0, ty0, tx1, ty1] = btn(m, 4 + 0), [ux0, uy0, ux1, uy1] = btn(m, 5), [ex0, ey0, ex1, ey1] = btn(m, 6);
  // [WF] MAIN 0x1D3D97..0x1D3E69: current mode label (TEAM's width uses [0x20F60C] - [0x20F612])
  if (L.mode === 2) label(S, A, clip, str(m, m.g.x208630), ex0, ey0, ex1 - ex0, 0x166, -2, 0xc);
  else if (L.mode === 1) label(S, A, clip, str(m, m.g.x208624), ux0, uy0, ux1 - ux0, 0x166, -2, 0xc);
  else if (L.mode === 0) label(S, A, clip, str(m, m.g.x208618), tx0, ty0, (tx1 - ux0) & 0xffff, 0x166, -2, 0xc);
  if (m.u8(m.g.x214b75) === 0) { // [WF] MAIN RESEARCH (rect 0x20F6BC)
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
  for (let i = 0; i < 4; i++) { // [WF] MAIN 0x1D422A..: agent boxes 1-4 and their bars
    const [x0, y0] = btn(m, i);
    const bx = x0 + (i & 1 ? 0x32 : 0x30);
    let c = 10;
    if (m.u8(agent(m.u8(m.g.x214ad4 + i)) + 7) !== 0) { blit(S, A, x0, y0, i + 1); c = 0xc; }
    fillRect(S, clip, s16(bx), (y0 + 4) & 0xffff, 6, 0x24, c);
  }
  { // [WF] MAIN 0x1DD060 x4: dashed box around the selected agent, phase = frame counter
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
    at(0, m.u16(R) + sex); // body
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
    line(S, clip, x0, y0, x1, y0, 0x58); // [WF] MAIN 0x1CF3D0 x6
  for (let k = 0, x = 0x16e, y = 0x134; k < 8; k++) { // [WF] MAIN: the selected agent's 8 weapon slots
    const id = m.u16(a + 8 + 4 * k + 2);
    if (id !== 0) {
      blit(S, A, x, y, id === 0x11 ? 0x1c : id + 0xd);
      if (m.u8(m.g.x20e6ca + id) !== 0) ammoBar(S, clip, x, y, m.i16(m.g.x20bc29 + (id - 1) * 0x1f5), m.i16(a + 8 + 4 * k));
    }
    x += 0x20;
    if (k === 3) { x = 0x16e; y += 0x20; }
  }
  if (L.mode === 2 && L.item === 0) weaponList(S, A, m);
  else throw new Error(`team mode ${L.mode} item ${L.item}: not ported (0x1D6EE0 / 0x1D6A40 / cryo list)`);
  // BUILD: stride
  const s = sprintf(cstring(m, m.g.x2041b0), u32(m, m.g.x2124cc + p) | 0);
  const w = wordWidth(A, { u8: (i) => (i < s.length ? s.charCodeAt(i) : 0) }, 0, 0x166, -2);
  text(S, A, clip, s, (Math.trunc((0x7c - w) / 2) + 500) & 0xffff, 0x58, 0x10, 0x166, -2, 0xe);
  if (L.all) blit(S, A, 0x14, 0x98, 0x1ce / 6);
  if (m.u8(m.g.x214b70) !== 0 && L.drag) throw new Error("team drag drawing not ported");
  cursor(S, A, m);
  return S;
}

// ------------------------------------------------------------------ transition FLICs (0x1F0588)
// [WF] MAIN 0x1F0588 / 0x1F072A: the player decodes each frame into the back
// buffer [0x209398] (starting from whatever it holds) and copies it to VGA
// (0x1F068F..0x1F06A2) when [0x20FE28] != 0; palette chunks go to the DAC.
// Pixel decoding reuses src/decoders/flic.js (chunk types 4, 7, 13, 15, 16).
// Yields { index, px (the back buffer after that frame), colors (RGBA, 6-bit values) }.
export function* flicFrames(S, FlicClass, bytes) {
  const f = new FlicClass(bytes);
  f.pixels = S.px; // decode in place, like the original
  for (let i = 0; i < f.count; i++) {
    f.decode(f.frames[i]);
    f.index = i;
    yield { index: i, px: S.px, colors: f.colors };
  }
}
