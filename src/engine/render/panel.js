// Mission left-panel + cursor renderer drafted by a subagent ([WF] tags);
// integrated by the main session, pixel-checked by tools/render-panel-check.js.
// [WF] DRAFT renderer for the mission left panel (MAIN 0x1E1110 drawing half)
// and the mouse cursor (MAIN 0x1D12F0 / 0x1F568E). DOM-free, integer-only.
// See NOTES.md for geometry, assets and the frame-lag model.
//
// Assets object A (decoded original files; check.mjs shows how to build it):
//   sprTabBytes / sprTab  HSPR-0.TAB bytes / DataView ([0x209344]; live +0 =
//                         file offset + HSPR-0.DAT base [0x209360])
//   sprDat                HSPR-0.DAT
//   fraView / eleView     HFRA-0.ANI / HELE-0.ANI DataViews ([0x209368] / [0x209370])
//   font                  HREQ.DAT ([0x214AEC], 3 x 0x2800 bytes)
//   col                   COL01.DAT ([0x214AF0])
//   map(m)                { tile(index) }: first byte of MAPnn column `index`
//                         ([0x209388], 128 x 96 columns)
//   pointerTab(View) / pointerDat   HPOINTER.TAB / HPOINTER.DAT
//   rev                   256-byte bit-reverse table (MAIN data 0x20EF90)
//
// Screen model ([WF] MAIN 0x20195B, 0x1F679B, 0x200396): VGA mode 0x12
// planar 16 colours. A screen buffer is 4 planes of 0x7D00 bytes (80 bytes
// x 400 rows, bit 7 = leftmost pixel). [0x209398] is the back buffer,
// [0x2093A4] the persistent panel background (only x 0..127 used).

export const PLANE = 0x7d00; // [WF] MAIN 0x200396 (+0x7D00 / +0xFA00 / +0x17700)
export const STRIDE = 0x50; // [WF] MAIN 0x200426
export const ROWS = 0x190; // [WF] MAIN 0x201A2C
export const newScreen = () => new Uint8Array(4 * PLANE);

const s16 = (v) => (v << 16) >> 16;
const s8 = (v) => (v << 24) >> 24;

// ------------------------------------------------------------------ primitives
// Clip rectangle [0x2093B0..0x2093BC] (origin x, origin y, width, height),
// set by MAIN 0x1CF3A0.
export function clipRect(x, y, w, h) {
  return { x, y, w, h };
}

// [WF] MAIN 0x1F6DA0: write mask word `mask` (little-endian: low byte at p,
// high byte at p+1) in colour `colour` to `rows` lines starting at byte p.
function planeWord(buf, p, mask, colour, rows) {
  const lo = mask & 0xff, hi = (mask >> 8) & 0xff;
  for (let r = 0; r < rows; r++, p += STRIDE)
    for (let k = 0; k < 4; k++) {
      const q = k * PLANE + p;
      if (colour & (1 << k)) { // [WF] MAIN 0x1F6E05: OR AX
        buf[q] |= lo;
        if (hi) buf[q + 1] |= hi;
      } else { // [WF] MAIN 0x1F6DE7: AND BX (= NOT AX)
        buf[q] &= ~lo;
        if (hi) buf[q + 1] &= ~hi;
      }
    }
}

const LEFT = [0xff, 0x7f, 0x3f, 0x1f, 0x0f, 0x07, 0x03, 0x01]; // [WF] MAIN table 0x1F6B0E
const RIGHT = [0x00, 0x80, 0xc0, 0xe0, 0xf0, 0xf8, 0xfc, 0xfe]; // [WF] MAIN table 0x1F6B16

// [WF] MAIN 0x1F679B(x, y, w, h, colour): filled rectangle into [0x2093A4]
// (`buf`), relative to clip `c`. Mode-2 path only.
export function fillRect(buf, c, x, y, w, h, colour) {
  if (w === 0) return; // [WF] MAIN 0x1F67DD
  if (w < 0) { w = -w; x -= w; } // [WF] MAIN 0x1F67E9..0x1F67F1
  if (h === 0) return; // [WF] MAIN 0x1F67F4
  if (h < 0) { h = -h; y -= h; } // [WF] MAIN 0x1F6800..0x1F6808
  let x0 = x, x1 = x + w, y0 = y, y1 = y + h; // [WF] MAIN 0x1F680B..0x1F6819
  if (x0 >= c.w || x1 < 0) return; // [WF] MAIN 0x1F681B..0x1F682A
  if (x0 < 0) x0 = 0; // [WF] MAIN 0x1F6830
  if (x1 >= c.w) x1 = c.w; // [WF] MAIN 0x1F683A
  if (y1 < 0) return; // [WF] MAIN 0x1F6848
  if (y0 < 0) y0 = 0; // [WF] MAIN 0x1F6851
  if (y0 >= c.h) return; // [WF] MAIN 0x1F685B
  if (y1 >= c.h) y1 = c.h; // [WF] MAIN 0x1F6867
  x0 += c.x; x1 += c.x; y0 += c.y; y1 += c.y; // [WF] MAIN 0x1F6875..0x1F6887
  const rows = y1 - y0; // [WF] MAIN 0x1F688D
  if (x0 === x1 || rows <= 0) return; // [WF] MAIN 0x1F6892 / 0x1F689A
  let p = y0 * STRIDE + (x0 >>> 3); // [WF] MAIN 0x1F68B0..0x1F68BA
  if ((x0 & 0xfff8) === (x1 & 0xfff8)) { // [WF] MAIN 0x1F68CF -> 0x1F6A8D
    planeWord(buf, p, LEFT[x0 & 7] & RIGHT[x1 & 7], colour, rows);
    return;
  }
  let rest = x1 - ((x0 & 0xfff8) + 8); // [WF] MAIN 0x1F68D7..0x1F68DA
  planeWord(buf, p, LEFT[x0 & 7], colour, rows); // [WF] MAIN 0x1F68F4
  p++;
  while (rest > 16) { // [WF] MAIN 0x1F68FE
    planeWord(buf, p, 0xffff, colour, rows); // [WF] MAIN 0x1F690F
    p += 2;
    rest -= 16;
  }
  // [WF] MAIN jump table 0x1F6927: `rest` (0..16) leftmost pixels as a word
  const word = rest === 0 ? 0 : ((0xffff << (16 - rest)) & 0xffff);
  if (rest) planeWord(buf, p, ((word >> 8) | (word << 8)) & 0xffff, colour, rows);
}

// [WF] MAIN 0x1F5E5D (into [0x2093A4]) / 0x1F5D9C (into [0x209398]):
// vertical line (y0, y1, x, colour), relative to clip `c`.
export function vline(buf, c, y0, y1, x, colour) {
  let a = y0, b = y1 + 1; // [WF] MAIN 0x1F5E66..0x1F5E6C
  if (!(a < b)) { const t = a; a = b; b = t; } // [WF] MAIN 0x1F5E6D..0x1F5E71 (JL, else XCHG)
  if (x >= c.w || x < 0) return; // [WF] MAIN 0x1F5E75..0x1F5E84
  if (a >= c.h) return; // [WF] MAIN 0x1F5E8A
  if (a < 0) a = 0; // [WF] MAIN 0x1F5E96
  if (b < 0) return; // [WF] MAIN 0x1F5EA0
  if (b >= c.h) b = c.h; // [WF] MAIN 0x1F5EA5
  a += c.y; b += c.y; x += c.x; // [WF] MAIN 0x1F5EB3..0x1F5EBF
  const rows = b - a; // [WF] MAIN 0x1F5EC5
  if (rows <= 0) return; // [WF] MAIN 0x1F5EC7
  planeWord(buf, a * STRIDE + (x >>> 3), 0x80 >> (x & 7), colour, rows); // [WF] MAIN 0x1F5ED8..0x1F5EFB
}

// [WF] MAIN 0x20195B (mode 2): masked planar sprite blit. Sprite rows are
// ceil(w/8) blocks of 5 bytes (mask, plane 0..3), first row at y, drawn
// downwards. Only 1, 2, 4 and 8 block widths draw (jump table 0x201986:
// 3, 5, 6, 7 blocks are RET). Whole-sprite reject on x; rows clipped to
// 0..0x18F; no clip rectangle.
// flip & 3 == 1 (jump-table entries 8..15, e.g. 0x20213C): mirrored, each
// byte through the bit-reverse table 0x20EF90 (`rev`, data object) and the
// blocks written right to left.
export function blit(buf, x, y, data, off, w, h, flip, rev) {
  flip &= 3; // [WF] MAIN 0x201968
  if (flip > 1) throw new Error(`MAIN 0x20197F: blit variant dx=${flip} not ported`);
  const blocks = ((w + 7) & 0xf8) >> 3; // [WF] MAIN 0x20196F..0x201975 (8-bit)
  if (![1, 2, 4, 8].includes(blocks)) return; // [WF] MAIN 0x201C08 / 0x201DED.. RET entries
  const cl = x & 7; // [WF] MAIN 0x201A06
  const col = s16(x) >> 3; // [WF] MAIN 0x201A0B..0x201A0E
  if (col >= 0x50 || col < 0) return; // [WF] MAIN 0x201A11..0x201A1D
  let rows = h & 0xff;
  y = s16(y);
  const bottom = rows + y; // [WF] MAIN 0x201A25..0x201A29 (16-bit)
  if (y >= 0x190 || s16(bottom) < 0) return; // [WF] MAIN 0x201A2C..0x201A3B
  let src = off;
  if (s16(bottom) >= 0x190) rows = (0x190 - y) & 0xff; // [WF] MAIN 0x201A67..0x201A6E
  else if (y < 0) { // [WF] MAIN 0x201A48..0x201A60
    rows = (rows + (y & 0xff)) & 0xff;
    if (rows === 0) return;
    src += -s8(y & 0xff) * 5 * blocks;
    y = 0;
  }
  let p = y * STRIDE + col; // [WF] MAIN 0x201A73..0x201A76
  for (; rows > 0; rows--, p += STRIDE) // [WF] MAIN 0x201AD0..0x201AD5
    for (let b = 0; b < blocks; b++) {
      const q = flip ? p + blocks - 1 - b : p + b; // [WF] MAIN 0x2022B6 / 0x202333 (flipped: rightmost first)
      const t = flip ? (v) => rev[v] : (v) => v; // [WF] MAIN 0x2021B4: MOV AL,[EBX+0x20EF90]
      const m = 0xff00 | t(data[src++]); // [WF] MAIN 0x201A78..0x201A7C: AH=0xFF, AL=mask
      const mr = ((m >>> cl) | (m << (16 - cl))) & 0xffff; // ROR AX,CL
      for (let k = 0; k < 4; k++) {
        buf[k * PLANE + q] &= mr & 0xff; // [WF] MAIN 0x201A80..0x201A91
        buf[k * PLANE + q + 1] &= mr >> 8;
      }
      for (let k = 0; k < 4; k++) {
        const v = t(data[src++]); // [WF] MAIN 0x201A98..0x201AC9
        const vr = ((v >>> cl) | (v << (16 - cl))) & 0xffff;
        buf[k * PLANE + q] |= vr & 0xff;
        buf[k * PLANE + q + 1] |= vr >> 8;
      }
    }
}

// [WF] MAIN 0x1F6428(x, y, w, h, colour): same filled rectangle as
// 0x1F679B but into the back buffer [0x209398] (0x1F6547).
export const fillRectBack = fillRect;

// [WF] MAIN 0x1F5F1E(x0, x1, y, colour): horizontal line into [0x209398].
export function hline(buf, c, x0, x1, y, colour) {
  let a = x0, b = x1 + 1; // [WF] MAIN 0x1F5F27..0x1F5F2D
  if (!(a < b)) { const t = a; a = b; b = t; } // [WF] MAIN 0x1F5F2E..0x1F5F32
  if (a >= c.w || b < 0) return; // [WF] MAIN 0x1F5F36..0x1F5F45
  if (a < 0) a = 0; // [WF] MAIN 0x1F5F4B
  if (b >= c.w) b = c.w; // [WF] MAIN 0x1F5F55
  if (y < 0 || y >= c.h) return; // [WF] MAIN 0x1F5F63..0x1F5F72
  if (a === b) return; // [WF] MAIN 0x1F5F78
  fillRect(buf, { x: c.x, y: c.y, w: 0x7fffffff, h: 0x7fffffff }, a, y, b - a, 1, colour); // [WF] MAIN 0x1F5F80..0x1F6163: same span masks (0x1F6B0E/0x1F6B16), one row
}

// [WF] MAIN 0x1F6B1E(x, y, colour): one pixel into [0x209398], clipped.
export function plot(buf, c, x, y, colour) {
  if (x < 0 || y < 0 || x >= c.w || y >= c.h) return; // [WF] MAIN 0x1F6B2D..0x1F6B4D
  x += c.x; y += c.y; // [WF] MAIN 0x1F6B4F..0x1F6B55
  planeWord(buf, (y * 0x280 + x) >>> 3, 0x80 >> (x & 7), colour, 1); // [WF] MAIN 0x1F6B64..0x1F6B88
}

// [WF] MAIN 0x1CF600(x, y, size, colour): scanner dot, size clamped to 2..8,
// drawn as hline spans (jump table 0x1CF5DC). HALF[size][dy + r] = half width.
const DOT = {
  2: [0, 1, 0], // [WF] MAIN 0x1CF651
  3: [1, 2, 2, 2, 1], // [WF] MAIN 0x1CF690
  4: [1, 2, 3, 3, 3, 2, 1], // [WF] MAIN 0x1CF705
  5: [1, 3, 3, 4, 4, 4, 3, 3, 1], // [WF] MAIN 0x1CF7AF
  6: [2, 4, 4, 5, 5, 5, 5, 5, 4, 4, 2], // [WF] MAIN 0x1CF882
  7: [2, 4, 5, 5, 6, 6, 6, 6, 6, 5, 5, 4, 2], // [WF] MAIN 0x1CF978
  8: [2, 4, 5, 6, 6, 7, 7, 7, 7, 7, 6, 6, 5, 4, 2], // [WF] MAIN 0x1CFA9E
};
export function dot(buf, c, x, y, size, colour) {
  size = s16(size);
  if (size <= 1) size = 2; // [WF] MAIN 0x1CF61D..0x1CF623
  else if (size > 8) size = 8; // [WF] MAIN 0x1CF62A..0x1CF630
  const spans = DOT[size], r = spans.length >> 1;
  x = s16(x); y = s16(y); // [WF] MAIN MOVSX at each case entry
  for (let i = 0; i < spans.length; i++) hline(buf, c, x - spans[i], x + spans[i], y - r + i, colour & 0xff);
}

// [WF] MAIN 0x1CFC00(x, y, r, colour): midpoint circle of 8-way plots.
export function circle(buf, c, cx, cy, r, colour) {
  cx = s16(cx); cy = s16(cy);
  const step = 1; // [WF] MAIN 0x1CFC0B..0x1CFC24 (mode bit 1 set: 1)
  let x = 0, y = r, d = 3 - (r + r); // [WF] MAIN 0x1CFC2C..0x1CFC41
  const eight = (X, Y) => {
    plot(buf, c, cx - X, cy - Y, colour); plot(buf, c, cx + X, cy - Y, colour);
    plot(buf, c, cx - X, cy + Y, colour); plot(buf, c, cx + X, cy + Y, colour);
    plot(buf, c, cx - Y, cy - X, colour); plot(buf, c, cx + Y, cy - X, colour);
    plot(buf, c, cx - Y, cy + X, colour); plot(buf, c, cx + Y, cy + X, colour);
  };
  if (s16(r) > 0) { // [WF] MAIN 0x1CFC45
    do {
      eight(s16(x), s16(y)); // [WF] MAIN 0x1CFC4E..0x1CFD0D
      if (s16(d) < 0) d = x * 4 + d + 6; // [WF] MAIN 0x1CFD15..0x1CFD27
      else { d = (x - y) * 4 + d + 10; y -= step; } // [WF] MAIN 0x1CFD2C..0x1CFD46
      x += step; // [WF] MAIN 0x1CFD4E..0x1CFD58
    } while (s16(x) < s16(y)); // [WF] MAIN 0x1CFD5C (16-bit JL)
  }
  if (s16(x) === s16(y)) eight(s16(x), s16(y)); // [WF] MAIN 0x1CFD6F..0x1CFE39
}

// [WF] MAIN 0x2036CB(str, x, y, variant, count): HREQ.DAT text, opaque 8x12
// byte cells (glyph stride 64 bytes; 12 rows of 4 plane bytes drawn), glyph =
// (char - 0x20), variant * 0x2800; '\r' (0x0D) starts a new 16-row line.
// Writes into [0x209398]; x is used as x >> 3 (no sub-byte shift).
export function text(buf, font, chars, x, y, variant, count) {
  let line = y * STRIDE + (x >>> 3); // [WF] MAIN 0x2036EA..0x203708
  let p = line;
  const base = variant * 0x2800; // [WF] MAIN 0x20370B..0x203715
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]; // [WF] MAIN 0x203718
    if (ch === 0) return; // [WF] MAIN 0x20371C
    if (ch === 0x0d) { line += 0x280; p = line; } // [WF] MAIN 0x203742..0x20374D
    else {
      let g = base + ((ch - 0x20) << 6); // [WF] MAIN 0x203726..0x20372C
      for (let row = 0, q = p; row < 12; row++, q += STRIDE) // [WF] MAIN 0x20376F..0x203913 (12 unrolled rows)
        for (let k = 0; k < 4; k++) buf[k * PLANE + q] = font[g++];
      p++; // [WF] MAIN 0x203737
    }
    if (--count === 0) return; // [WF] MAIN 0x20373A (DEC word; JNZ)
  }
}

// ------------------------------------------------------------------ helpers
// PED0 = g.x220140 // [WF] MAIN 0x1E11CE
const PED_SIZE = 0x5c;
// THING = g.x22013e // [WF] MAIN 0x1D02FA
// Player record stride per build (base 0x417, [WF] MAIN 0x1E1114..0x1E1132; American Revolt 0x42D).
const strideOf = (m) => m.build.player.stride;
const u32 = (m, a) => m.u16(a) | (m.u16(a + 2) << 16);
const idiv = (a, b) => Math.trunc(a / b) | 0; // Watcom IDIV (callers never pass 0 on drawn paths)
const pedPlayer = (m, p) => idiv(idiv(p - m.g.x220140, PED_SIZE), 8); // [WF] MAIN 0x1D2236..0x1D2256 (IDIV 0x5C, then SAR 3 rounding toward 0)

// Sprite element chain of an HFRA frame ([WF] MAIN 0x1D20B8..0x1D2130):
// HELE records of 10 bytes (sprite TAB byte offset, x, y, flip, next).
function* elements(A, frame) {
  const fv = A.fraView, ev = A.eleView;
  for (let e = fv.getUint16(frame * 8, true) * 10; e > 0; e = ev.getUint16(e + 8, true) * 10)
    yield { spr: ev.getUint16(e, true), x: ev.getInt16(e + 2, true), y: ev.getInt16(e + 4, true), flip: ev.getUint16(e + 6, true) };
}
// HSPR-0.TAB record at byte offset `so` -> blit ([WF] MAIN 0x200F22 / 0x200F53:
// ESI = [rec] (live: file offset + HSPR-0.DAT base), CL = +4, CH = +5).
function sprite(buf, A, so, x, y, flip) {
  blit(buf, s16(x), s16(y), A.sprDat, A.sprTab.getUint32(so, true), A.sprTabBytes[so + 4], A.sprTabBytes[so + 5], flip, A.rev);
}

// [WF] MAIN 0x1D2080(frame, x, y) blit part: button frame into [0x2093A4].
export function drawButtonFrame(bg, A, frame, x, y) {
  for (const e of elements(A, frame)) {
    if (!e.spr) continue; // [WF] MAIN 0x1D20E7 (offset + base > base)
    sprite(bg, A, e.spr, e.x + x, e.y + y, e.flip); // [WF] MAIN 0x1D20EB..0x1D2103
  }
}

// [WF] MAIN 0x1D21F0(ped, frame, x, y): agent portrait into [0x209398];
// sprites 0x29..0x30 are replaced by the owner's colour set
// 0x461 + 8 * [0x2124DB + 1047 * player] ([WF] MAIN 0x1D2259..0x1D22BA).
function drawAgent(back, A, m, ped, frame, x, y) {
  const p = pedPlayer(m, ped);
  // BUILD: stride
  const colourSet = ((m.u8((m.g.x2124cc + 0xf) + p * strideOf(m)) << 3) + 0x461) & 0xffff; // [WF] MAIN 0x1D2277 / 0x1D228D..0x1D2293
  for (const e of elements(A, frame)) {
    let so = e.spr;
    const idx = (Math.trunc(so / 6) - 0x29) & 0xffff; // [WF] MAIN 0x1D2281..0x1D2290
    if (idx < 8) so = (((idx & 7) + colourSet) & 0xffff) * 6; // [WF] MAIN 0x1D2299..0x1D22B8
    if (!so) continue; // [WF] MAIN 0x1D22C9
    sprite(back, A, so, e.x + x, e.y + y, e.flip); // [WF] MAIN 0x1D22CD..0x1D22ED
  }
}

// ------------------------------------------------------------------ panel
const PANEL_CLIP = clipRect(0, 0, 0x80, 0x190); // [WF] MAIN 0x1E2E67..0x1E2E75
const SCANNER_CLIP = clipRect(0, 0x110, 0x80, 0x80); // [WF] MAIN 0x1E118A..0x1E119B
const FULL_CLIP = clipRect(0, 0, 0x280, 0x190); // [WF] MAIN 0x1E12B4..0x1E12C2
const bar = (v) => Math.trunc((v * 55) / 255); // [WF] MAIN 0x1E2F40..0x1E2F61

// [WF] MAIN 0x1E0670 (mission start, 0x1E080F..0x1E0845): the one-time
// background parts: button list 0x2090C4 (mode-text strip, drawn once with
// countdown 2 -> 1) and the scanner area filled with colour 8.
export function initBackground(bg, A, m) {
  for (let r = m.g.x2090c4; m.i16(r) !== -0x63; r += 0x12) // [WF] MAIN 0x1E0814 -> 0x1E24D0
    drawButtonFrame(bg, A, m.u16(r + 0xc), m.u16(r + 2), m.u16(r + 4));
  fillRect(bg, FULL_CLIP, 0, 0x110, 0x80, 0x80, 8); // [WF] MAIN 0x1E081C..0x1E0845
}

// Stateless approximation of the persistent background [0x2093A4] from one
// state (for starting the renderer from a snapshot instead of the mission
// start): mission-start parts, then every button's current frame +0x0C,
// then the bars recorded in 0x211F78 (+0..8 bar triples, +9 health) and
// 0x211FA6 (ammo). It assumes the last draw of each element is the one its
// record shows; a button redrawn over bars that did not change afterwards
// (0x1E24D0 runs before 0x1E2E60 and never redraws bars) is not reproduced.
export function rebuildBackground(bg, A, m) {
  initBackground(bg, A, m);
  for (const list of [m.g.x209142, m.g.x209286, m.g.x2091c0])
    for (let r = list; m.i16(r) !== -0x63; r += 0x12) drawButtonFrame(bg, A, m.u16(r + 0xc), m.u16(r + 2), m.u16(r + 4));
  const c = PANEL_CLIP;
  const o = m.i16(m.g.x214b46) * strideOf(m);
  for (let di = 0; di < 4; di++) {
    // BUILD: stride
    const ped = m.g.x220140 + (m.u8((m.g.x2124cc + 0xb5) + o) + di) * PED_SIZE;
    if (!(m.u8(ped + 0x1d) & 4)) continue;
    const t = m.g.x211f78 + di * 11;
    const bx = m.u16(m.g.x209144 + 18 * di), by = m.u16(m.g.x209146 + 18 * di);
    for (const [dst, row, ca, cc] of [[0, 0x30, 6, 0xe], [6, 0x3e, 7, 0xf], [3, 0x4c, 5, 0xd]]) {
      const a = m.u8(t + dst), b = m.u8(t + dst + 1), cv = m.u8(t + dst + 2);
      const x = bx + 4, y = by + row;
      fillRect(bg, c, x, y, 0x37, 0xa, 0);
      if ((b < cv && cv > a) || (b > cv && cv < a)) { fillRect(bg, c, x + b, y, cv - b, 0xa, cc); fillRect(bg, c, x + b, y, a - b, 0xa, ca); }
      else { fillRect(bg, c, x + b, y, a - b, 0xa, ca); fillRect(bg, c, x + b, y, cv - b, 0xa, cc); }
      vline(bg, c, y, y + 9, x + b, 0xc);
    }
    const h = m.u8(t + 9);
    if (h > 0) fillRect(bg, c, bx + 0x34, by + 6 + 0x24 - h, 6, h, 0xc);
  }
  for (let di = 0; di < 8; di++) {
    const v = m.u8(m.g.x211fa6 + di);
    if (v > 0) fillRect(bg, c, m.u16(m.g.x209288 + 18 * di) + 4, m.u16(m.g.x20928a + 18 * di) + 0x18, v, 4, 0xe);
  }
}

// Drawing half of MAIN 0x1E1110. `pre` = state at entry (0x1C42FC), `post`
// = the same state after run1E1110 (src/engine/sim/panel.js); both are read
// only. scr = { bg: [0x2093A4] planes (persistent), back: [0x209398] planes }.
export function drawPanel(pre, post, A, scr) {
  const { bg, back } = scr;
  const o = pre.i16(pre.g.x214b46) * strideOf(pre); // [WF] MAIN 0x1E1114..0x1E1132
  // 0x1D1CE0 agent markers draw into the world view only (not ported here).
  // [WF] MAIN 0x20035F: panel background (16 bytes x 400 rows x 4 planes) -> back buffer
  for (let k = 0; k < 4; k++)
    for (let y = 0; y < ROWS; y++) {
      const p = k * PLANE + y * STRIDE;
      back.set(bg.subarray(p, p + 16), p);
    }
  // [WF] MAIN 0x1E115E / 0x1E116B / 0x1E1178: button lists (0x1E24D0), drawn
  // into [0x2093A4] when the countdown +0x0A was nonzero; frame +0x0C is the
  // one 0x1E24D0 leaves in the record.
  for (const list of [pre.g.x209142, pre.g.x209286, pre.g.x2091c0])
    for (let r = list; pre.i16(r) !== -0x63; r += 0x12) {
      if (!pre.u8(r + 0xa)) continue; // [WF] MAIN 0x1E24E1
      drawButtonFrame(bg, A, post.u16(r + 0xc), pre.u16(r + 2), pre.u16(r + 4)); // [WF] MAIN 0x1E2548 -> 0x1D2080
    }
  agentPanel(pre, A, bg, back, o);
  // [WF] MAIN 0x1E11A0..0x1E12AC: scanner of the selected agent with the scale
  // 0x1E1110 just settled ([0x209328], post state).
  // BUILD: stride
  const sel = s8(pre.u8((pre.g.x2124cc + 0xb6) + o));
  if (sel >= 0)
    // BUILD: stride
    scanner(pre, post, A, back, pre.g.x220140 + (sel + pre.u8((pre.g.x2124cc + 0xb5) + o)) * PED_SIZE, post.u16(post.g.x209328));
  vline(back, FULL_CLIP, 0, 0x18f, 0x80, 0); // [WF] MAIN 0x1E12CA..0x1E12D8 (0x1F5D9C)
  // [WF] MAIN 0x1E0B70: cursor info; its drawing (item icon) runs only when an item is hovered.
  if (post.u8(post.g.x20932f)) throw new Error("MAIN 0x1E0CF6: hovered-item icon drawing not ported");
  modeText(post, A, back); // [WF] MAIN 0x1E12E5
}

// [WF] MAIN 0x1E2E60 drawing: bars into [0x2093A4] (only when the value
// changed), agent sprites into [0x209398].
function agentPanel(m, A, bg, back, o) {
  const c = PANEL_CLIP;
  for (let di = 0; di < 4; di++) { // [WF] MAIN 0x1E2EB4..0x1E3653
    // BUILD: stride
    const ped = m.g.x220140 + (m.u8((m.g.x2124cc + 0xb5) + o) + di) * PED_SIZE; // [WF] MAIN 0x1E2ED6..0x1E2EED
    if (!(m.u8(ped + 0x1d) & 4)) continue; // [WF] MAIN 0x1E2EEF
    const t = m.g.x211f78 + di * 11; // [WF] MAIN 0x1E2EF9
    const bx = m.u16(m.g.x209144 + 18 * di), by = m.u16(m.g.x209146 + 18 * di); // [WF] MAIN 0x1E2FF2..0x1E2FF9
    if (!(m.u8(ped + 0xb) & 1)) { // [WF] MAIN 0x1E2EFC (dead: no bars)
      // [src, table, row, colour of a, colour of c] ([WF] MAIN 0x1E2F40 / 0x1E313D / 0x1E3347)
      for (const [src, dst, row, ca, cc] of [[0x47, 0, 0x30, 6, 0xe], [0x4f, 6, 0x3e, 7, 0xf], [0x4b, 3, 0x4c, 5, 0xd]]) {
        const a = bar(m.u8(ped + src)), b = bar(m.u8(ped + src + 1)), cv = bar(m.u8(ped + src + 2));
        if (m.u8(t + dst) === a && m.u8(t + dst + 1) === b && m.u8(t + dst + 2) === cv) continue; // [WF] MAIN 0x1E2FAF..0x1E2FD4
        const x = bx + 4, y = by + row;
        fillRect(bg, c, x, y, 0x37, 0xa, 0); // [WF] MAIN 0x1E2FDA..0x1E300D
        if ((b < cv && cv > a) || (b > cv && cv < a)) { // [WF] MAIN 0x1E3015..0x1E302D
          fillRect(bg, c, x + b, y, cv - b, 0xa, cc); // [WF] MAIN 0x1E302F..0x1E3066
          fillRect(bg, c, x + b, y, a - b, 0xa, ca); // [WF] MAIN 0x1E306E..0x1E30DC
        } else {
          fillRect(bg, c, x + b, y, a - b, 0xa, ca); // [WF] MAIN 0x1E3076..0x1E30AD
          fillRect(bg, c, x + b, y, cv - b, 0xa, cc); // [WF] MAIN 0x1E30B5..0x1E30DC
        }
        vline(bg, c, y, y + 9, x + b, 0xc); // [WF] MAIN 0x1E30E4..0x1E3119 (0x1F5E5D)
      }
      const h = Math.trunc((m.i16(ped + 0x14) * 36) / 16); // [WF] MAIN 0x1E3551..0x1E356F
      const old = m.u8(t + 9); // [WF] MAIN 0x1E357C
      if (old !== h) { // [WF] MAIN 0x1E3586
        fillRect(bg, c, bx + 0x34, by + 6 + 0x24 - old, 6, old, 0); // [WF] MAIN 0x1E358E..0x1E35C5
        if (h > 0) fillRect(bg, c, bx + 0x34, by + 6 + 0x24 - h, 6, h, 0xc); // [WF] MAIN 0x1E35CD..0x1E35FF
      }
    }
    drawAgent(back, A, m, ped, m.u16(ped + 0x10), bx + 0x20, by + 0x26); // [WF] MAIN 0x1E3611..0x1E3646
  }
  // weapon ammo bars of the selected agent ([WF] MAIN 0x1E3659..0x1E37A5)
  // BUILD: stride
  const ped = m.g.x220140 + (s8(m.u8((m.g.x2124cc + 0xb6) + o)) + m.u8((m.g.x2124cc + 0xb5) + o)) * PED_SIZE;
  let w = m.u16(ped + 0x3a); // [WF] MAIN 0x1E3695
  for (let di = 0; w && di < 8; di++) {
    const wp = m.g.x22013e + w;
    const type = m.u8(wp + 0x19); // [WF] MAIN 0x1E36BB
    if (m.u8(m.g.x20e6ca + type)) { // [WF] MAIN 0x1E36CC..0x1E36DA
      const max = m.u16(m.g.x20e76a + type * 2); // [WF] MAIN 0x1E36C5
      let v = idiv((m.i16(wp + 0x14) + 1) * 0x17, max + 1); // [WF] MAIN 0x1E36E0..0x1E36EE
      if (v > 0x17) v = 0x17; // [WF] MAIN 0x1E36F2
      const old = m.u8(m.g.x211fa6 + di); // [WF] MAIN 0x1E3703
      if (old !== v) { // [WF] MAIN 0x1E3709
        const x = m.u16(m.g.x209288 + 18 * di) + 4, y = m.u16(m.g.x20928a + 18 * di) + 0x18; // [WF] MAIN 0x1E3731..0x1E3748
        if (old > 0) fillRect(bg, c, x, y, old, 4, 8); // [WF] MAIN 0x1E3711..0x1E374C
        if (v > 0) fillRect(bg, c, x, y, v, 4, 0xe); // [WF] MAIN 0x1E3754..0x1E378A
      }
    }
    w = m.u16(wp + 0x1c); // [WF] MAIN 0x1E379E
  }
}

// [WF] MAIN 0x1CFEF0(ped, scale) drawing: terrain, things, cross-hair, dots,
// objective circle; clip (0, 0x110, 0x80, 0x80), into [0x209398].
function scanner(m, post, A, back, ped, scale) {
  const c = SCANNER_CLIP;
  const n = idiv(0x80, scale); // [WF] MAIN 0x1CFF28
  const half = idiv(0x8000, scale * 2); // [WF] MAIN 0x1CFF55..0x1CFF66
  const X0 = m.i16(ped + 4) - half, Y0 = m.i16(ped + 6) - half; // [WF] MAIN 0x1CFF68..0x1CFF81
  const unit = idiv(0x100, scale); // [WF] MAIN 0x1CFF8F..0x1CFFA0
  const subX = idiv(X0 & 0xff, unit), subY = idiv(Y0 & 0xff, unit); // [WF] MAIN 0x1CFF83..0x1CFFC7 (XOR AH,AH)
  const tx0 = Math.trunc(s16(X0) / 256), ty0 = Math.trunc(s16(Y0) / 256); // [WF] MAIN 0x1CFFCE..0x1CFFFF (CWD/SBB/SAR AX,8)
  if (s16(X0) < 0 && tx0 === 0) throw new Error("MAIN 0x1D02DD: scanner left of map column 0 (upper-word garbage index) not ported");
  const map = A.map(m), col = A.col;
  // pass 1: terrain ([WF] MAIN 0x1D0012..0x1D026D)
  for (let ty = ty0; ty <= ty0 + n + 1; ty++) {
    if (ty >= 0x60) break; // [WF] MAIN 0x1D0019
    if (ty < 0) continue; // [WF] MAIN 0x1D0023
    for (let tx = tx0; tx <= tx0 + n + 1; tx++) { // [WF] MAIN 0x1D0233..0x1D0243
      if (tx >= 0x80) break; // [WF] MAIN 0x1D0040
      if (tx < 0) continue; // [WF] MAIN 0x1D004B
      const tile = map.tile(ty * 128 + (tx & 0xff)); // [WF] MAIN 0x1D0054..0x1D00BF: [[[0x209388] + 4*(ty*128 + tx)]]
      const type = col[tile]; // [WF] MAIN 0x1D00C1..0x1D00CE: [[0x214AF0] + tile]
      if (type > 0xf) continue; // [WF] MAIN 0x1D00D0
      const colour = [-1, 15, 15, 15, 15, 7, 10, 10, 10, 10, 0, 10, -1, 15, 7, 10][type]; // [WF] MAIN jump table 0x1CFE4C
      if (colour < 0) continue;
      fillRect(back, c, (tx - tx0) * scale - subX, (ty - ty0) * scale - subY, scale, scale, colour); // [WF] MAIN 0x1D00E8 / 0x1D0140 / 0x1D0198 / 0x1D01D7 -> 0x1F6428
    }
  }
  // pass 2: things ([WF] MAIN 0x1D0273..0x1D0860)
  let agentX = -1, agentY = -1, agentSize = -1; // [WF] MAIN 0x1CFF06..0x1CFF14
  const dots = [];
  const blink = post.u8(post.g.x2123c5); // blink bits 0x2123C4.. were just rewritten by 0x1E2E60 (0x1E2EA8)
  for (let ty = ty0; ty <= ty0 + n + 1; ty++) {
    if (ty >= 0x60) break; // [WF] MAIN 0x1D028D
    if (ty < 0) continue; // [WF] MAIN 0x1D0297
    for (let tx = tx0; tx <= tx0 + n + 1; tx++) {
      if (tx >= 0x80) break; // [WF] MAIN 0x1D02BA
      if (tx < 0) continue; // [WF] MAIN 0x1D02C5
      let h = m.u16(m.g.x21813e + 2 * (ty * 128 + tx)); // [WF] MAIN 0x1D02CE..0x1D02DD
      for (let count = 0; h && count < 0x12c; count++, h = m.u16(m.g.x22013e + h)) { // [WF] MAIN 0x1D07F0..0x1D080C
        const t = m.g.x22013e + h;
        if (m.u8(t + 0xb) & 1) continue; // [WF] MAIN 0x1D0300
        if ((m.u8(t + 0xa) & 1) && pedPlayer(m, t) !== m.i16(m.g.x214b46)) continue; // [WF] MAIN 0x1D030A..0x1D033A
        let size = scale >> 1; // [WF] MAIN 0x1D0340..0x1D0351
        if (s16(size) < 1) size = 1; // [WF] MAIN 0x1D035A..0x1D0360
        const sx = (tx - tx0) * scale - subX + idiv((m.u16(t + 4) & 0xff) * scale, 256); // [WF] MAIN 0x1D036B..0x1D03AD
        const sy = (ty - ty0) * scale - subY + idiv((m.u16(t + 6) & 0xff) * scale, 256); // [WF] MAIN 0x1D03B7..0x1D03F0
        const type = m.u8(t + 0x18); // [WF] MAIN 0x1D03F2
        if (type === 2) { // [WF] MAIN 0x1D0411: vehicle
          const hs = Math.trunc(s16(size) / 2);
          fillRect(back, c, s16(sx) - hs, s16(sy) - hs, s16(size), s16(size), 0xc);
        } else if (type === 4) { // [WF] MAIN 0x1D07C5: item, blinking
          if (blink) fillRect(back, c, s16(sx) - 1, s16(sy) - 1, 2, 2, 4);
        } else if (type === 1) { // [WF] MAIN 0x1D0449: pedestrian
          let owner = 0xffff; // [WF] MAIN 0x1D0449
          const flags = m.u8(t + 0x1c);
          if (flags & 2) owner = pedPlayer(m, t) & 0xffff; // [WF] MAIN 0x1D0453..0x1D0479
          const link = m.u16(t + 0x20);
          if (m.u8(m.g.x214b75)) { // network game ([STATIC] MAIN 0x1D0493..0x1D061A; DD identical modulo strides)
            if ((flags & 8) && link === 0) dots.push([sx, sy, 3, 4]); // [STATIC] MAIN 0x1D0493..0x1D04D8
            else if ((flags & 4) && link === 0) dots.push([sx, sy, 3, 0xf]); // [STATIC] MAIN 0x1D04DD..0x1D051C
            else {
              if (link) owner = pedPlayer(m, m.g.x22013e + link) & 0xffff; // [STATIC] MAIN 0x1D0521..0x1D0556
              const me = m.i16(m.g.x214b46) & 0xffff;
              if (owner !== 0xffff && (owner === me || m.i16(m.g.x214b60) > 0)) { // [STATIC] MAIN 0x1D055A..0x1D057A
                const colour = m.u8(m.g.x20f49a + m.u8(m.g.x2124cc + m.build.player.stride * owner + 0xf)); // [STATIC] MAIN 0x1D05A9..0x1D05EF: the player's colour
                dots.push([sx, sy, 3, colour]);
              } else if (owner === 0xffff && blink) fillRect(back, c, s16(sx) - 1, s16(sy) - 1, 2, 2, 0xc); // [STATIC] MAIN 0x1D05FF..0x1D0616 -> 0x1D076E
            }
            if (t === ped) { agentX = sx; agentY = sy; agentSize = size; } // [WF] MAIN 0x1D0790..0x1D07BC
            continue;
          }
          if ((flags & 8) && link === 0) dots.push([sx, sy, 3, 4]); // [WF] MAIN 0x1D061B..0x1D065C
          else if ((flags & 4) && link === 0) dots.push([sx, sy, 3, 0xf]); // [WF] MAIN 0x1D0665..0x1D069F
          else {
            if (link) owner = pedPlayer(m, m.g.x22013e + link) & 0xffff; // [WF] MAIN 0x1D06A9..0x1D06DC
            if (owner === 0xffff) { // [WF] MAIN 0x1D06DE -> 0x1D0765
              if (blink) fillRect(back, c, s16(sx) - 1, s16(sy) - 1, 2, 2, 0xc); // [WF] MAIN 0x1D076E..0x1D0788
            } else if (owner === m.i16(m.g.x214b46)) { // [WF] MAIN 0x1D0715..0x1D071E
              const colour = link && (flags & 0x20) ? (post.u8(post.g.x2123c6) + 0xb) & 0xff : 0xb; // [WF] MAIN 0x1D0725..0x1D074F
              dots.push([sx, sy, 3, colour]);
            } else dots.push([sx, sy, 3, 0xe]); // [WF] MAIN 0x1D0756..0x1D075E
          }
          if (t === ped) { agentX = sx; agentY = sy; agentSize = size; } // [WF] MAIN 0x1D0790..0x1D07BC
        }
      }
    }
  }
  vline(back, c, 0, 0x80, s16(agentX), 0); // [WF] MAIN 0x1D0866..0x1D0878 (0x1F5D9C)
  hline(back, c, 0, 0x80, s16(agentY), 0); // [WF] MAIN 0x1D0880..0x1D0894 (0x1F5F1E)
  for (const [x, y, s, col2] of dots) // [WF] MAIN 0x1D089E..0x1D08E8: outline
    dot(back, c, s16(x), s16(y), s + 1, blink ? 0 : (col2 + 8) & 0xf);
  for (const [x, y, s, col2] of dots) dot(back, c, s16(x), s16(y), s, col2); // [WF] MAIN 0x1D0901..0x1D092A
  if (s16(agentSize) !== -1 && m.u8(m.g.x214b75)) { // network: shrinking range circle ([STATIC] MAIN 0x1D093E..0x1D09C2)
    const v = m.u16(m.g.x20e77e), a = v + (v >> 2), d = m.i16(m.g.x214b60); // [STATIC] MAIN 0x1D0958..0x1D0979
    if (d > 0) circle(back, c, s16(agentX), s16(agentY), s16(Math.trunc(((a - (d & 0xffff)) * 90) / a)), 0xc); // [STATIC] MAIN 0x1D0980..0x1D09BD (0x1CFC00)
  }
  // objective circle ([WF] MAIN 0x1D09C5..0x1D0C6B), radius [0x207F24] as 0x1E1110 left it
  if (m.u8(m.g.x214b75) || m.u8(m.g.x214b2c) !== 1) return; // [WF] MAIN 0x1D09D7 / 0x1D09DF
  for (let k = 0; k < 8; k++) {
    const rec = m.g.x233e6a + 14 * k;
    if (u32(m, rec) !== 0) continue; // [WF] MAIN 0x1D09FC
    const kind = m.u16(rec + 4); // [WF] MAIN 0x1D0A09
    if (kind > 0x10) continue;
    const target = [0, 2, 2, 2, 1, 2, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 3][kind]; // [WF] MAIN jump table 0x1CFEA4: 0 next, 1 stop, 2 thing, 3 coordinate
    if (target === 0) continue;
    if (target === 1) return;
    const r = s16(post.u16(post.g.x207f24));
    if (target === 2) { // [WF] MAIN 0x1D0B74..0x1D0C59
      const th = m.g.x22013e + m.u16(rec + 6);
      const u = idiv(0x100, scale);
      const x = idiv(m.i16(th + 4) - m.i16(ped + 4), u) + 0x40, y = idiv(m.i16(th + 6) - m.i16(ped + 6), u) + 0x40;
      circle(back, c, x, y, r, 0xc);
      return;
    }
    const u = idiv(0x100, scale); // [WF] MAIN 0x1D0A27..0x1D0A85
    const x = idiv(m.u16(rec + 8) - m.i16(ped + 4), u) + 0x40, y = idiv(m.u16(rec + 10) - m.i16(ped + 6), u) + 0x40;
    if (s16(x) < 0 || s16(x) >= 0x80 || s16(y) < 0 || s16(y) >= 0x80) circle(back, c, x, y, r, 0xc); // [WF] MAIN 0x1D0B02..0x1D0B2C
    else circle(back, c, x, y, s16(scale * 3), (0xe - (post.u8(post.g.x2123c7) << 3)) & 0xff); // [WF] MAIN 0x1D0B39..0x1D0B61
    return;
  }
}

// [WF] MAIN 0x1E0540: mode line at (0, 0xBE), 16 characters.
function modeText(m, A, back) {
  const blinkVariant = (2 - m.u8(m.g.x2123c5)) & 0xffff; // [WF] MAIN 0x1E054B..0x1E0559
  const str = (a) => m.slice ? m.slice(a, 16) : Uint8Array.from({ length: 16 }, (_, i) => m.u8(a + i));
  const f = m.u8(m.g.x214b2c), b76 = m.u8(m.g.x214b76);
  let s, v;
  if (f & 4) { s = m.g.x214594; v = blinkVariant; } // [WF] MAIN 0x1E0546
  else if (m.u8(m.g.x20932f)) { s = m.g.x2145b4; v = (1 - m.u8(m.g.x2123c5)) & 0xffff; } // [WF] MAIN 0x1E0575 -> 0x1E0600
  else if (b76 & 0x20) { // [WF] MAIN 0x1E0588
    if (b76 & 0x10) { s = m.g.x214584; v = 0; } else { s = m.g.x214594; v = blinkVariant; } // [WF] MAIN 0x1E058D..0x1E05A2
  } else if (b76 & 0x10) { s = m.g.x214584; v = 0; } // [WF] MAIN 0x1E05AB..0x1E05C0
  else if (f & 2) { s = m.g.x2145a4; v = blinkVariant; } // [WF] MAIN 0x1E05C9..0x1E05F7
  else { s = m.g.x214594; v = blinkVariant; }
  text(back, A.font, str(s), 0, 0xbe, v, 0x10);
}

// ------------------------------------------------------------------ cursor
// [WF] MAIN 0x1D12F0 pixel side: the cursor [0x209354] (HPOINTER record:
// offset, width, height forced to 0x20 in mode 2 by 0x1DBC90) drawn into
// the back buffer at ([0x2093C0] - 16, [0x2093C2] - 16) (0x1F5353 mode 2,
// x wrapped by +0x280 when negative), then the panel is copied to VGA.
// For x >= 0x270 the leftmost 16 bytes of 17 rows from y are saved and
// restored around the draw (0x200D17 / 0x200CB4).
export function drawCursor(back, A, m) {
  const rec = u32(m, m.g.x209354) - u32(m, m.g.x209338); // [WF] MAIN 0x1D12F2
  const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
  let x = s16(mx - 0x10);
  if (x < 0) x = s16(x + 0x280); // [WF] MAIN 0x1F53C4..0x1F53E8
  const y = s16(my - 0x10);
  const w = A.pointerTab[rec + 4], h = 0x20; // [WF] height 0x20 in mode 2 (ledger [PROVEN] row: live HPOINTER.TAB heights 32)
  // [WF] 0x1DBC90 (mode 2; ledger [STATIC] row) adds base + 0x14 to +0. With
  // base = [0x209340] taken as HPOINTER.DAT's load address ([WF] inference,
  // confirmed only by the pixel match), the first 20-byte row (4 blocks x 5
  // bytes) of each 33-row file sprite is skipped.
  const off = A.pointerTabView.getUint32(rec, true) + 0x14;
  let saved = null;
  if (mx >= 0x270) { // [WF] MAIN 0x1D1342 (CMP word [0x2093C0],0x270; JC)
    saved = [];
    for (let k = 0; k < 4; k++) for (let r = 0; r < 17; r++) {
      const p = k * PLANE + (s16(my) + r) * STRIDE;
      if (p >= k * PLANE && p + 16 <= (k + 1) * PLANE) saved.push([p, back.slice(p, p + 16)]);
    }
  }
  blit(back, x, y, A.pointerDat, off, w, h, 0); // [WF] MAIN 0x1F56AC -> 0x200F22 -> 0x20195B
  if (saved) for (const [p, bytes] of saved) back.set(bytes, p);
}

// ------------------------------------------------------------------ output
// 16-colour index of pixel (x, y) of a planar buffer.
export function pixel(buf, x, y) {
  const p = y * STRIDE + (x >> 3), bit = 0x80 >> (x & 7);
  return (buf[p] & bit ? 1 : 0) | (buf[PLANE + p] & bit ? 2 : 0) | (buf[2 * PLANE + p] & bit ? 4 : 0) | (buf[3 * PLANE + p] & bit ? 8 : 0);
}
// [WF] MAIN 0x200166 (mode 2): attribute controller i -> i, DAC 0..15 from the
// first 48 bytes of the palette ([0x2093A8] = HPAL%02d with [0x2081A0 +
// [0x214B5E]], 0x1D91DD..0x1D920F). 6-bit -> 8-bit as round(v * 255 / 63)
// (matches the DOSBox captures).
export function rgbPalette(pal) {
  const out = new Uint8Array(48);
  for (let i = 0; i < 48; i++) out[i] = Math.trunc((pal[i] * 255 + 31) / 63);
  return out;
}
