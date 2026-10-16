// The intro (INTRO.EXE, run by MAIN at boot through system(); it writes nothing MAIN reads, so for
// the port it is presentation). [WF] drafts/intro/INTRO.md (static reading of INTRO.canon.bin at
// the canonical bases 0x24A5F0 / 0x2505F0); nothing here is confirmed live yet.
//
// Everything that drives the movie is read at runtime from the user's INTRO.EXE (never copied into
// the repo): the event table at 0x2510AC (7-byte records {u16 frame, u8 cmd, u32 arg}, ended by
// frame 0xFFFF) and the caption pointer table at 0x2514C8 (20 rows x EN/FR/IT).
//   A n  frame delay in centiseconds (default 5)        L n  stream load (no effect here: the whole
//   E n  sample bank data/isnds-n                            file is in memory)
//   S n  play sample n of the bank (0 = stop)            T n  caption n (0 = clear the strip)
//   M n  start XMI sequence n                            X    stop the XMI sequence
// Playback (0x24C3D8): events run before each frame's decode; the frame is copied to the screen and
// then the delay elapses (0x24C8AA, DOS clock in hundredths, reference reset to the observed time).
// A palette chunk is applied after the decode with screen refresh switched off until after the
// wait (0x24C6C3 / 0x24C50E): read literally, a palette frame shows black for its delay
// (UNKNOWN_INTRO_BLANK, to be confirmed live). It ends after the header's frame count (997; the
// file holds 998). Any key or left click skips, checked once per frame after the wait.
import { flatten } from "../decoders/le.js";
import { Flic } from "../decoders/flic.js";

const INTRO_BASES = { 1: 0x24a5f0, 2: 0x2505f0 }; // canonical boot ([PROVEN] INTRO.canon.bin, ledger)
const EVENTS = 0x2510ac, CAPTIONS = 0x2514c8, CAPTION_ROWS = 20;
const TICK_CS = 100 / 18.2065; // DOS clock (INT 21h/2Ch) moves in BIOS-tick steps (guess, see INTRO.md 2.3)

// Event table and captions from INTRO.EXE.
export function introScript(exeBytes) {
  const image = flatten(exeBytes, INTRO_BASES);
  const at = (a) => a - image.low;
  const m = image.memory;
  const u8 = (a) => m[at(a)], u16 = (a) => u8(a) | (u8(a + 1) << 8), u32 = (a) => (u16(a) | (u16(a + 2) << 16)) >>> 0;
  const events = [];
  for (let a = EVENTS; u16(a) !== 0xffff; a += 7) events.push({ frame: u16(a), cmd: String.fromCharCode(u8(a + 2)).toUpperCase(), arg: u32(a + 3) });
  const str = (a) => { let s = ""; for (let c = u8(a); c; c = u8(++a)) s += String.fromCharCode(c); return s; };
  const captions = [];
  for (let r = 0; r < CAPTION_ROWS; r++) captions.push([0, 1, 2].map((l) => { const p = u32(CAPTIONS + 12 * r + 4 * l); return p ? str(p) : ""; }));
  return { events, captions };
}

// MFNT-0 glyphs (6-byte TAB records: u32 offset into the DAT, u8 width, u8 height; RLE rows:
// n > 0 literal bytes, n < 0 skip, 0 = end of row). INTRO doubles w/h at load and halves them in the
// blitter, so in screen pixels a glyph is drawn at its TAB size.
function glyph(fontTab, fontDat, index) {
  const p = 6 * index;
  if (p + 6 > fontTab.length) return null;
  const off = (fontTab[p] | (fontTab[p + 1] << 8) | (fontTab[p + 2] << 16) | (fontTab[p + 3] << 24)) >>> 0;
  return { off, w: fontTab[p + 4], h: fontTab[p + 5] };
}
function drawGlyph(px, fontDat, g, x0, y0) {
  let q = g.off;
  for (let y = 0; y < g.h; y++) {
    let x = 0;
    for (;;) {
      const n = (fontDat[q++] << 24) >> 24;
      if (n === 0) break;
      if (n < 0) { x -= n; continue; }
      for (let k = 0; k < n; k++, x++) {
        const v = fontDat[q++], sx = x0 + x, sy = y0 + y;
        if (sx >= 0 && sx < 320 && sy >= 0 && sy < 200) px[sy * 320 + sx] = v;
      }
    }
  }
}
// 0x24AE8C clears x 0..319, y 180..189; 0x24AD84 draws left-aligned from x 0 with the glyph bottom
// at y 189 ('-' 2 px higher, '\'' 4 px), a space advancing 4 px.
function drawCaption(px, font, text) {
  px.fill(0, 180 * 320, 190 * 320);
  let x = 0;
  for (const ch of text) {
    if (ch === " ") { x += 4; continue; }
    const g = glyph(font.tab, font.dat, ch.charCodeAt(0) - 0x20);
    if (!g || !g.w) continue;
    const lift = ch === "-" ? 2 : ch === "'" ? 4 : 0;
    drawGlyph(px, font.dat, g, x, 190 - g.h - lift);
    x += g.w;
  }
}

// Plays the intro. host = { draw(pixels, rgb, blank), wait(ms) -> Promise, skipped() -> bool,
// sample(bank, n) / stopSample(), music(seq) / stopMusic(), bank(n) }. lang 0 EN, 1 FR, 2 IT
// (MAIN forwards its /c<n>; [WF]).
export async function playIntro({ exe, dat, font, lang = 0, host }) {
  const { events, captions } = introScript(exe);
  const movie = new Flic(dat);
  const px = movie.pixels; // INTRO's one back buffer [0x251CA0]: the deltas and the captions share it
  const rgb = new Uint8Array(768);
  let delay = 5, ev = 0;
  const runEvents = (frame) => {
    for (; ev < events.length && events[ev].frame === frame; ev++) {
      const { cmd, arg } = events[ev];
      if (cmd === "A") delay = arg >>> 0;
      else if (cmd === "E") host.bank?.(arg & 0xff);
      else if (cmd === "S") { if (arg) host.sample?.(arg & 0xff); else host.stopSample?.(); }
      else if (cmd === "T") { if ((arg & 0xffff) === 0) px.fill(0, 180 * 320, 190 * 320); else { const t = captions[arg & 0xffff]?.[lang] ?? ""; if (t) drawCaption(px, font, t); } }
      else if (cmd === "M") host.music?.((arg << 24) >> 24);
      else if (cmd === "X") host.stopMusic?.();
    }
  };
  runEvents(0);
  for (let f = 1; f <= movie.count; f++) {
    runEvents(f);
    const frame = movie.frames[f - 1];
    movie.decode(frame);
    const palette = frame.chunks.some((c) => c.type === 4);
    for (let i = 0; i < 256; i++) for (let c = 0; c < 3; c++) { const v = movie.colors[i * 4 + c] & 63; rgb[i * 3 + c] = (v << 2) | (v >> 4); }
    host.draw(px, rgb, palette, f); // blank = refresh off until after the wait (UNKNOWN_INTRO_BLANK)
    // Delay in BIOS-tick steps: the first clock step at which elapsed >= delay.
    await host.wait(Math.max(1, Math.ceil(delay / TICK_CS)) * TICK_CS * 10); // phase of the clock ignored
    if (palette) host.draw(px, rgb, false); // 0x24C50E refresh on
    if (host.skipped()) break;
  }
  host.stopSample?.();
  host.stopMusic?.();
}
