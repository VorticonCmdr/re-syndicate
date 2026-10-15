// Mission world-view renderer (map tiles, sprites, occlusion, cursor) drafted by
// a subagent from disassembly ([WF] tags); integrated by the main session and
// pixel-checked by tools/render-world-check.js (ledger "Renderer").
// [WF] Draft renderer for the mission world view (sprite blitters transcribed
// to JavaScript in ./blit.js; no machine code is executed) of MAIN.EXE (mode 2 = VGA
// 640x480x16, [0x218135] = 2). Pure, DOM-free, integer-only.
//
// The original keeps two planar heap buffers (4 planes x 0x7D00 bytes, 80
// bytes per line, 400 lines, bit 7 = leftmost pixel):
//   tile ring  [0x2093A0]: map cells only, 16 x 25 cells of 32 x 16 pixels,
//              a ring addressed by 0x214AE8 (column) / 0x214AE4 (row);
//   back buffer [0x209398]: what is presented; world view = byte columns
//              16..79 (x 128..639), lines 0..399.
// Per pass: 0x1D1F40 copies the ring into the back buffer (whole ring when
// 0x214B7F, else dirty cells via 0x20044F), then 0x1D1480 draws the sprites.
// This module reproduces both into planar buffers and returns indexed pixels.
//
// Everything is ported from disassembly of /flat/MAIN.canon.bin; addresses are
// canonical live linear addresses. Unrolled code (cell renderers) is decoded
// at runtime from the user's MAIN.EXE bytes, never copied into the repo.

const PLANE = 0x7d00; // [WF] MAIN 0x20399C / 0x20044F plane stride
const LINE = 0x50;

// ---------------------------------------------------------------------------
// Cell renderer decoding: 0x1FCB90 (even cell) and 0x1FD77E (odd cell) are 36
// unrolled blocks each of the form
//   mov ebx,esi; add ebx,OFF; sub ebx,[0x209388]; cmp ebx,0xC000; jnl next;
//   cmp ebx,0; jl next; mov ebx,[esi+OFF]; movzx ebx,byte [ebx+Z];
//   cmp ebx,4; jng next; imul edx,ebx,0x18; add edx,[0x209390];
//   mov edx,[edx+SLOT]; cmp edx,0; jz next; add edx,[0x209390];
//   mov [ecx*4+0x1FCB00],edx; inc ecx; test byte [ebx+0x2123CC],MASK; jnz draw
// followed by "pop edi; call 0x1F7B8E" (draw the collected list).
function decodeCellRenderer(exe, start) {
  let p = start;
  // Address operands of the routine in this build: the globals through exe.g, the code-object
  // table 0x1FCB00 by the routine's own shift (tools/data/dd-code-map.json: [WF] DD 0x1FFC10 = base 0x1FCB90,
  // identical, e.g. DD 0x1FFC19 SUB EBX,[0x20CBD8]).
  const le = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
  const g = exe.g;
  const cm = exe.build?.code?.find((t) => t.base === start);
  const MAPCOL = le(g.x209388), HBLK = le(g.x209390), MASK = le(g.x2123cc);
  const TABLE = le(0x1fcb00 + (cm ? cm.dd - cm.base : 0));
  const b = () => exe.u8(p++);
  const s8 = () => (exe.u8(p++) << 24) >> 24;
  const i32 = () => { const v = exe.u16(p) | (exe.u16(p + 2) << 16); p += 4; return v; };
  const expect = (...bytes) => {
    for (const x of bytes) if (b() !== x) throw new Error(`cell renderer 0x${start.toString(16)}: unexpected byte at 0x${(p - 1).toString(16)}`);
  };
  const jcc = (short) => { // short Jcc rel8 or 0F long form
    const op = b();
    if (op === short) { p++; return; }
    if (op === 0x0f && b() === short + 0x10) { p += 4; return; }
    throw new Error(`cell renderer: bad jump at 0x${(p - 1).toString(16)}`);
  };
  const disp = (mod) => (mod === 0 ? 0 : mod === 1 ? s8() : i32());
  expect(0x57); // push edi
  const blocks = [];
  for (;;) {
    if (exe.u8(p) === 0x5f && exe.u8(p + 1) === 0xe8) break; // pop edi; call 0x1F7B8E
    expect(0x8b, 0xde); // mov ebx,esi
    let off = 0;
    if (exe.u8(p) === 0x81 && exe.u8(p + 1) === 0xc3) { p += 2; off = i32(); }
    else if (exe.u8(p) === 0x83 && exe.u8(p + 1) === 0xc3) { p += 2; off = s8(); }
    expect(0x2b, 0x1d, ...MAPCOL); // sub ebx,[0x209388]
    expect(0x81, 0xfb, 0x00, 0xc0, 0x00, 0x00); jcc(0x7d); // cmp ebx,0xC000; jnl
    expect(0x83, 0xfb, 0x00); jcc(0x7c); // cmp ebx,0; jl
    expect(0x8b); let m = b(); if ((m & 0x3f) !== 0x1e) throw new Error("cell renderer: mov ebx,[esi+d]");
    if (disp(m >> 6) !== off) throw new Error("cell renderer: offset mismatch");
    expect(0x0f, 0xb6); m = b(); if ((m & 0x3f) !== 0x1b) throw new Error("cell renderer: movzx");
    const z = disp(m >> 6);
    expect(0x83, 0xfb, 0x04); jcc(0x7e); // cmp ebx,4; jng
    expect(0x6b, 0xd3, 0x18, 0x03, 0x15, ...HBLK);
    expect(0x8b); m = b(); if ((m & 0x3f) !== 0x12) throw new Error("cell renderer: mov edx,[edx+s]");
    const slot = disp(m >> 6);
    expect(0x83, 0xfa, 0x00); jcc(0x74);
    expect(0x03, 0x15, ...HBLK, 0x89, 0x14, 0x8d, ...TABLE, 0x41);
    expect(0xf6, 0x83, ...MASK);
    const mask = b();
    jcc(0x75);
    blocks.push({ off, z, slot, mask });
  }
  return blocks;
}

// ---------------------------------------------------------------------------
// Context bound to one set of inputs (exe + assets). Cached per exe/assets.
const cache = new WeakMap();
function bind(exe, assets) {
  let c = cache.get(assets);
  if (c && c.exe === exe) return c;
  c = {
    exe,
    even: decodeCellRenderer(exe, 0x1fcb90), // [WF] MAIN 0x1FCB90
    odd: decodeCellRenderer(exe, 0x1fd77e), // [WF] MAIN 0x1FD77E
    hblk: assets.hblk,
    hv: new DataView(assets.hblk.buffer, assets.hblk.byteOffset, assets.hblk.byteLength),
    maps: new Map(),
  };
  cache.set(assets, c);
  return c;
}
function mapOf(c, assets, id) {
  if (!c.maps.has(id)) {
    const bytes = assets.map(id);
    c.maps.set(id, { bytes, view: new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength) });
  }
  return c.maps.get(id);
}

// [WF] MAIN 0x1FCB90 / 0x1FD77E + 0x1F7B8E: one 32x16 map cell into a planar
// buffer at byte offset `dst`. esi = byte offset into the column table [0x209388].
function drawCell(c, map, flags, blocks, esi, buf, dst) {
  const list = [];
  for (const k of blocks) {
    const e = (esi + k.off) | 0;
    if (!(e < 0xc000) || e < 0) continue; // [WF] cmp ebx,0xC000; jnl / cmp ebx,0; jl
    const col = 12 + map.view.getUint32(12 + e, true); // [PROVEN] [0x209388] = MAP byte 12 + offsets
    const t = map.bytes[col + k.z]; // movzx ebx,byte [ebx+Z]
    if (t <= 4) continue; // cmp ebx,4; jng
    const sub = c.hv.getUint32(t * 0x18 + k.slot, true); // [[0x209390] + t*0x18 + SLOT]
    if (sub === 0) continue;
    list.push(sub);
    if (flags[t] & k.mask) break; // test byte [ebx+0x2123CC],MASK; jnz
  }
  // [WF] MAIN 0x1F7B8E: clear the cell, then from the last collected to the
  // first: per line and plane, dst = (dst & mask) | plane (20 bytes per line).
  for (let y = 0; y < 16; y++) for (let p = 0; p < 4; p++) buf.fill(0, dst + p * PLANE + y * LINE, dst + p * PLANE + y * LINE + 4);
  const h = c.hblk;
  for (let i = list.length - 1; i >= 0; i--) {
    let s = list[i];
    for (let y = 0; y < 16; y++, s += 20)
      for (let p = 0; p < 4; p++) {
        const o = dst + p * PLANE + y * LINE;
        for (let j = 0; j < 4; j++) buf[o + j] = (buf[o + j] & h[s + j]) | h[s + 4 + p * 4 + j];
      }
  }
}

// [WF] MAIN 0x1FC872(x, y, n, col, row): one row strip of n cells into the
// tile ring, starting at view position (x, y) (half-tile units).
function rowStrip(c, map, flags, ring, x, y, n, col, row) {
  const si = (((x << 16) >> 17) + ((((y << 16) >> 17) << 7))) & 0xffff; // sar ax,1; sar bx,1; shl bx,7; add si (16-bit)
  let esi = si * 4;
  const xp = x & 1, yp = y & 1;
  let idx = (xp + yp >= 2 ? 8 : 0) + (xp >= yp ? 4 : 0); // [WF] MAIN 0x1FC8B0..0x1FC8C3
  let colB = col * 4, rowB = row * 0x500;
  let odd; // which renderer comes next
  switch (idx >> 2) { // table 0x1FC8ED
    case 0: odd = false; break; // 0x1FC90A
    case 1: odd = true; break; // 0x1FC934
    case 2: esi += 0x200; odd = true; break; // 0x1FC8FD
    case 3: esi += 4; odd = false; break; // 0x1FC905
  }
  while (n > 0) {
    if (colB >= 0x40) colB -= 0x40;
    const dst = colB + rowB;
    if (!odd) {
      drawCell(c, map, flags, c.even, esi, ring, dst); // 0x1FC925
      colB += 4;
    } else {
      drawCell(c, map, flags, c.odd, esi, ring, dst); // 0x1FC94F
      colB += 4;
      esi += -0x1fc; // 0x1FC958
    }
    odd = !odd;
    n--;
  }
}

// [WF] MAIN 0x1D23E0: full tile-ring redraw at the current view.
export function renderTileRing(machine, assets, exe) {
  const c = bind(exe, assets);
  const map = mapOf(c, assets, machine.level.u16(113960));
  const flags = machine.slice(machine.g.x2123cc, 256);
  const ring = new Uint8Array(4 * PLANE);
  const vx = machine.i16(machine.g.x218030), vy = machine.i16(machine.g.x218032);
  const ringCol = machine.view.getUint32(machine.offset(machine.g.x214ae8, 4), true);
  let r = machine.view.getUint32(machine.offset(machine.g.x214ae4, 4), true) & 0xffff;
  for (let k = 0; k < 0x19; k++) {
    rowStrip(c, map, flags, ring, (vx + k) & 0xffff, (vy + k) & 0xffff, 0x10, ringCol, r);
    if (++r >= 0x19) r = 0;
  }
  return ring;
}


// ---------------------------------------------------------------------------
// Occlusion checks 0x1F832C (even cell) / 0x1F9166 (odd cell): the same
// front-to-back block walk as the cell renderers, limited to the first `count`
// blocks; each hit ORs the inverted sub-tile mask into the 16-row occlusion
// mask 0x212174 (cleared on the first hit by 0x1FCA70) via 0x1F8194.
// Block form (decoded from MAIN.EXE):
//   dec edx; jl end0; mov ecx,esi; add ecx,OFF; sub ecx,[0x209388];
//   cmp ecx,0xC000; jnl next; cmp ecx,0; jl next; mov ebx,[esi+OFF];
//   movzx ebx,byte [ebx+Z]; cmp ebx,4; jng next; imul ebx,ebx,0x18;
//   add ebx,[0x209390]; mov ebx,[ebx+SLOT]; cmp ebx,0; jz next;
//   cmp byte [ebp-1],0; jnz +5; call 0x1FCA70; add byte [ebp-1],1;
//   add ebx,[0x209390]; call 0x1F8194; cmp cx,0; jng end1
function decodeOcclusionCheck(exe, start) {
  let p = start;
  // Global operands in this build (exe.g; [WF] DD 0x1FB3AC = base 0x1F832C, e.g. DD 0x1FB3C5 SUB ECX,[0x20CBD8]).
  const le = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
  const MAPCOL = le(exe.g.x209388), HBLK = le(exe.g.x209390);
  const b = () => exe.u8(p++);
  const s8 = () => (exe.u8(p++) << 24) >> 24;
  const i32 = () => { const v = exe.u16(p) | (exe.u16(p + 2) << 16); p += 4; return v; };
  const expect = (...bytes) => {
    for (const x of bytes) if (b() !== x) throw new Error(`occlusion check 0x${start.toString(16)}: unexpected byte at 0x${(p - 1).toString(16)}`);
  };
  const jcc = (short) => {
    const op = b();
    if (op === short) { p++; return; }
    if (op === 0x0f && b() === short + 0x10) { p += 4; return; }
    throw new Error(`occlusion check: bad jump at 0x${(p - 1).toString(16)}`);
  };
  const disp = (mod) => (mod === 0 ? 0 : mod === 1 ? s8() : i32());
  const call = (target) => { expect(0xe8); const rel = i32(); if (((p + rel) >>> 0) !== target) throw new Error("occlusion check: call target"); };
  expect(0x55, 0x8b, 0xec, 0x83, 0xc4, 0xfc, 0xc6, 0x45, 0xff, 0x00); // push ebp; mov ebp,esp; add esp,-4; mov byte [ebp-1],0
  const blocks = [];
  for (;;) {
    if (exe.u8(p) === 0x8a && exe.u8(p + 1) === 0x45) break; // mov al,[ebp-1]
    expect(0x4a); jcc(0x7c); // dec edx; jl
    expect(0x8b, 0xce);
    let off = 0;
    if (exe.u8(p) === 0x81 && exe.u8(p + 1) === 0xc1) { p += 2; off = i32(); }
    else if (exe.u8(p) === 0x83 && exe.u8(p + 1) === 0xc1) { p += 2; off = s8(); }
    expect(0x2b, 0x0d, ...MAPCOL);
    expect(0x81, 0xf9, 0x00, 0xc0, 0x00, 0x00); jcc(0x7d);
    expect(0x83, 0xf9, 0x00); jcc(0x7c);
    expect(0x8b); let m = b(); if ((m & 0x3f) !== 0x1e) throw new Error("occlusion check: mov ebx,[esi+d]");
    if (disp(m >> 6) !== off) throw new Error("occlusion check: offset mismatch");
    expect(0x0f, 0xb6); m = b(); if ((m & 0x3f) !== 0x1b) throw new Error("occlusion check: movzx");
    const z = disp(m >> 6);
    expect(0x83, 0xfb, 0x04); jcc(0x7e);
    expect(0x6b, 0xdb, 0x18, 0x03, 0x1d, ...HBLK);
    expect(0x8b); m = b(); if ((m & 0x3f) !== 0x1b) throw new Error("occlusion check: mov ebx,[ebx+s]");
    const slot = disp(m >> 6);
    expect(0x83, 0xfb, 0x00); jcc(0x74);
    expect(0x80, 0x7d, 0xff, 0x00, 0x75, 0x05); call(0x1fca70);
    expect(0x80, 0x45, 0xff, 0x01, 0x03, 0x1d, ...HBLK); call(0x1f8194);
    expect(0x66, 0x83, 0xf9, 0x00); jcc(0x7e);
    blocks.push({ off, z, slot });
  }
  return blocks;
}

// [WF] MAIN 0x1F832C / 0x1F9166 -> {count, full}: count = byte [ebp-1] (al),
// full = ah (1 when 0x1F8194 found every mask row already set).
function occlusionCheck(c, map, blocks, esi, count, mask) {
  let hits = 0;
  let edx = count;
  for (const k of blocks) {
    if (--edx < 0) return { hits, full: 0 }; // dec edx; jl
    const e = (esi + k.off) | 0;
    if (!(e < 0xc000) || e < 0) continue;
    const col = 12 + map.view.getUint32(12 + e, true);
    const t = map.bytes[col + k.z];
    if (t <= 4) continue;
    const sub = c.hv.getUint32(t * 0x18 + k.slot, true);
    if (sub === 0) continue;
    if (hits === 0) mask.fill(0); // [WF] MAIN 0x1FCA70: 16 dwords at 0x212174 + 20*row
    hits = (hits + 1) & 0xff;
    // [WF] MAIN 0x1F8194: per row, if the mask dword is not all ones, OR in the
    // inverted sub-tile mask (row stride 20); CX = 16 - rows already full.
    let cx = 16;
    for (let r = 0; r < 16; r++) {
      const o = r * 4;
      if (mask[o] === 0xff && mask[o + 1] === 0xff && mask[o + 2] === 0xff && mask[o + 3] === 0xff) { cx--; continue; }
      for (let j = 0; j < 4; j++) mask[o + j] |= ~c.hblk[sub + r * 20 + j] & 0xff;
    }
    if (cx <= 0) return { hits, full: 1 }; // cmp cx,0; jng
  }
  return { hits, full: 0 };
}

// ---------------------------------------------------------------------------
// Sprite blit 0x200F22(x, y, tabRecord, flip) -> 0x20195B: dispatch on
// (flip & 3) * 8 + bytes-1 through the table at 0x201986; the 32 routines are
// transcribed to JavaScript in ./blit.js (no machine code is executed).
import { makeBlitter as makeSpriteBlitter } from "./blit.js";
const PAD = 0x8000; // padding around the back buffer: blits spill past it (line -1, plane 3 end)
// Path counters for coverage reports: pass options.stats = newStats() to render().
export const newStats = () => ({ blit: {}, occlude: [0, 0], remap: 0, staleDepth: 0, cursorWrap: 0 });

// options.blitImpl (testing only): replaces the transcribed routine with
// impl(back, PAD, x, y, w, h, source, dataOffset, flip, rev) -> routine address.
function makeBlitter(c, machine, back, stats, impl) {
  const rev = new Uint8Array(256); // [WF] MAIN 0x20EF90: bit-reverse table read by the flip-1 routines
  for (let i = 0; i < 256; i++) rev[i] = machine.u8(machine.g.x20ef90 + i);
  const run = impl ?? makeSpriteBlitter(c.exe, rev);
  return (x, y, w, h, source, dataOffset, flip) => {
    if (!(machine.u8(machine.g.x218135) & 2)) return; // [WF] MAIN 0x20195B test byte [0x218135],2; jz ret
    // [WF] MAIN 0x200F2A..0x200F47: AX = x, BX = y, CL = w, CH = h, ESI = data, DX = flip, EDI = [0x209398]
    const target = run(back, PAD, x, y, w & 0xff, h & 0xff, source, dataOffset, flip, rev);
    stats.blit[target.toString(16)] = (stats.blit[target.toString(16)] ?? 0) + 1;
  };
}

// ---------------------------------------------------------------------------
// [WF] MAIN 0x1D14A1..0x1D1742 (same as src/engine/sim/sprites.js): visible
// things, 12-byte records {thing, sx, sy, depth}, bubble-sorted by depth.
// THINGS = g.x22013e
const s16 = (v) => (v << 16) >> 16;
function drawList(machine, exe, stats) {
  const viewX = machine.i16(machine.g.x218030), viewY = machine.i16(machine.g.x218032);
  const list = [];
  let cell = (machine.g.x21813e + (((viewX >> 1) + ((viewY >> 1) << 7)) * 2)) >>> 0;
  let tbl = machine.g.x20e8ec;
  collect: for (;;) {
    const step = machine.i16(tbl);
    if (step === -1) break;
    cell = (cell + step * 2) >>> 0;
    tbl += 2;
    if (cell >= machine.g.x21873e && cell < machine.g.x21fb3e) {
      let ebp = cell;
      for (let k = 0; k < machine.i16(tbl); k++, ebp -= 0xfe) {
        let off = machine.u16(ebp);
        while (off) {
          const t = machine.g.x22013e + off;
          if (!(machine.u8(t + 0xa) & 1)) {
            const sx = s16(machine.u16(t + 4) - (viewX << 7));
            const sy = s16(machine.u16(t + 6) - (viewY << 7));
            const x = machine.i16(t + 4), y = machine.i16(t + 6);
            let depth = (x + y) >>> 0;
            if (machine.u8(t + 0x18) === 5) {
              const sub = machine.u8(t + 0x19);
              if (sub <= 0x29) {
                const target = exe.u16(0x1d13c0 + sub * 4) | (exe.u16(0x1d13c2 + sub * 4) << 16);
                if (target === 0x1d15ce) depth = ((x - 0x80) + (y - 0x80)) >>> 0;
                else if (target !== 0x1d15e3) throw new Error(`0x1D15C6: unexpected target 0x${target.toString(16)}`);
              } else depth = null; // JA 0x1D15FF: depth slot keeps its old value
            }
            list.push({
              t,
              sx: (((sx - sy) >> 3) + 0x80) & 0xffff,
              sy: (((Math.trunc((sx + sy) / 2) - machine.i16(t + 8)) >> 3) + 0x10) & 0xffff,
              depth,
              slot: list.length,
            });
            if (list.length > 0x186) break collect;
          }
          off = machine.u16(t);
        }
      }
    }
    tbl += 2;
  }
  // stale depth: the record slot's previous contents (0x21089C + 12*i + 8)
  for (const r of list) if (r.depth === null) stats.staleDepth++, r.depth = machine.view.getUint32(machine.offset(machine.g.x21089c + r.slot * 12 + 8, 4), true);
  // bubble sort, unsigned ascending, swapping only when strictly smaller
  const n = list.length;
  if (n > 1) {
    let sorted;
    do {
      sorted = true;
      for (let j = 0; j < n - 1; j++) {
        if (list[j + 1].depth >= list[j].depth) continue;
        const tmp = list[j]; list[j] = list[j + 1]; list[j + 1] = tmp;
        sorted = false;
      }
    } while (!sorted);
  }
  return list;
}

// [WF] MAIN 0x1F7836(x, ax2, y, ay2, z, sx0, sy0, sx1, sy1, 0): redraw the map
// blocks in front of a sprite over it, cell by cell, from the tile ring.
function occlude(c, machine, map, ring, back, a, stats) {
  if (!(machine.u8(machine.g.x218135) & 2)) return; // [WF] MAIN 0x1F7842
  const w16 = (v) => v & 0xffff;
  const ax = s16(a.sx0) >> 5, cx = s16(a.sx1) >> 5; // sar ax,5 / sar cx,5
  const bxr = s16(a.sy0) >> 4, dx = s16(a.sy1) >> 4; // sar bx,4 / sar dx,4
  const ncols = w16(cx - ax + 1); // [ebp-0xA]
  let nrows = w16(dx - bxr + 1); // [ebp-0xC]
  const colOff = ax * 4; // [ebp-4] (movsx; shl 2)
  let rowOff = bxr * 0x500; // [ebp-8]
  let edi = nrows + 1; // movzx edi,bx; inc edi
  const sub = w16((nrows << 7) + a.z - 0x100); // shl bx,7; add bx,z; sub bx,0x100
  if ((a.x & 0xff) + (a.y & 0xff) >= 0x100) edi--; // 0x1F78AE..0x1F78C2
  let x1 = w16(a.x - sub), y1 = w16(a.y - sub); // sub [ebp+8],bx / sub [ebp+0x10],bx
  edi = (edi & 0xffff0000) | w16(edi + (((s16(w16(a.z + 0x7f)) >> 7) << 4) & 0xffff)); // add ax,0x7F; sar 7; shl 4; add di,ax
  x1 = w16(x1 + a.ax2); y1 = w16(y1 + a.ay2);
  const ringCol = machine.view.getUint32(machine.offset(machine.g.x214ae8, 4), true);
  const ringRow = machine.view.getUint32(machine.offset(machine.g.x214ae4, 4), true);
  const mask = new Uint8Array(64);
  for (;;) {
    const zv = machine.u8(machine.g.x20e80c + edi); // movzx ax,byte [edi+0x20E80C]
    edi--;
    if (rowOff >= 0) {
      if (rowOff >= 0x7d00) return; // jnl 0x1F795B
      occludeRow(c, map, ring, back, x1, y1, ncols, zv, colOff, rowOff, ringCol, ringRow, mask, stats);
    }
    x1 = w16(x1 + 0x80); y1 = w16(y1 + 0x80); rowOff += 0x500;
    nrows = w16(nrows - 1);
    if (s16(nrows) <= 0) return; // dec word [ebp-0xC]; jg
  }
}

// [WF] MAIN 0x1F7963(x, y, n, count, colB, rowB)
function occludeRow(c, map, ring, back, x, y, n, count, colB, rowB, ringCol, ringRow, mask, stats) {
  const si = ((s16(x) >> 8) + ((s16(y) >> 8) << 7)) & 0xffff;
  let esi = si * 4;
  const cx = x & 0xff, dx = y & 0xff;
  const idx = (cx + dx >= 0x100 ? 8 : 0) + (cx >= dx ? 4 : 0); // table 0x1F79C2
  let odd = false;
  if (idx === 4) odd = true;
  else if (idx === 8) { esi += 0x200; odd = true; }
  else if (idx === 12) esi += 4;
  const draw = (r) => {
    let ra = ringCol * 4 + colB; // [0x214AE8]*4 + colB, wrap 0x40
    if (ra >= 0x40) ra -= 0x40;
    let rb = ringRow * 0x500 + rowB; // [0x214AE4]*0x500 + rowB, wrap 0x7D00
    if (rb >= 0x7d00) rb -= 0x7d00;
    const src = ra + rb, dst = PAD + colB + rowB + 0x10;
    stats.occlude[r.full]++;
    if (r.full === 1) { // [WF] MAIN 0x1F7543: plain copy of the 16 cell lines
      for (let y2 = 0; y2 < 16; y2++) for (let p = 0; p < 4; p++) for (let j = 0; j < 4; j++)
        back[dst + p * PLANE + y2 * LINE + j] = ring[src + p * PLANE + y2 * LINE + j];
    } else { // [WF] MAIN 0x1F6FC8: back = (back & ~mask) | (ring & mask)
      for (let y2 = 0; y2 < 16; y2++) for (let j = 0; j < 4; j++) {
        const mk = mask[y2 * 4 + j];
        for (let p = 0; p < 4; p++) {
          const o = dst + p * PLANE + y2 * LINE + j;
          back[o] = (back[o] & ~mk & 0xff) | (ring[src + p * PLANE + y2 * LINE + j] & mk);
        }
      }
    }
  };
  for (;;) {
    if (colB >= 0x40) return; // cmp [ebp+0x18],0x40; jnl
    if (colB >= 0) {
      const r = occlusionCheck(c, map, odd ? c.occOdd : c.occEven, esi, count, mask);
      if (r.hits !== 0) draw(r);
    }
    colB += 4;
    if (odd) esi += -0x1fc;
    odd = !odd;
    n = (n - 1) & 0xffff;
    if (n === 0) return;
  }
}

// ---------------------------------------------------------------------------
// Public entry: the world view as indexed pixels.
//   machine: Machine (MAIN data region at the drawing pass)
//   assets:  loadAssets() result plus { sprData: HSPR-0.DAT, sprTab: HSPR-0.TAB,
//            palette: HPALnn.DAT (768 bytes) }
//   exe:     mainImage(MAIN.EXE)
//   options.dac: 48-byte DAC override (e.g. all zero before 0x200166 has
//            uploaded the mission palette, see paletteFile below)
//   options.cursor: see drawCursor
//   options.stats: optional path-counter sink (newStats())
// Returns { width: 512, height: 400, pixels: Uint8Array (0..15), palette:
// Uint8Array(48) of 6-bit DAC values, back: planar back buffer }.
export function render(machine, assets, exe, options = {}) {
  const c = bind(exe, assets);
  c.occEven ??= decodeOcclusionCheck(exe, 0x1f832c); // [WF] MAIN 0x1F832C
  c.occOdd ??= decodeOcclusionCheck(exe, 0x1f9166); // [WF] MAIN 0x1F9166
  const map = mapOf(c, assets, machine.level.u16(113960));
  const ring = options.ring ?? renderTileRing(machine, assets, exe);
  const back = new Uint8Array(4 * PLANE + 2 * PAD);
  // [WF] MAIN 0x1D1F40 / 0x20399C: ring cell (C+col, R+row) -> back cell (C, R), x from byte 16
  const ringCol = machine.view.getUint32(machine.offset(machine.g.x214ae8, 4), true);
  const ringRow = machine.view.getUint32(machine.offset(machine.g.x214ae4, 4), true);
  for (let R = 0; R < 25; R++) for (let C = 0; C < 16; C++) {
    const src = ((C + ringCol) & 15) * 4 + ((R + ringRow) % 25) * 0x500;
    const dst = PAD + 0x10 + C * 4 + R * 0x500;
    for (let p = 0; p < 4; p++) for (let y = 0; y < 16; y++) for (let j = 0; j < 4; j++)
      back[dst + p * PLANE + y * LINE + j] = ring[src + p * PLANE + y * LINE + j];
  }
  const stats = options.stats ?? newStats();
  const blit = makeBlitter(c, machine, back, stats, options.blitImpl);
  const tab = new DataView(assets.sprTab.buffer, assets.sprTab.byteOffset, assets.sprTab.byteLength);
  const FRA = assets.fra, fv = new DataView(FRA.buffer, FRA.byteOffset, FRA.byteLength);
  const ev = new DataView(assets.ele.buffer, assets.ele.byteOffset, assets.ele.byteLength);
  const sprite = (o, x, y, flip) => { // 0x200F22 with the TAB record [0x209344] + o (byte offset)
    blit(x, y, assets.sprTab[o + 4], assets.sprTab[o + 5], assets.sprData, tab.getUint32(o, true), flip);
  };
  // ---- 0x1D1744..0x1D1CCE: per draw-list record ----
  for (const rec of drawList(machine, exe, stats)) {
    const t = rec.t;
    const frame = machine.u16(t + 0x10) * 8;
    const w = FRA[frame + 2], h = FRA[frame + 3];
    let minX = 0xff, minY = 0xff; // EDI, [ESP+0x20]
    const z = machine.i16(t + 8);
    let tile;
    if (z >= 0x600 || z < 0) tile = 3; // 0x1D1791..0x1D179D
    else { // 0x1D17A4..0x1D180B: column byte under the thing
      const ty = Math.trunc((machine.i16(t + 6) % 0x6000) / 256);
      const tx = (machine.i16(t + 4) & 0xff00) >> 8;
      const col = 12 + map.view.getUint32(12 + ((ty << 7) + tx) * 4, true);
      tile = map.bytes[col + Math.trunc(z / 128)];
    }
    const type = machine.u8(t + 0x18);
    if (type === 2 && tile === 3) tile = 0; // 0x1D1813..0x1D1826
    // 0x1D1828..0x1D1845: tile 4 or not a remapped person -> plain path 0x1D19A0
    const remapBase = tile !== 4 && type === 1 && (machine.u8(t + 0x1c) & 2) ? (stats.remap++, remap(machine, t)) : -1;
    let e = fv.getUint16(frame, true) * 10;
    while (e > 0) { // CMP EBX,[0x209370]; JBE
      const spr = ev.getUint16(e, true);
      let rec6 = -1; // TAB byte offset, -1 = not above [0x209344]
      if (remapBase >= 0) {
        const q = (Math.trunc(spr / 6) - 0x29) & 0xffff; // idiv 6; sub eax,0x29; cmp ax,8; jnc
        if (q < 8) rec6 = (remapBase + (q & 7)) * 6; // ((g8 + 0x461) + (q & 7)) * 6 + [0x209344]
        else if (spr !== 0) rec6 = spr; // [0x209344] + [ebx] > [0x209344]
      } else if (spr !== 0) rec6 = spr;
      if (rec6 >= 0) {
        const ex = ev.getInt16(e + 2, true), ey = ev.getInt16(e + 4, true);
        if (s16(minX) > ex) minX = ex & 0xffff; // cmp di,dx; jng
        if (ey < s16(minY)) minY = ey & 0xffff; // cmp dx,cx; jnl
        // 0x1D192F / 0x1D19F2: tile 4 -> no draw; 0x1D1936..0x1D194C: movsx di + movsx sx + w >= 0x80
        if (tile !== 4 && s16(minX) + s16(rec.sx) + w >= 0x80)
          sprite(rec6, s16(rec.sx + ex), s16(rec.sy + ey), ev.getUint16(e + 6, true)); // 0x1D196E / 0x1D1A39
      }
      e = ev.getUint16(e + 8, true) * 10;
    }
    // ---- 0x1D1C31..0x1D1CC3: occlusion ----
    if (!(machine.u8(t + 0xa) & 2) && tile !== 3 && tile !== 4) {
      const sx0 = (rec.sx + minX - 0x80) & 0xffff; // [esi+4]
      const sy0 = (rec.sy + minY) & 0xffff; // [esi+6]
      const hy = (h + s16(minY)) * 8, mx4 = s16(minX) * 4; // (h+minY)<<3, edi<<2
      occlude(c, machine, map, ring, back, {
        x: machine.u16(t + 4), ax2: s16(hy + mx4), y: machine.u16(t + 6), ay2: s16(hy - mx4),
        z: machine.i16(t + 8), sx0, sy0, sx1: s16(sx0 + w), sy1: s16(sy0 + h),
      }, stats);
    }
  }
  agentMarkers(machine, assets, sprite); // 0x1E1110 -> 0x1D1CE0
  // [WF] MAIN 0x1E1159 -> 0x20035F: the panel buffer [0x2093A4] overwrites bytes 0..15
  // of all 400 lines (x 0..127); not modelled here (outside the world view).
  // [WF] MAIN 0x1E12B4..0x1E12D8: clip (0,0,0x280,0x190), then 0x1F5D9C(0, 0x18F, 0x80, 0):
  // vertical line x = 128, lines 0..399, colour 0 (0x1F6DA0 table[0] = 0x1F6DE7:
  // AND every plane with ~(0x80 >> (x & 7)) per line).
  if (machine.u8(machine.g.x218135) & 2) vline(machine, back, 0, 0x18f, 0x80, 0); // 0x1F5E0E
  // [WF] MAIN 0x1D12F0 (next pass): mouse cursor drawn into the back buffer
  // just before the dirty cells are copied to VGA.
  // options.cursor = { x, y, record }: mouse position [0x2093C0]/[0x2093C2] and
  // cursor record [0x209354] at the moment the cursor is drawn.
  if (options.cursor) drawCursor(machine, options.cursor, assets, blit, back, stats);
  // planar back buffer -> indexed pixels of the world view (x 128..639, y 0..399)
  const pixels = new Uint8Array(512 * 400);
  for (let y = 0; y < 400; y++) for (let x = 0; x < 512; x++) {
    const X = x + 128, o = PAD + y * LINE + (X >> 3), bit = 0x80 >> (X & 7);
    let v = 0;
    for (let p = 0; p < 4; p++) if (back[o + p * PLANE] & bit) v |= 1 << p;
    pixels[y * 512 + x] = v;
  }
  return { width: 512, height: 400, pixels, palette: options.dac ?? assets.palette.slice(0, 48), back: back.subarray(PAD, PAD + 4 * PLANE) };
}

// [WF] MAIN 0x1D184B..0x1D1898: colour-remapped people (type 1, +0x1C & 2):
// first TAB index = byte [0x2124DB + 1047 * (ped / 8)] * 8 + 0x461.
function remap(machine, t) {
  const ped = Math.trunc((t - machine.g.x220140) / 0x5c); // sub eax,0x220140; idiv 0x5C
  const g = Math.trunc(ped / 8); // sar/shl/sbb/sar: signed division by 8
  // BUILD: stride
  return machine.u8((machine.g.x2124cc + 0xf) + g * 1047) * 8 + 0x461; // ((g*33)*4 - g)*8 - g = 1047g
}

// [WF] MAIN 0x1D1CE0(base, sel) blits only: agent number markers above agents
// base..base+3 (called from 0x1E1110 at 0x1E1151 with [0x212581+o]).
function agentMarkers(machine, assets, sprite) {
  const o = machine.i16(machine.g.x214b46) * 1047; // [WF] MAIN 0x1E1114..0x1E1132 player stride
  // BUILD: stride
  const base = machine.u8((machine.g.x2124cc + 0xb5) + o);
  const vx = (machine.u16(machine.g.x218030) << 7) & 0xffff, vy = (machine.u16(machine.g.x218032) << 7) & 0xffff;
  const fv = new DataView(assets.fra.buffer, assets.fra.byteOffset, assets.fra.byteLength);
  const ev = new DataView(assets.ele.buffer, assets.ele.byteOffset, assets.ele.byteLength);
  const sta = new DataView(assets.sta.buffer, assets.sta.byteOffset, assets.sta.byteLength);
  for (let i = 0; i < 4; i++) {
    const ped = machine.g.x220140 + (base + i) * 0x5c;
    if (!(machine.u8(ped + 0x1d) & 4) || (machine.u8(ped + 0xb) & 1)) continue; // 0x1D1DA7 / 0x1D1DB1
    const ax = s16(machine.u16(ped + 4) - vx), ay = s16(machine.u16(ped + 6) - vy);
    const sx = s16(((ax - ay) >> 3) + 0x80);
    const sy = s16(((Math.trunc((ax + ay) / 2) - machine.i16(ped + 8)) >> 3) - 0x10);
    let frame = machine.u16(machine.g.x207f28 + 2 * i);
    if (frame === 0) frame = sta.getUint16(0xf3e + 2 * i, true); // 0x1D1DBD..0x1D1DD5
    let e = fv.getUint16(frame * 8, true) * 10;
    while (e > 0) {
      const spr = ev.getUint16(e, true);
      if (spr !== 0)
        sprite(spr, s16(sx + ev.getInt16(e + 2, true)), s16(sy + ev.getInt16(e + 4, true)), ev.getUint16(e + 6, true)); // 0x1D1EB2
      e = ev.getUint16(e + 8, true) * 10;
    }
  }
}

// [WF] MAIN 0x1D91BC..0x1D9200: the mission palette file. If [0x214B75] is set,
// "data/hpal01.dat" (0x204224); else sprintf("data/hpal%02d.dat" (0x204234),
// byte [0x2081A0 + [0x214B5E]]). Loaded by 0x1CF1D0 to [0x2093A8]; 0x200166
// uploads its first 0x30 bytes (16 DAC entries) after identity attribute
// registers (INT 10h AX=1000h, BL=BH=0..15) in modes 2/4.
export function paletteFile(machine, exe) {
  if (machine.u8(machine.g.x214b75)) return "HPAL01.DAT";
  const n = machine.u8(machine.g.x2081a0 + machine.u16(machine.g.x214b5e));
  return `HPAL${String(n).padStart(2, "0")}.DAT`;
}

// [WF] MAIN 0x1F5D9C(y0, y1, x, colour): vertical line clipped to the rect at
// 0x2093B0 (x0, y0, x1, y1 as set by 0x1CF3A0), planar mode 2 only.
function vline(machine, back, a, b, x, colour) {
  const clip = [0, 0, 0x280, 0x190]; // [0x2093B0..0x2093BC] as set at 0x1E12C2
  let y0 = a, y1 = b + 1; // inc ebx
  if (!(y0 < y1)) { const t = y0; y0 = y1; y1 = t; } // cmp eax,ebx; jl / xchg
  if (x >= clip[2] || x < 0 || y0 >= clip[3]) return;
  if (y0 < 0) y0 = 0;
  if (y1 < 0) return;
  if (y1 >= clip[3]) y1 = clip[3];
  y0 += clip[1]; y1 += clip[1]; x += clip[0];
  const n = y1 - y0;
  if (n <= 0) return;
  if (colour !== 0) throw new Error("0x1F6DA0: only colour 0 (table entry 0x1F6DE7) is ported");
  const bit = 0x80 >> (x & 7);
  let o = PAD + y0 * LINE + (x >> 3);
  for (let i = 0; i < n; i++, o += LINE) for (let p = 0; p < 4; p++) back[o + p * PLANE] &= ~bit & 0xff; // and [esi+plane],bx (high byte 0xFF)
}

// [WF] MAIN 0x1D1342..0x1D1370 + 0x1F568E: cursor. Mode 2 position from
// 0x1F5353 (x-0x10 wrapped by +0x280 when negative, y-0x10); sprite = the
// HPOINTER.TAB record [0x209354] after the load pass 0x1DBC90 (data at
// HPOINTER.DAT + offset + 0x14, height 0x20); flip 0 (push 0 at 0x1F56DE).
// When x >= 0x270 the leftmost dword of 17 lines from y is saved (0x200D17)
// and restored (0x200CB4) around the draw (the cursor wraps into the next line).
function drawCursor(m, cursor, assets, blit, back, stats) {
  const mx = cursor.x & 0xffff, my = cursor.y & 0xffff;
  const mode = m.u8(m.g.x218135);
  if (mode !== 2) throw new Error("cursor: only video mode 2 is ported");
  let x = s16(mx - 0x10);
  if (x < 0) x = s16(x + 0x280);
  const y = s16(my - 0x10);
  const rec = cursor.record - m.view.getUint32(m.offset(m.g.x209338, 4), true); // [0x209354] - [0x209338]
  const tab = assets.pointerTab;
  const off = tab[rec] | (tab[rec + 1] << 8) | (tab[rec + 2] << 16) | (tab[rec + 3] << 24);
  const w = tab[rec + 4], h = 0x20; // 0x1DBC90 mode 2: +5 = 0x20
  const save = [];
  const wrap = mx >= 0x270;
  if (wrap) stats.cursorWrap++;
  if (wrap) for (let i = 0, yy = my; i < 0x11 && yy < 0x190; i++, yy++) for (let p = 0; p < 4; p++) save.push(back.slice(PAD + yy * LINE + p * PLANE, PAD + yy * LINE + p * PLANE + 4));
  blit(x, y, w, h, assets.pointerData, off + 0x14, 0);
  if (wrap) for (let i = 0, k = 0, yy = my; i < 0x11 && yy < 0x190; i++, yy++) for (let p = 0; p < 4; p++) back.set(save[k++], PAD + yy * LINE + p * PLANE);
}
