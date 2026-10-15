// Port of MAIN 0x1D12F0 (call at 0x1C42A5): data-region effects of the screen
// refresh (dirty table, redraw flag, cursor state). Drafted by a subagent ([WF]
// tags), integrated by the main session; exercised paths [PROVEN] by
// tools/replay-segment.js. Pixels go to ctx.screen hooks (not modelled here).
// [WF] Draft port of MAIN 0x1D12F0 (mission-loop call at 0x1C42A5): screen
// refresh + mouse cursor. Subagent draft, not integrated.
//
// Only the data-region effects (0x204030..0x234662) are ported. Pixels go to
// the heap back buffer [0x209398], to the save-under buffers at 0x190B90
// (object 3) and 0x200BA4 (object 1), and to VGA memory [0x20939C] through
// the sequencer/graphics ports 0x3C4/0x3CE; none of those lie in the data
// region, so they are not modelled. Each of those points calls an optional
// ctx.screen hook (no-op when absent) so a renderer can plug in.
//
// Data-region effects:
//   0x211B5C + 16*row + col  dirty cells: cursor box marked 3 (0x1D1200), then
//                            every cell with a signed value > 0 is decremented
//                            once (0x2007C7, VGA mode bit 2 of [0x218135]),
//                            unless the full-redraw flag 0x214B7F was set.
//   0x214B7F                 full-redraw flag, cleared when set (0x1D1380).
//   0x20909C  u16            cursor-busy flag: 1 (0x1F5694), then 0 (0x1F570F).
//   0x211F70  u32            = [0x209398] (0x1F56A2)               [excluded]
//   0x20908C/0x209090 u16    cursor draw x/y (0x1F5353)             [excluded]
//   0x209094  u16            = 0x10 (0x1F5683)
//
// Cursor size: [0x209354] points at a 6-byte record of the HPOINTER.TAB copy
// [0x209338]..[0x20933C] (file table 0x208E40: "data/hpointer.tab"); +4 = width,
// +5 = height. Supplied as ctx.pointerTab (HPOINTER.TAB bytes, src/engine/assets.js).

const s16 = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;
const s8 = (v) => (v << 24) >> 24;

const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);

// [WF] MAIN 0x1D1200(x0, y0, x1, y1): mark dirty cells (16 cols x 25 rows).
function markDirty(m, x0, y0, x1, y1) {
  const div = (v, n) => Math.trunc(v / n); // [WF] MAIN SAR/SHL/SBB/SAR = signed division toward 0
  let c0 = s16(div(s16(x0) - 0x80, 32)); // [WF] MAIN 0x1D120F..0x1D1222
  let c1 = s16(div(s16(x1) - 0x80, 32)); // [WF] MAIN 0x1D1225..0x1D123C
  let r0 = s16(div(s16(y0), 16)); // [WF] MAIN 0x1D123F..0x1D1250
  let r1 = s16(div(s16(y1), 16)); // [WF] MAIN 0x1D1253..0x1D1262
  if (r1 < 0 || r0 >= 0x19 || c0 >= 0x10 || c1 < 0) return; // [WF] MAIN 0x1D1267..0x1D128A
  if (r0 < 0) r0 = 0; // [WF] MAIN 0x1D128C
  if (r1 >= 0x19) r1 = 0x18; // [WF] MAIN 0x1D1293
  if (c0 < 0) c0 = 0; // [WF] MAIN 0x1D129E
  if (c1 >= 0x10) c1 = 0xf; // [WF] MAIN 0x1D12A5
  for (let c = c0; c <= c1; c++) // [WF] MAIN 0x1D12BB / 0x1D12E3
    for (let r = r0; r <= r1; r++) m.setU8(m.g.x211b5c + r * 16 + c, 3); // [WF] MAIN 0x1D12D1
}

// [WF] MAIN 0x1F5353: save the background under the cursor. Data-region part:
// cursor draw position 0x20908C/0x209090 and 0x209094 = 0x10. The copy itself
// goes to 0x190B90 (object 3) from [0x211F70] (heap) or VGA latches (mode 2).
function saveUnder(m, ctx) {
  const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
  m.setU16(m.g.x20908c, mx); // [WF] MAIN 0x1F535F
  m.setU16(m.g.x209090, my); // [WF] MAIN 0x1F536B
  const mode = m.u8(m.g.x218135); // [WF] MAIN 0x1F5371 (MOVZX AX, byte)
  if (mode === 1) {
    // [WF] MAIN 0x1F53FB..0x1F540D: raw position; 0x1F5413..0x1F5493 copy (pixels only)
    m.setU16(m.g.x20908c, mx);
    m.setU16(m.g.x209090, my);
  } else if (mode === 2) {
    // [WF] MAIN 0x1F53C4..0x1F53E8
    let x = s16(mx - 0x10);
    if (x < 0) x = s16(x + 0x280); // [WF] MAIN CMP AX,0; JGE; ADD AX,0x280
    m.setU16(m.g.x20908c, u16(x));
    m.setU16(m.g.x209090, u16(my - 0x10));
  } else {
    // [WF] MAIN 0x1F5385..0x1F53B1
    let x = s16(s16(mx - 0x10) - 0x10);
    if (x < 0) x = s16(x + 0x280);
    m.setU16(m.g.x20908c, u16(x));
    m.setU16(m.g.x209090, u16(s16(my - 0x10) - 0x10));
  }
  // [WF] MAIN 0x1F5498..0x1F567B: plane copies to 0x190B90 (OUT 0x3CE in mode 2), pixels only.
  ctx.screen?.saveUnder?.(m.u16(m.g.x20908c), m.u16(m.g.x209090), mode);
  m.setU16(m.g.x209094, 0x10); // [WF] MAIN 0x1F5683
}

// [WF] MAIN 0x1F568E: hide-and-draw cursor.
function cursorOn(m, ctx) {
  m.setU16(m.g.x20909c, 1); // [WF] MAIN 0x1F5694
  setU32(m, m.g.x211f70, u32(m, m.g.x209398)); // [WF] MAIN 0x1F569D..0x1F56A2
  saveUnder(m, ctx); // [WF] MAIN 0x1F56A7
  // [WF] MAIN 0x1F56AC..0x1F56FA: draw [0x209354] at (0x20908C, 0x209090) into the back
  // buffer via 0x200FB0 (mode 1) or 0x200F22 -> 0x20195B (otherwise). Both write
  // only through EDI = [0x209398] (heap); the 0x20195B jump-table blitters read
  // table 0x20EF90 and have no CALL/OUT/absolute writes ([WF] linear scan
  // [WF] MAIN 0x201A06..0x2033B4).
  ctx.screen?.drawCursor?.(u32(m, m.g.x209354), m.i16(m.g.x20908c), m.i16(m.g.x209090), m.u8(m.g.x218135));
}

// [WF] MAIN 0x2007C7(rowAddr, row): copy the dirty 4-byte columns of one 16-pixel
// strip from the back buffer to VGA (4 planes, OUT 0x3C4), decrementing each
// cell with signed value > 0 in the plane-3 pass (0x200AAE..0x200AB7).
function copyStrip(m, ctx, rowAddr, row) {
  if (!(m.u8(m.g.x218135) & 2)) return; // [WF] MAIN 0x2007D0; bit-4 / bit-1 branches (0x200B88..0x200B9A) are empty
  ctx.screen?.copyStrip?.(row, m.slice(rowAddr, 16).slice());
  for (let c = 0; c < 16; c++) {
    const v = m.u8(rowAddr + c);
    if (s8(v) > 0) m.setU8(rowAddr + c, (v - 1) & 0xff); // [WF] MAIN CMP byte [EBX],0; JLE / DEC byte [EBX]
  }
}

// [WF] MAIN 0x1D12F0 (call 0x1C42A5): data-region effects only.
export function run1D12F0(m, ctx = {}) {
  // ---- 0x1D12F2..0x1D133A: dirty box around the cursor ----
  const rec = u32(m, m.g.x209354); // [WF] MAIN 0x1D12F2
  const tabStart = u32(m, m.g.x209338), tabEnd = u32(m, m.g.x20933c);
  const tab = ctx.pointerTab;
  if (!tab) throw new Error("0x1D12F8: HPOINTER.TAB not available (ctx.pointerTab / SYND_CD)");
  const off = rec - tabStart;
  if (off < 0 || off + 6 > tabEnd - tabStart || off + 6 > tab.length)
    throw new Error(`0x1D12F8: cursor record 0x${rec.toString(16)} outside HPOINTER.TAB [0x${tabStart.toString(16)},0x${tabEnd.toString(16)})`);
  // Runtime record = file record after the load-time pass 0x1DBC90 ([STATIC]):
  // in video modes 2 and 4 it sets +5 = 0x20 (and relocates +0, unused here).
  // [PROVEN] live table: every height is 32 while the file says 33 (record 0: 0).
  const mode = m.u8(m.g.x218135);
  const w = tab[off + 4]; // [WF] MAIN [EBX+4]
  const h = mode === 2 || mode === 4 ? 0x20 : tab[off + 5]; // [WF] MAIN [EBX+5]
  const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
  const y1 = s16(s16(u16(h + my)) - 0x10); // [WF] MAIN MOVZX SI,[EBX+5]; ADD SI,[0x2093C2]; SUB ESI,0x10; MOVSX ESI,SI
  const x1 = s16(s16(u16(w + mx)) - 0x10); // [WF] MAIN 0x1D1304..0x1D131A
  const y0 = s16(my - 0x10); // [WF] MAIN 0x1D131E..0x1D1328
  const x0 = s16(mx - 0x10); // [WF] MAIN 0x1D132C..0x1D1336
  markDirty(m, x0, y0, x1, y1); // [WF] MAIN CALL 0x1D1200 at 0x1D133A
  // ---- 0x1D1342..0x1D1370: cursor ----
  if (mx >= 0x270) {
    // [WF] MAIN CMP word [0x2093C0],0x270; JC (unsigned)
    // [WF] MAIN 0x200D17(y): save leftmost 16 bytes x 4 planes of 17 lines from y of [0x209398] to 0x200BA4 (object 1); pixels only
    ctx.screen?.panelSave?.(s16(my));
    cursorOn(m, ctx); // [WF] MAIN 0x1D1360
    // [WF] MAIN 0x200CB4(y): restore those rows into the back buffer; pixels only
    ctx.screen?.panelRestore?.(s16(my));
  } else cursorOn(m, ctx); // [WF] MAIN 0x1D1370
  // ---- 0x1D1375..0x1D13B3: present ----
  if (m.u8(m.g.x214b7f) !== 0) {
    m.setU8(m.g.x214b7f, 0); // [WF] MAIN 0x1D1380
    // [WF] MAIN 0x200E5C -> 0x200E90 (mode bit 2: whole back buffer to VGA) / 0x200F21 (RET); pixels only
    ctx.screen?.fullRedraw?.(m.u8(m.g.x218135));
  } else {
    ctx.screen?.resetGc?.(); // [WF] MAIN 0x20020A: OUT 0x3CE (bit mask 0xFF, mode 0); no memory writes
    for (let row = 0; row < 0x19; row++) copyStrip(m, ctx, m.g.x211b5c + row * 16, row); // [WF] MAIN 0x1D1392..0x1D13B1
    // [WF] MAIN 0x200D7A: copy the leftmost 16 bytes (x 0..63, 4 planes) of all 400 lines to VGA (mode bit 2); pixels only
    ctx.screen?.copyPanel?.(m.u8(m.g.x218135));
  }
  m.setU16(m.g.x20909c, 0); // [WF] MAIN 0x1F5709 -> 0x1F570F
}
