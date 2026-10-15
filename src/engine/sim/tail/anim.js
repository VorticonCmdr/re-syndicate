// Drafted by a subagent from disassembly ([WF] tags); integrated by the main
// session and checked by tools/replay-world.js (whole-region conformance). Shared leaf routines used by objects, vehicles,
// weapons, effects and peds.
import { Mem, Unported, s16 } from "./mem.js";

// [WF] MAIN 0x1DD2C0 advanceFrame(rec):
//   rec.+0x10 = frameTable[rec.+0x10].next      (8-byte records, next at +6)
//   return frameTable[new frame].byte5 & 1     ("last frame" flag, AX with AH=0)
// frameTable is the heap block pointed to by dword [0x209368] (outside the level
// block); ctx.frames is its contents (lead: SYNDICAT/DATA/HFRA-0.ANI, see NOTES).
export function advanceFrame(m, ctx, rec) {
  const f = m.u16(rec + 0x10);
  const next = ctx.frames.next(f); // [WF] MAIN 0x1dd2c7..0x1dd2de
  m.w16(rec + 0x10, next);
  return ctx.frames.flags5(next) & 1; // [WF] MAIN 0x1dd2e2..0x1dd2f6
}

// [WF] common animation tail, e.g. MAIN 0x1e0231..0x1e024f (objects),
// 0x1edeb8..0x1eded6 (vehicles), 0x1ef4a8..0x1ef4d0 (weapons):
//   if (si != rec.+0x12 && si != 0) { rec.+0x10 = animStart[si]; rec.+0x12 = si }
// animStart is the u16 table pointed to by dword [0x209378] (outside the block).
export function setAnim(m, ctx, rec, si) {
  si &= 0xffff;
  if (si === m.u16(rec + 0x12) || si === 0) return false;
  m.w16(rec + 0x10, ctx.animStart(si));
  m.w16(rec + 0x12, si);
  return true;
}

// [WF] MAIN 0x203C7B isqrt(n): Newton iteration from a table guess.
//   ECX=n; if 0 -> 0; g = u16 table[0x203cb1 + 2*bsr(n)];
//   loop { q = n DIV g (unsigned); if (signed q >= signed g) return g; g = (g+q) SHR 1 }
export function isqrt(ctx, n) {
  n >>>= 0;
  if (n === 0) return 0;
  const b = 31 - Math.clz32(n); // BSR [WF] MAIN 0x203c88
  let g = ctx.sqrtGuess[b]; // [WF] MAIN 0x203c8b MOVZX EBX, word [EAX*2+0x203cb1]
  for (;;) {
    const q = Math.trunc(n / g) >>> 0; // [WF] MAIN 0x203c97 DIV EBX
    if ((q | 0) >= (g | 0)) return g; // [WF] MAIN 0x203c99 CMP EAX,EBX; JGE
    g = ((g + q) >>> 0) >>> 1; // [WF] MAIN 0x203c9d ADD; SHR 1
  }
}

// [WF] MAIN 0x1CB540 dist(dx, dy) = isqrt(dx*dx + dy*dy) (32-bit IMUL, wraps).
export function dist(ctx, dx, dy) {
  return isqrt(ctx, (Math.imul(dx, dx) + Math.imul(dy, dy)) | 0);
}

// [WF] MAIN 0x1DD560 placeRecord(rec, x, y, z): clamp to the map, relink the
// record into the per-cell list of the grid when its cell changes, store x/y/z.
// The z argument's high byte is masked with 0x0f on the stack ([ESP+0x1d] &= 0xf).
export function placeRecord(m, rec, x, y, z) {
  x = x | 0; y = y | 0; z = z | 0;
  const bx = s16(x) >> 8; // [WF] MAIN 0x1dd56f
  const dy = s16(y) >> 8; // [WF] MAIN 0x1dd577
  if (s16(bx) < 1) x = 0x7e00; // [WF] MAIN 0x1dd57d
  if (s16(dy) < 1) y = 0x5e00; // [WF] MAIN 0x1dd588
  if (s16(bx) >= 0x7f) x = 0x200; // [WF] MAIN 0x1dd593
  if (s16(dy) >= 0x5f) y = 0x200; // [WF] MAIN 0x1dd59e
  z = (z & 0xffff00ff) | (z & (m.build?.id === "dd" ? 0x1f00 : 0x0f00)); // [WF] MAIN 0x1dd5a9 AND byte [ESP+0x1d],0xf (byte 1 of z); [WF] DD 0x1DFE49: 0x1f
  const cellOf = (xx, yy) => {
    const row = s16(yy & 0x7f00) >> 1; // AND DH,0x7f; XOR DL,DL; MOVSX; SAR 1
    const col = (s16(xx) >> 8) & 0x7f;
    return m.g.x21813e + 2 * (col | row);
  };
  const newCell = cellOf(x, y); // [WF] MAIN 0x1dd5ae..0x1dd5e7
  const oldCell = cellOf(m.u16(rec + 4), m.u16(rec + 6)); // [WF] MAIN 0x1dd5c7..0x1dd5ed
  if (newCell !== oldCell) {
    if (m.u8(rec + 0xa) & 4) {
      // unlink [WF] MAIN 0x1dd601..0x1dd634
      const prev = m.u16(rec + 2);
      const holder = prev !== 0 ? m.g.x22013e + prev : oldCell; // EBX still holds the old cell when prev == 0
      m.w16(holder, m.u16(rec));
      if (m.u16(rec) !== 0) m.w16(m.g.x22013e + m.u16(rec) + 2, m.u16(rec + 2));
      m.w8(rec + 0xa, m.u8(rec + 0xa) & 0xfb);
    }
    if (!(m.u8(rec + 0xa) & 4)) {
      // link at head [WF] MAIN 0x1dd63e..0x1dd66c
      const self = (rec - m.g.x22013e) & 0xffff;
      m.w16(rec + 2, 0);
      const head = m.u16(newCell);
      m.w16(rec, head);
      if (head !== 0) m.w16(m.g.x22013e + head + 2, self);
      m.w16(newCell, self);
      m.w8(rec + 0xa, m.u8(rec + 0xa) | 4);
    }
  }
  m.w16(rec + 4, x); // [WF] MAIN 0x1dd670
  m.w16(rec + 6, y); // [WF] MAIN 0x1dd678
  m.w16(rec + 8, z); // [WF] MAIN 0x1dd67c
}

// [WF] MAIN 0x1C91A0 findPedNear(self, mask, x, y, z, w, h, d): read-only scan of
// a 3x3 block of grid cells for a ped (+0x18 == 1, !(+0xb & 1), +0x1c & mask)
// inside the box; returns the ped's linear address or 0. At most 0x400 records
// are followed per cell.
export function findPedNear(m, self, mask, x, y, z, w, h, d) {
  const hw = Math.trunc(w / 2); // [WF] MAIN 0x1c91c3..0x1c91ca
  const hh = Math.trunc(h / 2); // [WF] MAIN 0x1c91af..0x1c91b6
  x = s16(x); y = s16(y); z = s16(z);
  const row0 = ((((y - hh) | 0) - 0x100) & 0x7f00) >> 1; // [WF] MAIN 0x1c91c1..0x1c91e8
  const col0 = ((((x - hw) | 0) - 0x100) >> 8) & 0x7f; // [WF] MAIN 0x1c91d1..0x1c91ea
  let cell = m.g.x21813e + 2 * (row0 | col0);
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      let ref = m.u16(cell);
      let n = 0;
      while (ref !== 0) {
        const p = m.g.x22013e + ref;
        const t = m.u8(p + 0x18);
        if (t === 1 && !(m.u8(p + 0xb) & t) && (m.u16(p + 0x1c) & mask & 0xffff)) {
          const px = m.i16(p + 4), py = m.i16(p + 6), pz = m.i16(p + 8);
          if (px + 0x20 >= x - hw && px - 0x20 <= x + hw && // [WF] MAIN 0x1c924e..0x1c9269
              !(y - hh > py + 0x20) && !(py - 0x20 > y + hh) && // [WF] MAIN 0x1c926b..0x1c9286
              pz + 0x100 >= z && pz <= z + d) // [WF] MAIN 0x1c9288..0x1c92a1
            return p;
        }
        n++;
        ref = m.u16(p);
        if ((n & 0xffff) >= 0x400) break; // [WF] MAIN 0x1c92af
      }
      cell += 2; // [WF] MAIN 0x1c92c6
    }
    cell += 0xfa; // [WF] MAIN 0x1c92df: +6 +0xfa = next row
  }
  return 0;
}

export { Mem, Unported };

const cellOfRec = (m, rec) => {
  const row = ((m.u16(rec + 6) & 0x7f00) << 16 >> 16) >> 1; // AND DH,0x7f; XOR DL,DL; MOVSX; SAR 1
  const col = (m.i16(rec + 4) >> 8) & 0x7f;
  return m.g.x21813e + 2 * (row | col);
};

// [WF] MAIN 0x1DD690 unlinkRecord(rec): remove rec from its grid cell list if linked (+0xA & 4).
export function unlinkRecord(m, rec) {
  if (!(m.u8(rec + 0xa) & 4)) return; // [WF] MAIN 0x1dd695
  const prev = m.u16(rec + 2); // [WF] MAIN 0x1dd6b9
  const holder = prev !== 0 ? m.g.x22013e + prev : cellOfRec(m, rec); // [WF] MAIN 0x1dd69b..0x1dd6cd
  m.w16(holder, m.u16(rec)); // [WF] MAIN 0x1dd6d3..0x1dd6d6
  if (m.u16(rec) !== 0) m.w16(m.g.x22013e + m.u16(rec) + 2, m.u16(rec + 2)); // [WF] MAIN 0x1dd6d9..0x1dd6f0
  m.w8(rec + 0xa, m.u8(rec + 0xa) & 0xfb); // [WF] MAIN 0x1dd6f4
}

// [WF] MAIN 0x1DD2A0 removeRecord(rec): unlink, then +0x18 = 0 (record freed).
export function removeRecord(m, rec) {
  unlinkRecord(m, rec); // [WF] MAIN 0x1dd2a5
  m.w8(rec + 0x18, 0); // [WF] MAIN 0x1dd2b1
}

// [WF] MAIN 0x1C9310 findTypeInRect(self, type, x0, y0, w, h): first record of
// type `type` (+0x18, sign-extended byte) with !(+0xB & 1) in the w x h cells
// starting at (x0, y0) (world units, cells of 0x100). Read-only. The row
// counter is the word [ESP] whose HIGH BYTE is incremented (8-bit wrap).
export function findTypeInRect(m, self, type, x0, y0, w, h) {
  let yw = y0 & 0xffff; // [WF] MAIN 0x1c9317..0x1c9320
  const yEnd = (s16(h) << 8) + s16(y0); // [WF] MAIN 0x1c939f..0x1c93ac
  while (s16(yw) < yEnd) { // [WF] MAIN 0x1c93ae..0x1c93b4
    const rowPart = s16(yw & 0x7f00) >> 1; // [WF] MAIN 0x1c9329..0x1c9330, 0x1c9338..0x1c933e
    let xs = x0 | 0; // [WF] MAIN 0x1c932c
    const xEnd = (s16(w) << 8) + s16(x0); // [WF] MAIN 0x1c9385..0x1c9392
    while (s16(xs) < xEnd) { // [WF] MAIN 0x1c9394..0x1c9399
      let ref = m.u16(m.g.x21813e + 2 * (rowPart | ((s16(xs) >> 8) & 0x7f))); // [WF] MAIN 0x1c933b..0x1c9345
      let n = 0;
      while (ref !== 0) {
        const q = m.g.x22013e + ref;
        if (m.i8(q + 0x18) === (type & 0xff) && !(m.u8(q + 0xb) & 1)) return q; // [WF] MAIN 0x1c935d..0x1c936d
        n++;
        ref = m.u16(q);
        if ((n & 0xffff) >= 0x400) break; // [WF] MAIN 0x1c9373
      }
      xs = (xs + 0x100) | 0; // [WF] MAIN 0x1c937f
    }
    yw = (yw & 0xff) | ((((yw >> 8) + 1) & 0xff) << 8); // [WF] MAIN 0x1c939b INC byte [ESP+1]
  }
  return 0;
}
