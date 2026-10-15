import { Mem as PedMem, los1E4EE0, los1E50F0 } from "./peds.js";
// Pedestrian context for the shot tests (as ai.js / step.js runPeds).
const pedsCtx = (m, ctx) => ({ ...ctx.peds, map: ctx.mapFor(m.level.u16(113960)), data: { g: m.g, build: m.build, u8: (a) => m.u8(a) } });
// Port of MAIN 0x1E1110 (mission-loop call at 0x1C42FC), drafted by a subagent
// ([WF] tags), integrated by the main session; data-region effects on exercised
// paths [PROVEN] by tools/replay-segment.js (ledger).
// [WF] DRAFT port of MAIN 0x1E1110 (mission-loop call at 0x1C42FC): panel/HUD
// update, with every callee in its closure (39 functions, NOTES.md).
// Only data-region effects (0x204030..0x234662) are reproduced; pixels written
// to the heap screen buffers [0x209398]/[0x2093A4] are not modelled.
// Every rule cites the disassembly address it comes from. Branches that are
// not ported throw an Error naming the first address.
//
// Heap inputs (ctx, from src/engine/sim/step.js context()):
//   ctx.anim.start(id)  HSTA-0.ANI copy at [0x209378] ([PROVEN] ledger)
//   ctx.fra             HFRA-0.ANI copy at [0x209368] ([PROVEN] ledger)
//   ctx.ele             HELE-0.ANI copy at [0x209370] ([PROVEN] ledger)
//   ctx.sounds          SOUND-0.TAB copy at [0x209380] ([PROVEN] ledger)
//   ctx.exe             MAIN.EXE code bytes (jump tables, isqrt seed table)

// DATA_START = g.x204030
// DATA_END = g.x234662
// PED0 = g.x220140 // [WF] MAIN 0x1E11CE
const PED_SIZE = 0x5c; // [WF] MAIN 0x1E11CB
// THING = g.x22013e // [WF] MAIN 0x1EE07E
// Player record stride: m.build.player.stride (base 1047, [WF] MAIN 0x1E1114..0x1E1132: ((p*33)*4 - p)*8 - p; DD 0x42D).

const s8 = (v) => (v << 24) >> 24;
const s16 = (v) => (v << 16) >> 16;

function unported(address, what) {
  throw new Error(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
}
function u32(m, a) {
  return m.view.getUint32(m.offset(a, 4), true);
}
function setU32(m, a, v) {
  m.view.setUint32(m.offset(a, 4), v >>> 0, true);
}
// Watcom IDIV: truncates toward zero; #DE on zero.
function idiv(a, b, at) {
  if ((b | 0) === 0) unported(at, "divide by zero");
  return Math.trunc((a | 0) / (b | 0)) | 0;
}
// Jump-table entry read from the user's MAIN.EXE.
function jumpTarget(ctx, table, index) {
  return (ctx.exe.u16(table + index * 4) | (ctx.exe.u16(table + index * 4 + 2) << 16)) >>> 0;
}

// Drawing primitives write through [0x209398] / [0x2093A4] (heap screen
// buffers, 4 planes of 0x7D00 bytes: [WF] MAIN 0x200396..0x20041A). They are
// not modelled; a buffer overlapping the data region would make them data
// effects, so that case throws.
function checkScreens(m) {
  for (const p of [m.g.x209398, m.g.x2093a4]) {
    const base = u32(m, p);
    if (base < m.g.x234662 && base + 0x1f400 > m.g.x204030) unported(0x20035f, `screen buffer [0x${p.toString(16)}] in data region`);
  }
}

// [WF] MAIN 0x1CF3A0(x, y, w, h): clip rectangle ([WF] MAIN 0x1CF3A4..0x1CF3BF).
function clip(m, a, b, c, d) {
  setU32(m, m.g.x2093b0, a);
  setU32(m, m.g.x2093b4, b);
  setU32(m, m.g.x2093b8, c);
  setU32(m, m.g.x2093bc, d);
}

// [WF] MAIN 0x1EC810(id, volume): sound queue ([WF] MAIN 0x1EC810..0x1EC85F).
function sound(m, ctx, id, vol) {
  if (id * 32 + 0x1f > ctx.sounds.length) unported(0x1ec826, `sound ${id} outside SOUND-0.TAB`);
  if (!ctx.sounds[id * 32 + 0x1e]) return; // [WF] MAIN 0x1EC826
  const a = m.g.x215c1c + id * 2;
  if (m.u8(a) && !(vol > m.u8(a + 1))) return; // [WF] MAIN 0x1EC82F..0x1EC83E (JBE)
  m.setU8(a + 1, vol & 0xff); // [WF] MAIN 0x1EC842 / 0x1EC852
  m.setU8(a, 1); // [WF] MAIN 0x1EC848 / 0x1EC858
}

// [WF] MAIN 0x1D1200(x0, y0, x1, y1): dirty cells (same routine as src/engine/sim/sprites.js).
function dirty(m, a1, a2, a3, a4) {
  const div = (v, n) => Math.trunc(v / n); // Watcom signed division (SAR/SHL/SBB/SAR)
  let c0 = s16(div(s16(a1) - 0x80, 32));
  let c1 = s16(div(s16(a3) - 0x80, 32));
  let r0 = s16(div(s16(a2), 16));
  let r1 = s16(div(s16(a4), 16));
  if (r1 < 0 || r0 >= 0x19 || c0 >= 0x10 || c1 < 0) return;
  if (r0 < 0) r0 = 0;
  if (r1 >= 0x19) r1 = 0x18;
  if (c0 < 0) c0 = 0;
  if (c1 >= 0x10) c1 = 0xf;
  for (let c = c0; c <= c1; c++)
    for (let r = r0; r <= r1; r++) m.setU8(m.g.x211b5c + r * 16 + c, 3); // [WF] MAIN 0x1D12D1
}

let FRA, ELE, fv, ev;
function bind(ctx) {
  if (FRA === ctx.fra && ELE === ctx.ele) return;
  FRA = ctx.fra;
  ELE = ctx.ele;
  fv = new DataView(FRA.buffer, FRA.byteOffset, FRA.byteLength);
  ev = new DataView(ELE.buffer, ELE.byteOffset, ELE.byteLength);
}
function fraCheck(frame, at) {
  if (frame * 8 + 8 > FRA.length) unported(at, `FRA[${frame}] outside HFRA-0.ANI`);
}
function eleCheck(e, at) {
  if (e + 10 > ELE.length) unported(at, `HELE offset ${e} outside HELE-0.ANI`);
}

// ---------------------------------------------------------------- 0x1D1CE0
// Agent markers in the world view (base, sel as u16): agent frame words
// [WF] MAIN 0x207F28+2k and dirty cells. Blits (0x200F22) are not modelled.
function agentMarkers(m, ctx, base, sel) {
  const vx = (m.u16(m.g.x218030) << 7) & 0xffff; // [WF] MAIN 0x1D1CE7..0x1D1CF0 (low 16 bits used)
  const vy = (m.u16(m.g.x218032) << 7) & 0xffff; // [WF] MAIN 0x1D1CF4..0x1D1CFA
  const sx = [0, 0, 0, 0], sy = [0, 0, 0, 0];
  const shown = (ped) => (m.u8(ped + 0x1d) & 4) && !(m.u8(ped + 0xb) & 1); // [WF] MAIN 0x1D1D26 / 0x1D1D2C
  for (let i = 0; i < 4; i++) { // [WF] MAIN 0x1D1D03..0x1D1D84
    const ped = m.g.x220140 + (base + i) * PED_SIZE;
    if (!shown(ped)) continue;
    const ax = s16(m.u16(ped + 4) - vx); // [WF] MAIN 0x1D1D36..0x1D1D46 (CWDE)
    const ay = s16(m.u16(ped + 6) - vy); // [WF] MAIN 0x1D1D40..0x1D1D47
    sx[i] = s16(((ax - ay) >> 3) + 0x80); // [WF] MAIN 0x1D1D4C..0x1D1D6A
    sy[i] = s16(((Math.trunc((ax + ay) / 2) - m.i16(ped + 8)) >> 3) - 0x10); // [WF] MAIN 0x1D1D4E..0x1D1D7A
  }
  for (let i = 0; i < 4; i++) { // [WF] MAIN 0x1D1D90..0x1D1F23
    const ped = m.g.x220140 + (base + i) * PED_SIZE;
    if (!shown(ped)) continue; // [WF] MAIN 0x1D1DA7 / 0x1D1DB1
    const w = m.g.x207f28 + 2 * i;
    if (m.u16(w) === 0) m.setU16(w, ctx.anim.start(0x79f + i)); // [WF] MAIN 0x1D1DBD..0x1D1DD5: [[0x209378] + 2i + 0xF3E]
    const frame = m.u16(w); // [WF] MAIN 0x1D1DEA (frame pointer ESI from this value)
    fraCheck(frame, 0x1d1df7);
    if (i === sel) { // [WF] MAIN 0x1D1E07 (sel is u16; 0xFFFF never matches)
      if (!(m.u8(m.g.x214b76) & 3)) m.setU16(w, fv.getUint16(frame * 8 + 6, true)); // [WF] MAIN 0x1D1E0B..0x1D1E28
    } else m.setU16(w, ctx.anim.start(0x79f + i)); // [WF] MAIN 0x1D1E1A..0x1D1E28
    const fw = FRA[frame * 8 + 2], fh = FRA[frame * 8 + 3];
    let minX = 0xff, minY = 0xff; // [WF] MAIN 0x1D1E3B / 0x1D1E52
    let e = fv.getUint16(frame * 8, true) * 10; // [WF] MAIN 0x1D1E2F..0x1D1E50
    while (e > 0) { // [WF] MAIN 0x1D1E56 / 0x1D1F0E: JBE / JA against [0x209370]
      eleCheck(e, 0x1d1e66);
      if (ev.getUint16(e, true) !== 0) { // [WF] MAIN 0x1D1E60..0x1D1E6D: sprite + [0x209344] > [0x209344]
        const ex = ev.getInt16(e + 2, true), ey = ev.getInt16(e + 4, true);
        if (s16(minX) > ex) minX = ex; // [WF] MAIN 0x1D1E73 CMP DI,CX; JLE
        if (ey < s16(minY)) minY = ey; // [WF] MAIN 0x1D1E82 CMP DX,CX; JGE
        // [WF] MAIN 0x1D1EB2: blit 0x200F22 (not modelled)
      }
      // [WF] MAIN 0x1D1EBA..0x1D1EED: dirty rect per element with the running minima
      const x0 = s16(sx[i] + minX), y0 = s16(sy[i] + minY);
      dirty(m, x0, y0, s16(x0 + fw), s16(y0 + fh));
      e = ev.getUint16(e + 8, true) * 10; // [WF] MAIN 0x1D1EF2..0x1D1F09
    }
  }
}

// ---------------------------------------------------------------- 0x1E24D0
// Button list animation: records of 0x12 bytes until word -0x63.
function animateButtons(m, ctx, list) {
  for (let r = list; m.i16(r) !== -0x63; r += 0x12) { // [WF] MAIN 0x1E24D6 / 0x1E2560
    if (!m.u8(r + 0xa)) continue; // [WF] MAIN 0x1E24E1
    m.setU8(r + 0xa, (m.u8(r + 0xa) - 1) & 0xff); // [WF] MAIN 0x1E24EB
    const state = m.u16(r);
    let add = 0; // [WF] MAIN 0x1E24F1
    if (state <= 4) { // [WF] MAIN 0x1E24F3 JA
      const t = jumpTarget(ctx, 0x1e24b0, state); // [WF] MAIN 0x1E24FE
      if (t === 0x1e2519) add = 0;
      else if (t === 0x1e2506) add = 1;
      else if (t === 0x1e250d) add = 2;
      else if (t === 0x1e2514) add = 3;
      else unported(0x1e24fe, `jump target 0x${t.toString(16)}`);
    }
    const id = (0xd4 + m.u16(r + 0x10) + add) & 0xffff; // [WF] MAIN 0x1E2519..0x1E2526
    if (id !== m.u16(r + 0xe)) { // [WF] MAIN 0x1E2528
      m.setU16(r + 0xc, ctx.anim.start(id)); // [WF] MAIN 0x1E252F..0x1E253C
      m.setU16(r + 0xe, id); // [WF] MAIN 0x1E2540
    }
    // [WF] MAIN 0x1D2080(frame +0x0C, x +2, y +4): frame sound, then blits 0x200F53 (not modelled)
    const frame = m.u16(r + 0xc);
    fraCheck(frame, 0x1d20a2);
    if (FRA[frame * 8 + 4]) sound(m, ctx, FRA[frame * 8 + 4], 0x7f); // [WF] MAIN 0x1D20A2..0x1D20B0
  }
}

// ---------------------------------------------------------------- 0x1E2E60
// Agent panel: blink bits, dead-agent latch, three bars, health, weapon bars.
// Its blits (0x1F679B, 0x1F5E5D) and the agent sprite draw 0x1D21F0 (which
// stores [0x209344] back unchanged: 0x1D21F4/0x1D22C3/0x1D22F5/0x1D2322) are
// not modelled.
function agentPanel(m) {
  clip(m, 0, 0, 0x80, 0x190); // [WF] MAIN 0x1E2E67..0x1E2E75
  const blink = (m.u8(m.g.x214b76) + 1) & 0xff; // [WF] MAIN 0x1E2E7A..0x1E2E83
  m.setU8(m.g.x214b76, blink); // [WF] MAIN 0x1E2E87
  for (let c = 0; c < 8; c++) m.setU8(m.g.x2123c4 + c, Math.trunc(blink / (c + 1)) & 1); // [WF] MAIN 0x1E2E8D..0x1E2EB2
  const bar = (v) => Math.trunc((v * 55) / 255); // [WF] MAIN 0x1E2F40..0x1E2F61: (v*8-v)*8-v = 55v; IDIV 0xFF
  for (let di = 0; di < 4; di++) { // [WF] MAIN 0x1E2EB4 / 0x1E364E..0x1E3653
    const o = m.i16(m.g.x214b46) * m.build.player.stride;
    // BUILD: stride
    const ped = m.g.x220140 + (m.u8((m.g.x2124cc + 0xb5) + o) + di) * PED_SIZE; // [WF] MAIN 0x1E2ED6..0x1E2EED
    if (!(m.u8(ped + 0x1d) & 4)) continue; // [WF] MAIN 0x1E2EEF
    const t = m.g.x211f78 + di * 11; // [WF] MAIN 0x1E2EF9
    if (m.u8(ped + 0xb) & 1) { // [WF] MAIN 0x1E2EFC: dead
      const latch = m.u8(t + 10); // [WF] MAIN 0x1E2F02
      if (latch === 0) {
        m.setU8(m.g.x20914c + 18 * di, 1); // [WF] MAIN 0x1E2F19: agent button countdown
        m.setU8(t + 10, 1); // [WF] MAIN 0x1E2F20
      } else if (latch === 1) m.setU8(t + 10, 2); // [WF] MAIN 0x1E2F34
    } else {
      // three bar triples: (lo, mid, hi) bytes of the ped -> table bytes
      for (const [src, dst] of [[0x47, 0], [0x4f, 6], [0x4b, 3]]) { // [WF] MAIN 0x1E2F40, 0x1E313D, 0x1E3347
        const a = bar(m.u8(ped + src)), b = bar(m.u8(ped + src + 1)), c = bar(m.u8(ped + src + 2));
        if (m.u8(t + dst) === a && m.u8(t + dst + 1) === b && m.u8(t + dst + 2) === c) continue; // [WF] MAIN 0x1E2FAF..0x1E2FD4
        m.setU8(t + dst, a); // [WF] MAIN 0x1E3128 / 0x1E3332 / 0x1E353C
        m.setU8(t + dst + 1, b); // [WF] MAIN 0x1E312E / 0x1E3338 / 0x1E3542
        m.setU8(t + dst + 2, c); // [WF] MAIN 0x1E3137 / 0x1E3341 / 0x1E354B
      }
      const h = Math.trunc((m.i16(ped + 0x14) * 36) / 16); // [WF] MAIN 0x1E3551..0x1E356F
      if (m.u8(t + 9) !== h && h > 0) m.setU8(t + 9, h & 0xff); // [WF] MAIN 0x1E3586 / 0x1E35D3 / 0x1E360B
    }
    // [WF] MAIN 0x1E3611..0x1E3646: 0x1D21F0(ped, frame, x, y) draws only
  }
  // weapon bars of the selected agent (no guard for sel = -1: 0x1E3679 MOVSX)
  const o = m.i16(m.g.x214b46) * m.build.player.stride;
  // BUILD: stride
  const ped = m.g.x220140 + (s8(m.u8((m.g.x2124cc + 0xb6) + o)) + m.u8((m.g.x2124cc + 0xb5) + o)) * PED_SIZE; // [WF] MAIN 0x1E3679..0x1E3690
  let w = m.u16(ped + 0x3a); // [WF] MAIN 0x1E3695
  for (let di = 0; w && di < 8; di++) { // [WF] MAIN 0x1E369B / 0x1E36A4 / 0x1E379D..0x1E37A5
    const wp = m.g.x22013e + w;
    const type = m.u8(wp + 0x19); // [WF] MAIN 0x1E36BB
    const max = m.u16(m.g.x20e76a + type * 2); // [WF] MAIN 0x1E36C5
    if (m.u8(m.g.x20e6ca + type)) { // [WF] MAIN 0x1E36CC / 0x1E36D8
      let v = idiv((m.i16(wp + 0x14) + 1) * 0x17, max + 1, 0x1e36ee); // [WF] MAIN 0x1E36E0..0x1E36EE
      if (v > 0x17) v = 0x17; // [WF] MAIN 0x1E36F2 JLE
      if (m.u8(m.g.x211fa6 + di) !== v) m.setU8(m.g.x211fa6 + di, v & 0xff); // [WF] MAIN 0x1E3709 / 0x1E3797
    }
    w = m.u16(wp + 0x1c); // [WF] MAIN 0x1E379E
  }
}

// [WF] MAIN 0x1EE060(ped, type): any item in the ped's +0x3A/+0x1C chain with +0x19 == type
function carries(m, ped, type) {
  for (let w = m.u16(ped + 0x3a); w; w = m.u16(m.g.x22013e + w + 0x1c)) // [WF] MAIN 0x1EE069 / 0x1EE096
    if (m.u8(m.g.x22013e + w + 0x19) === type) return true; // [WF] MAIN 0x1EE088..0x1EE08D
  return false;
}

// [WF] MAIN 0x203C7B(n): integer square root (Newton from a BSR-indexed seed table).
function isqrt(ctx, n) {
  n >>>= 0;
  if (n === 0) return 0; // [WF] MAIN 0x203C84
  const bit = 31 - Math.clz32(n); // [WF] MAIN 0x203C88 BSR
  let b = ctx.exe.u16(0x203cb1 + bit * 2); // [WF] MAIN 0x203C8B
  for (;;) {
    const q = Math.trunc(n / b) >>> 0; // [WF] MAIN 0x203C93..0x203C97 DIV (unsigned)
    if ((q | 0) >= (b | 0)) return b; // [WF] MAIN 0x203C99 JGE
    b = (b + q) >>> 1; // [WF] MAIN 0x203C9D..0x203C9F
  }
}
// [WF] MAIN 0x1CB540(x, y) = 0x203C7B(x*x + y*y) (32-bit IMUL/ADD)
const hypot = (ctx, x, y) => isqrt(ctx, (Math.imul(x, x) + Math.imul(y, y)) >>> 0);

// ---------------------------------------------------------------- 0x1CFEF0
// Scanner/minimap of the selected agent (ped, scale). The terrain and dot
// passes (0x1CFEF0..0x1D09C2) draw only (0x1F6428, 0x1F5D9C, 0x1F5F1E,
// [WF] MAIN 0x1CF600, 0x1CFC00); their only data read that matters is none. Data
// effects start at 0x1D09C5.
function minimap(m, ctx, ped, scale) {
  // [WF] MAIN 0x1CFF28 (0x80/scale), 0x1CFF66 (0x8000/2scale), 0x1CFFA0 (0x100/scale),
  // 0x1CFFAB/0x1CFFC5 (x/(0x100/scale)) divide unconditionally in the prologue
  if (scale === 0) unported(0x1cff28, "scale 0: divide by zero");
  if (Math.trunc(0x100 / scale) === 0) unported(0x1cffab, "scale > 0x100: divide by zero");
  // [WF] MAIN 0x1D0566/0x1D0972 read [0x214B60] for drawing only, before this store
  m.setU16(m.g.x214b60, 0xffff); // [WF] MAIN 0x1D09C5..0x1D09D0
  if (m.u8(m.g.x214b75) !== 0) return; // [WF] MAIN 0x1D09D7
  if (m.u8(m.g.x214b2c) !== 1) return; // [WF] MAIN 0x1D09DF
  for (let c = 0; c < 8; c++) { // [WF] MAIN 0x1D09EE / 0x1D0C6C..0x1D0C71
    const rec = m.g.x233e6a + 14 * c;
    if (u32(m, rec) !== 0) continue; // [WF] MAIN 0x1D09FC
    const kind = m.u16(rec + 4); // [WF] MAIN 0x1D0A09
    if (kind > 0x10) continue; // [WF] MAIN 0x1D0A10 JA
    const target = jumpTarget(ctx, 0x1cfea4, kind); // [WF] MAIN 0x1D0A1F
    if (target === 0x1d0c6c) continue;
    if (target === 0x1d0c77) return;
    if (target === 0x1d0a27) { // map-coordinate objective
      const ecx = m.u16(rec + 8) - m.i16(ped + 4); // [WF] MAIN 0x1D0A27..0x1D0A3B
      const ebp = idiv(0x100, scale, 0x1d0a53); // [WF] MAIN 0x1D0A3F..0x1D0A53
      const si = idiv(ecx, ebp, 0x1d0a5e) + 0x40; // [WF] MAIN 0x1D0A5E..0x1D0A6A
      const bx = idiv(m.u16(rec + 10) - m.i16(ped + 6), ebp, 0x1d0a80) + 0x40; // [WF] MAIN 0x1D0A6C..0x1D0A85
      m.setU16(m.g.x207f24, (m.u16(m.g.x207f24) + scale) & 0xffff); // [WF] MAIN 0x1D0A97..0x1D0AA2
      const r = (hypot(ctx, s16(0x40 - si), s16(0x40 - bx)) & 0xffff) + scale * 4; // [WF] MAIN 0x1D0A87..0x1D0AC3
      if (m.u16(m.g.x207f24) > r) { // [WF] MAIN 0x1D0AC8 JLE
        m.setU16(m.g.x207f24, 3); // [WF] MAIN 0x1D0ACC
        const inside = s16(si) >= 0 && s16(si) < 0x80 && s16(bx) >= 0 && s16(bx) < 0x80; // [WF] MAIN 0x1D0ADE..0x1D0AF4
        if (m.u8(m.g.x214b7b) !== 0 && !inside) sound(m, ctx, 0x11, 0x7f); // [WF] MAIN 0x1D0AD5 / 0x1D0AF6
      }
      return; // [WF] MAIN 0x1D0B02..0x1D0B73: 0x1CFC00 draws only
    }
    if (target === 0x1d0b74) { // thing objective
      const thing = m.g.x22013e + m.u16(rec + 6); // [WF] MAIN 0x1D0B74..0x1D0B8F
      const ecx = idiv(0x100, scale, 0x1d0bb5); // [WF] MAIN 0x1D0BA1..0x1D0BB5
      const bx = idiv(m.i16(thing + 4) - m.i16(ped + 4), ecx, 0x1d0bc0) + 0x40; // [WF] MAIN 0x1D0B95..0x1D0BC5
      const di = idiv(m.i16(thing + 6) - m.i16(ped + 6), ecx, 0x1d0bdd) + 0x40; // [WF] MAIN 0x1D0BC7..0x1D0BE2
      m.setU16(m.g.x207f24, (m.u16(m.g.x207f24) + scale) & 0xffff); // [WF] MAIN 0x1D0BF4..0x1D0BFF
      const r = (hypot(ctx, s16(0x40 - bx), s16(0x40 - di)) & 0xffff) + scale * 4; // [WF] MAIN 0x1D0BE4..0x1D0C20
      if (m.u16(m.g.x207f24) > r) { // [WF] MAIN 0x1D0C25 JLE
        m.setU16(m.g.x207f24, 0); // [WF] MAIN 0x1D0C30
        if (m.u8(m.g.x214b7b) !== 0) sound(m, ctx, 0x11, 0x7f); // [WF] MAIN 0x1D0C37 / 0x1D0C3F
      }
      return; // [WF] MAIN 0x1D0C47..0x1D0C6B: 0x1CFC00 draws only
    }
    unported(0x1d0a1f, `jump target 0x${target.toString(16)}`);
  }
}

// ---------------------------------------------------------------- 0x1E02B0
// (dst, src): src centred in 16 bytes, padded with spaces, no terminator.
function centre16(m, dst, src) {
  if (src < m.g.x204030 || src >= m.g.x234662) unported(0x1e02c2, `string 0x${src.toString(16)} outside the data region`);
  let len = 0;
  while (m.u8(src + len) !== 0) len++; // [WF] MAIN 0x1E02BD..0x1E02C6 REPNE SCASB
  const left = Math.trunc((0x10 - s16(len)) / 2); // [WF] MAIN 0x1E02C7..0x1E02D8
  const right = left + len; // [WF] MAIN 0x1E02DE
  let s = src;
  for (let i = 0; i < 0x10; i++) { // [WF] MAIN 0x1E02F0..0x1E030A
    if (i < s16(left) || i >= s16(right)) m.setU8(dst + i, 0x20); // [WF] MAIN 0x1E02FA
    else m.setU8(dst + i, m.u8(s++)); // [WF] MAIN 0x1E02FF..0x1E0302
  }
}

// ---------------------------------------------------------------- 0x1E0B70
// Cursor shape: [0x209354] = [0x209338] + 6*SI; item-name text at 0x2145B4.
function cursorShape(m, ctx) {
  let si = 1; // [WF] MAIN 0x1E0B76
  m.setU8(m.g.x20932f, 0); // [WF] MAIN 0x1E0B7B
  if (m.u16(m.g.x2093c0) >= 0x80) { // [WF] MAIN 0x1E0B81 JC
    const o = m.i16(m.g.x214b46) * m.build.player.stride;
    // BUILD: stride
    const ped = m.g.x220140 + (m.u8((m.g.x2124cc + 0xb5) + o) + s8(m.u8((m.g.x2124cc + 0xb6) + o))) * PED_SIZE; // [WF] MAIN 0x1E0B90..0x1E0BCC
    si = 2; // [WF] MAIN 0x1E0BDB
    const h44 = m.u16(m.g.x214b44); // [WF] MAIN 0x1E0BD5
    let other = false; // [WF] MAIN 0x1E0C4C reached?
    if (h44 === 0) other = true; // [WF] MAIN 0x1E0BE2
    else if (((Math.trunc(h44 / PED_SIZE) >>> 3) | 0) === m.i16(m.g.x214b46)) other = true; // [WF] MAIN 0x1E0BE7..0x1E0BFE
    else if (m.u8(m.g.x22013e + h44 + 0xb) & 1) other = true; // [WF] MAIN 0x1E0C00
    else if (m.u16(ped + 0x44) === 0) si = 5; // [WF] MAIN 0x1E0C06..0x1E0C0D -> 0x1E0C42
    else { // [STATIC] MAIN 0x1E0C0F..0x1E0C3D: shot test from the agent to the hovered pedestrian
      const range = m.i16(m.g.x20e6f2 + 2 * m.u8(m.g.x22013e + m.u16(ped + 0x44) + 0x19)); // weapon +0x19 -> range table 0x20E6F2
      si = los1E4EE0(new PedMem(m.level), pedsCtx(m, ctx), ped, m.g.x22013e + h44, range) !== 0 ? 6 : 5; // [STATIC] MAIN 0x1E0C2C..0x1E0C42
    }
    if (other) {
      const h42 = m.u16(m.g.x214b42); // [WF] MAIN 0x1E0C4C
      if (h42 !== 0) { // [WF] MAIN 0x1E0C56
        if (!(m.u8(m.g.x22013e + h42 + 0xb) & 1)) { // [WF] MAIN 0x1E0C62 (set: keep SI = 2)
          if (m.u16(ped + 0x44) === 0) si = 5; // [WF] MAIN 0x1E0C68..0x1E0C6F
          else { // [STATIC] MAIN 0x1E0C71..0x1E0C9C: shot test from the agent to the hovered vehicle
            const range = m.i16(m.g.x20e6f2 + 2 * m.u8(m.g.x22013e + m.u16(ped + 0x44) + 0x19));
            si = los1E50F0(new PedMem(m.level), pedsCtx(m, ctx), ped, m.g.x22013e + h42, range) !== 0 ? 6 : 5; // [STATIC] MAIN 0x1E0C8B..0x1E0C9C
          }
        }
      } else if (m.u16(m.g.x214b4a) !== 0) si = 4; // [WF] MAIN 0x1E0C9E..0x1E0CA9 (0x1EE0A0 count: drawing only)
    }
  }
  const index = (si - 1) & 0xffff; // [WF] MAIN 0x1E0CB8..0x1E0CBB
  if (index > 5) return; // [WF] MAIN 0x1E0CBD JA 0x1E10FE
  const target = jumpTarget(ctx, 0x1e0b08, index); // [WF] MAIN 0x1E0CCC
  if (target === 0x1e10fe) return;
  if (target === 0x1e0cd4 || target === 0x1e10e0) { // [WF] MAIN 0x1E0CD4..0x1E0CEC / 0x1E10E0..0x1E10F8
    setU32(m, m.g.x209354, u32(m, m.g.x209338) + si * 6);
    return;
  }
  if (target === 0x1e0cf6) { // hovered item (type 4 thing at [0x214B4A])
    m.setU8(m.g.x20932f, 1); // [WF] MAIN 0x1E0D07
    const item = m.g.x22013e + m.u16(m.g.x214b4a); // [WF] MAIN 0x1E0D00..0x1E0D0D
    // [WF] MAIN 0x1E0D13..0x1E1086: icon and bar drawing (0x1D2140, 0x1F6428); the
    // type-0x0B case (0x1E0F41) also calls 0x1E02B0 with the same arguments
    // as below, which leaves the same bytes.
    const type = m.u8(item + 0x19); // [WF] MAIN 0x1E1089
    const lang = m.u8(m.g.x20e53d); // [WF] MAIN 0x1E109C
    const str = u32(m, m.g.x208b40 + lang * 4 + (type - 1) * 12); // [WF] MAIN 0x1E108E..0x1E10A9
    centre16(m, m.g.x2145b4, str); // [WF] MAIN 0x1E10B0..0x1E10B6
    setU32(m, m.g.x209354, u32(m, m.g.x209338) + si * 6); // [WF] MAIN 0x1E10BB..0x1E10D6
    return;
  }
  unported(0x1e0ccc, `jump target 0x${target.toString(16)}`);
}

// ---------------------------------------------------------------- 0x1E1110
export function run1E1110(m, ctx) {
  bind(ctx);
  checkScreens(m);
  const o = m.i16(m.g.x214b46) * m.build.player.stride; // [WF] MAIN 0x1E1114..0x1E1132
  // BUILD: stride
  const sel = s8(m.u8((m.g.x2124cc + 0xb6) + o)) & 0xffff; // [WF] MAIN 0x1E1134..0x1E113C
  // BUILD: stride
  agentMarkers(m, ctx, m.u8((m.g.x2124cc + 0xb5) + o), sel); // [WF] MAIN 0x1E1151
  // [WF] MAIN 0x1E1159: 0x20035F copies screen buffer [0x2093A4] -> [0x209398] (heap)
  animateButtons(m, ctx, m.g.x209142); // [WF] MAIN 0x1E115E
  animateButtons(m, ctx, m.g.x209286); // [WF] MAIN 0x1E116B
  animateButtons(m, ctx, m.g.x2091c0); // [WF] MAIN 0x1E1178
  agentPanel(m); // [WF] MAIN 0x1E1185
  clip(m, 0, 0x110, 0x80, 0x80); // [WF] MAIN 0x1E118A..0x1E119B
  // [WF] MAIN 0x1E11A0..0x1E125E: scanner if any of agents base..base+3 carries type 10
  const o2 = m.i16(m.g.x214b46) * m.build.player.stride;
  // BUILD: stride
  const base = m.u8((m.g.x2124cc + 0xb5) + o2);
  let found = false;
  for (let i = base; i < base + 4; i++) { // [WF] MAIN 0x1E120E..0x1E1246 (bound re-read each pass; nothing writes it)
    if (carries(m, m.g.x220140 + i * PED_SIZE, 0xa)) { found = true; break; } // [WF] MAIN 0x1E11DF..0x1E11ED
  }
  if (found) {
    m.setU8(m.g.x20932e, 1); // [WF] MAIN 0x1E11EF
    if (m.u16(m.g.x209328) === 8) m.setU16(m.g.x209328, 4); // [WF] MAIN 0x1E11F6..0x1E1200
  } else {
    m.setU8(m.g.x20932e, 0); // [WF] MAIN 0x1E124F
    m.setU16(m.g.x209328, 8); // [WF] MAIN 0x1E1255
  }
  const o3 = m.i16(m.g.x214b46) * m.build.player.stride;
  // BUILD: stride
  const s = s8(m.u8((m.g.x2124cc + 0xb6) + o3)); // [WF] MAIN 0x1E127E
  // BUILD: stride
  if (s >= 0) minimap(m, ctx, m.g.x220140 + (s + m.u8((m.g.x2124cc + 0xb5) + o3)) * PED_SIZE, m.u16(m.g.x209328)); // [WF] MAIN 0x1E1284..0x1E12AC
  clip(m, 0, 0, 0x280, 0x190); // [WF] MAIN 0x1E12B4..0x1E12C2
  // [WF] MAIN 0x1E12D8: 0x1F5D9C draws only
  cursorShape(m, ctx); // [WF] MAIN 0x1E12E0
  if (m.build.id === "dd") {
    // [WF] DD 0x1E40F4..0x1E41A2: panel message countdown word [0x20CBA8], kind word [0x20CBAA]
    const n = m.u16(m.dg.d20cba8);
    if (n === 0) m.setU16(m.dg.d20cbaa, 0); // [WF] DD 0x1E40F4..0x1E40FE / 0x1E41A2
    else {
      const kind = m.u16(m.dg.d20cbaa); // [WF] DD 0x1E4104..0x1E411C
      if (kind === 1 || kind === 2) throw new Error(`unported path at DD 0x${(kind === 1 ? 0x1e411e : 0x1e4169).toString(16).toUpperCase()} (panel message ${kind} into 0x2145B4)`);
      m.setU16(m.dg.d20cba8, (n - 1) & 0xffff); // [WF] DD 0x1E418D
    }
  }
  // [WF] MAIN 0x1E12E5: 0x1E0540 draws text only (0x2036CB); DD 0x1E4194 / 0x1E41A9 (0x1E3380)
}
