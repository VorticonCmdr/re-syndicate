// MAIN 0x1D2330(x, y): set the view origin (clamped to the level's view
// bounds, low byte even, high byte cleared) and mark the whole view for
// redraw. DD 0x1D3B20 is the same code at its own addresses (m.g).
// Same body as view1D2330 in missionstart.js (not exported there); drafted
// from the disassembly, [WF] until replayed live.
const s16 = (v) => (v << 16) >> 16;
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);

export function view1D2330(m, ctx, x, y) {
  setU32(m, m.g.x214ae8, 0); // [WF] MAIN 0x1D233D; DD 0x1D3B2D
  setU32(m, m.g.x214ae4, 0); // [WF] MAIN 0x1D2343; DD 0x1D3B33
  let bx = s16(x), ax = s16(y); // word compares (CMP BX,DX / CMP AX,CX, signed JLE/JGE)
  if (bx > m.i16(m.g.x233e66)) bx = m.i16(m.g.x233e66); // [WF] MAIN 0x1D2349..0x1D2355
  if (ax > m.i16(m.g.x233e68)) ax = m.i16(m.g.x233e68); // [WF] MAIN 0x1D2357..0x1D2363
  if (bx < m.i16(m.g.x233e62)) bx = m.i16(m.g.x233e62); // [WF] MAIN 0x1D2365..0x1D2371
  if (ax < m.i16(m.g.x233e64)) ax = m.i16(m.g.x233e64); // [WF] MAIN 0x1D2373..0x1D237F
  m.setU16(m.g.x218030, bx & 0xfe); // [WF] MAIN 0x1D2381..0x1D238A (AND BL,0xFE; XOR BH,BH)
  m.setU16(m.g.x218032, ax & 0xfe); // [WF] MAIN 0x1D2384..0x1D2391 (AND AL,0xFE; XOR AH,AH)
  // [WF] MAIN 0x1D23A0..0x1D23D0: 25 calls 0x1FC872(vx + r, vy + r, 0x10, [0x214AE8], r) draw the
  // heap tile ring only (no data-region writes); modelled as the ctx.screen hook as in scroll.js.
  for (let r = 0; r < 0x19; r++)
    ctx.screen?.rowStrip?.(s16(m.u16(m.g.x218030) + r), s16(m.u16(m.g.x218032) + r), 0x10, u32(m, m.g.x214ae8), r);
  // [WF] MAIN 0x1D23D2 -> 0x1D11B0 (DD 0x1D2A60): every view cell dirty, then the redraw flag.
  for (let c = 0; c < 0x10; c++) for (let r = 0; r < 0x19; r++) m.setU8(m.g.x211b5c + r * 16 + c, 1); // [WF] MAIN 0x1D11C0..0x1D11ED
  m.setU8(m.g.x214b7f, 1); // [WF] MAIN 0x1D11EF
}
