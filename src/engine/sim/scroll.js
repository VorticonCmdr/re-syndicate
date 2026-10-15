// Port of MAIN 0x1D2430 (view scrolling at the screen edge; mission-loop calls
// at 0x1C42D0/0x1C42EA) and 0x200166 (palette upload, no data-region effect).
// Drafted by a subagent ([WF] tags), integrated by the main session; exercised
// paths [PROVEN] by tools/replay-segment.js (ledger).
// [WF] Draft port of MAIN 0x1D2430 (mission-loop calls at 0x1C42D0 and
// 0x1C42EA): edge scrolling. Subagent draft, not integrated.
//
// Data-region effects only (0x204030..0x234662):
//   0x218030 / 0x218032  s16  view position X / Y (stored as words)
//   0x214AE4             u32  ring row index of the tile back buffer, 0..0x18
//   0x214AE8             u32  ring column index, 0..0x0F
//   0x211B5C + 16r + c   u8   all 400 dirty cells = 1 (0x1D11B0)
//   0x214B7F             u8   full-redraw flag = 1 (0x1D11B0)
// Bounds (signed words): minX [0x233E62], minY [0x233E64], maxX [0x233E66],
// maxY [0x233E68]. Keyboard scroll flags [0x2122FC] (up), [0x2122FF] (left),
// [0x212304] (down), [0x212301] (right) override the cursor position.
//
// The strip renderers 0x1FC872 (16-wide row strip) and 0x1FC749 (25-high column
// strip) only write the heap tile buffer [0x2093A0] (4 planes, stride 0x7D00),
// the code-object table 0x1FCB00 (via 0x1FCB90 / 0x1FD77E) and their own stack
// arguments (dead stack); they are modelled as ctx.screen hooks.
// [WF] MAIN 0x1FC8C6 / 0x1FC79D: they draw only when [0x218135] & 2.

const s16 = (v) => (v << 16) >> 16;
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);

// VX = g.x218030, VY = g.x218032
// ROW = g.x214ae4, COL = g.x214ae8
// MIN_X = g.x233e62, MIN_Y = g.x233e64, MAX_X = g.x233e66, MAX_Y = g.x233e68

// [WF] MAIN 0x1D11B0: mark every dirty cell (16 cols x 25 rows) = 1, set full-redraw flag.
function markAll(m) {
  for (let c = 0; c < 0x10; c++) // [WF] MAIN 0x1D11E8..0x1D11ED
    for (let r = 0; r < 0x19; r++) m.setU8(m.g.x211b5c + r * 16 + c, 1); // [WF] MAIN 0x1D11DA
  m.setU8(m.g.x214b7f, 1); // [WF] MAIN 0x1D11EF
}

// Ring counters. Each returns the value the caller passes to the strip renderer.
// [WF] MAIN 0x1D258C..0x1D25B0 (and 0x1D28C6, 0x1D298F): row +1 with wrap 0x18 -> 0;
// the passed value is the old row (0x18 on wrap, else ([new]&0xFFFF)-1).
function rowInc(m) {
  const r = u32(m, m.g.x214ae4);
  if (r === 0x18) {
    setU32(m, m.g.x214ae4, 0);
    return 0x18;
  }
  setU32(m, m.g.x214ae4, r + 1);
  return ((r + 1) & 0xffff) - 1 & 0xffff;
}
// [WF] MAIN 0x1D2625..0x1D2638 (and 0x1D2772, 0x1D2829): row -1 with wrap 0 -> 0x18.
function rowDec(m) {
  const r = u32(m, m.g.x214ae4);
  setU32(m, m.g.x214ae4, r === 0 ? 0x18 : r - 1);
}
// [WF] MAIN 0x1D26AA..0x1D26C7 (and 0x1D2848, 0x1D29B9): col +1 with wrap 0xF -> 0;
// the passed value is the old column (low word).
function colInc(m) {
  const c = u32(m, m.g.x214ae8);
  if (c === 0xf) {
    setU32(m, m.g.x214ae8, 0);
    return 0xf;
  }
  setU32(m, m.g.x214ae8, c + 1);
  return c & 0xffff;
}
// [WF] MAIN 0x1D2714..0x1D2727 (and 0x1D2791, 0x1D28EF): col -1 with wrap 0 -> 0xF.
function colDec(m) {
  const c = u32(m, m.g.x214ae8);
  setU32(m, m.g.x214ae8, c === 0 ? 0xf : c - 1);
}

// Pixel-only strip renderers (see header).
function rowStrip(m, ctx, x, y, col, row) {
  ctx.screen?.rowStrip?.(s16(x), s16(y), 0x10, col, row); // [WF] MAIN CALL 0x1FC872
}
function colStrip(m, ctx, x, y, col, row) {
  ctx.screen?.colStrip?.(s16(x), s16(y), 0x19, col, row); // [WF] MAIN CALL 0x1FC749
}

// [WF] MAIN 0x1D2510(dir): dir bit mask 1 left, 2 right, 4 up, 8 down.
function scroll(m, ctx, dir) {
  const idx = (dir - 1) & 0xffff; // [WF] MAIN 0x1D2519 DEC AX
  if (idx > 9) return markAll(m); // [WF] MAIN 0x1D251B CMP AX,9; JA 0x1D2A3C
  const X = m.i16(m.g.x218030), Y = m.i16(m.g.x218032);
  const minX = m.i16(m.g.x233e62), minY = m.i16(m.g.x233e64), maxX = m.i16(m.g.x233e66), maxY = m.i16(m.g.x233e68);
  const cur = () => [m.i16(m.g.x218030), m.i16(m.g.x218032)];

  // Shared tails ---------------------------------------------------------
  // [WF] MAIN 0x1D2750: X -= 2 (up-left)
  const upLeft = () => {
    if (!(X > minX)) return markAll(m); // [WF] MAIN 0x1D2756 JLE 0x1D2A3C
    m.setU16(m.g.x218030, (X - 2) & 0xffff); // [WF] MAIN 0x1D2763..0x1D276C
    rowDec(m); // [WF] MAIN 0x1D2766..0x1D2785
    colDec(m); // [WF] MAIN 0x1D278B..0x1D27A4
    const [x, y] = cur();
    colStrip(m, ctx, x, y, u32(m, m.g.x214ae8), u32(m, m.g.x214ae4)); // [WF] MAIN 0x1D27AA..0x1D27CA
    rowStrip(m, ctx, x, y, u32(m, m.g.x214ae8), u32(m, m.g.x214ae4)); // [WF] MAIN 0x1D27D2..0x1D27F2
    markAll(m); // [WF] MAIN 0x1D27FA
  };
  // [WF] MAIN 0x1D2804: Y -= 2 (up-right)
  const upRight = () => {
    if (!(Y > minY)) return markAll(m); // [WF] MAIN 0x1D280A JLE 0x1D2A3C
    m.setU16(m.g.x218032, (Y - 2) & 0xffff); // [WF] MAIN 0x1D2817..0x1D2822
    rowDec(m); // [WF] MAIN 0x1D281C..0x1D283C
    const a = colInc(m); // [WF] MAIN 0x1D2842..0x1D2866 (BX)
    const [x, y] = cur();
    rowStrip(m, ctx, x, y, u32(m, m.g.x214ae8), u32(m, m.g.x214ae4)); // [WF] MAIN 0x1D286C..0x1D288B
    colStrip(m, ctx, x + 0xf, y - 0xf, a, u32(m, m.g.x214ae4)); // [WF] MAIN 0x1D2893..0x1D2A34
    markAll(m); // [WF] MAIN 0x1D2A3C
  };
  // [WF] MAIN 0x1D28A1: Y += 2 (down-left)
  const downLeft = () => {
    if (!(Y < maxY)) return markAll(m); // [WF] MAIN 0x1D28A7 JGE 0x1D2A3C
    m.setU16(m.g.x218032, (Y + 2) & 0xffff); // [WF] MAIN 0x1D28B4..0x1D28BF
    const a = rowInc(m); // [WF] MAIN 0x1D28B9..0x1D28E8
    colDec(m); // [WF] MAIN 0x1D28E9..0x1D2902
    const [x, y] = cur();
    rowStrip(m, ctx, x + 0x18, y + 0x18, u32(m, m.g.x214ae8), a); // [WF] MAIN 0x1D2908..0x1D2931
    colStrip(m, ctx, x, y, u32(m, m.g.x214ae8), u32(m, m.g.x214ae4)); // [WF] MAIN 0x1D2939..0x1D2959
    markAll(m); // [WF] MAIN 0x1D2961
  };
  // [WF] MAIN 0x1D296B: X += 2 (down-right)
  const downRight = () => {
    if (!(X < maxX)) return markAll(m); // [WF] MAIN 0x1D2971 JGE 0x1D2A3C
    m.setU16(m.g.x218030, (X + 2) & 0xffff); // [WF] MAIN 0x1D297E..0x1D2988
    const a = rowInc(m); // [WF] MAIN 0x1D2983..0x1D29B2
    const b = colInc(m); // [WF] MAIN 0x1D29B3..0x1D29D7 (BX)
    const [x, y] = cur();
    rowStrip(m, ctx, x + 0x18, y + 0x18, u32(m, m.g.x214ae8), a); // [WF] MAIN 0x1D29DD..0x1D2A06
    colStrip(m, ctx, x + 0xf, y - 0xf, b, u32(m, m.g.x214ae4)); // [WF] MAIN 0x1D2A0E..0x1D2A34
    markAll(m); // [WF] MAIN 0x1D2A3C
  };

  switch (idx + 1) { // [WF] MAIN 0x1D254A JMP [EAX*4+0x1D24E0]
    case 8: { // [WF] MAIN 0x1D2552 (down): X+1, Y+1
      if (!(X < maxX)) return downLeft(); // [WF] MAIN 0x1D2558 JGE 0x1D28A1
      if (!(Y < maxY)) return downRight(); // [WF] MAIN 0x1D256B JGE 0x1D296B
      m.setU16(m.g.x218030, (X + 1) & 0xffff); // [WF] MAIN 0x1D257E (SI)
      m.setU16(m.g.x218032, (Y + 1) & 0xffff); // [WF] MAIN 0x1D2585 (CX)
      const a = rowInc(m); // [WF] MAIN 0x1D258C..0x1D25B0
      const [x, y] = cur();
      rowStrip(m, ctx, x + 0x18, y + 0x18, u32(m, m.g.x214ae8), a); // [WF] MAIN 0x1D25B5..0x1D25D9
      return markAll(m); // [WF] MAIN 0x1D25E1
    }
    case 4: { // [WF] MAIN 0x1D25EB (up): X-1, Y-1
      if (!(X > minX)) return upRight(); // [WF] MAIN 0x1D25F1 JLE 0x1D2804
      if (!(Y > minY)) return upLeft(); // [WF] MAIN 0x1D2604 JLE 0x1D2750
      m.setU16(m.g.x218030, (X - 1) & 0xffff); // [WF] MAIN 0x1D2617 (DX)
      m.setU16(m.g.x218032, (Y - 1) & 0xffff); // [WF] MAIN 0x1D261E (BX)
      rowDec(m); // [WF] MAIN 0x1D2625..0x1D2638
      const [x, y] = cur();
      rowStrip(m, ctx, x, y, u32(m, m.g.x214ae8), u32(m, m.g.x214ae4)); // [WF] MAIN 0x1D263E..0x1D265E
      return markAll(m); // [WF] MAIN 0x1D2666
    }
    case 2: { // [WF] MAIN 0x1D2670 (right): X+1, Y-1
      if (!(X < maxX)) return upRight(); // [WF] MAIN 0x1D2676 JGE 0x1D2804
      if (!(Y > minY)) return downRight(); // [WF] MAIN 0x1D2689 JLE 0x1D296B
      m.setU16(m.g.x218030, (X + 1) & 0xffff); // [WF] MAIN 0x1D269C (SI)
      m.setU16(m.g.x218032, (Y - 1) & 0xffff); // [WF] MAIN 0x1D26A3 (BX)
      const a = colInc(m); // [WF] MAIN 0x1D26AA..0x1D26C7
      const [x, y] = cur();
      colStrip(m, ctx, x + 0xf, y - 0xf, a, u32(m, m.g.x214ae4)); // [WF] MAIN 0x1D26CD..0x1D2A34
      return markAll(m); // [WF] MAIN 0x1D2A3C
    }
    case 1: { // [WF] MAIN 0x1D26DE (left): X-1, Y+1
      if (!(X > minX)) return downLeft(); // [WF] MAIN 0x1D26E4 JLE 0x1D28A1
      if (!(Y < maxY)) return upLeft(); // [WF] MAIN 0x1D26F7 JGE 0x1D2750
      m.setU16(m.g.x218030, (X - 1) & 0xffff); // [WF] MAIN 0x1D2706 (DX)
      m.setU16(m.g.x218032, (Y + 1) & 0xffff); // [WF] MAIN 0x1D270D (CX)
      colDec(m); // [WF] MAIN 0x1D2714..0x1D2727
      const [x, y] = cur();
      colStrip(m, ctx, x, y, u32(m, m.g.x214ae8), u32(m, m.g.x214ae4)); // [WF] MAIN 0x1D272D..0x1D2A34
      return markAll(m); // [WF] MAIN 0x1D2A3C
    }
    case 5: return upLeft(); // [WF] MAIN table[4] = 0x1D2750
    case 6: return upRight(); // [WF] MAIN table[5] = 0x1D2804
    case 9: return downLeft(); // [WF] MAIN table[8] = 0x1D28A1
    case 10: return downRight(); // [WF] MAIN table[9] = 0x1D296B
    default: return markAll(m); // [WF] MAIN table[2], table[6] = 0x1D2A3C (dir 3, 7)
  }
}

// [WF] MAIN 0x1D2430(x, y): pick a scroll direction from the cursor (or keys).
export function scrollAt(m, ctx, x0, y0) {
  let x = x0 & 0xffff, y = y0 & 0xffff; // [WF] MAIN 0x1D2430 EDX = x, 0x1D2434 EAX = y
  if (m.u8(m.g.x2122fc) !== 0) y = 0; // [WF] MAIN 0x1D2438
  if (m.u8(m.g.x2122ff) !== 0) x = 0; // [WF] MAIN 0x1D2443
  if (m.u8(m.g.x212304) !== 0) y = 0x18e; // [WF] MAIN 0x1D244E
  if (m.u8(m.g.x212301) !== 0) x = 0x27e; // [WF] MAIN 0x1D245C, JMP 0x1D2488
  else if (x === 0) {
    // [WF] MAIN 0x1D246C..0x1D2486
    if (y === 0) return scroll(m, ctx, 5);
    if (y === 0x18e) return scroll(m, ctx, 9);
    return scroll(m, ctx, 1);
  }
  // [WF] MAIN 0x1D2488..0x1D24DD
  if (y === 0) return scroll(m, ctx, x === 0x27e ? 6 : 4);
  if (x === 0x27e) return scroll(m, ctx, y === 0x18e ? 10 : 2);
  if (y === 0x18e) return scroll(m, ctx, 8);
  // [WF] MAIN 0x1D24DD RET: not at an edge, no effect
}

// One mission-loop call: arguments are the cursor words read fresh
// ([WF] MAIN 0x1C42BE..0x1C42CF and 0x1C42D8..0x1C42E9).
export function run1D2430(m, ctx = {}) {
  scrollAt(m, ctx, m.u16(m.g.x2093c0), m.u16(m.g.x2093c2));
}

// [WF] MAIN 0x200166([0x2093A8]) (call at 0x1C42B6 when loop EBX == 2): palette
// upload (INT 10h AX=1000h for 16 attribute registers, then 0x30 or 0x300 bytes
// to the DAC via OUT 0x3C8/0x3C9, depending on [0x218135]). No data-region
// writes. Not part of scrolling; provided as a hook for the pass step.
export function run200166(m, ctx = {}) {
  ctx.screen?.setPalette?.(u32(m, m.g.x2093a8), m.u8(m.g.x218135));
}
