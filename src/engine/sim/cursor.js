// Port of MAIN 0x1C5ED0 (mission-loop call at 0x1C4301) and its callee
// 0x1FE366 (pixel pick against map tile masks). Drafted by a subagent ([WF]
// tags), integrated by the main session; exercised paths [PROVEN] by
// tools/replay-segment.js (ledger).
//
// What it computes: the world cell/position under the mouse cursor.
//   0x214ADC u32  picked cell = z*0x3000 + y*0x80 + x (0 when nothing picked)
//   0x214B48 u16  which tile face was hit (0..5), written only on a hit
//   0x214B4C u16  cursor world z  = (cell / 0x3000) * 128 + 0x80
//   0x214B50 u16  cursor world x  (tile*256 + sub-tile offset)
//   0x214B4E u16  cursor world y
//   0x214B3E u16  surface class code under the cursor (from COL01 tile class)
// 0x214B4C/4E/50 are read by 0x1E1640 (called from 0x1E08B0) when a click is
// turned into an order (see NOTES.md).
//
// Inputs: mouse 0x2093C0/0x2093C2 (u16), view 0x218030/0x218032 (i16),
// map flags byte 0x218135, [0x209388] column pointers (modelled by
// ctx.mapFor(level u16 113960)), [0x214AF0] COL01 (ctx.peds.col) and
// [0x209390] -> HBLK01.DAT. The HBLK01 identity is a [WF] lead: the file table
// at 0x207FC8 pairs "data/hblk01.dat" with 0x209390 (Ghidra read_memory), but
// the heap copy was not compared live.
//
// The 0x1FE366 check sequence (75 unrolled blocks in two chains) is decoded at
// runtime from the user's MAIN.EXE code bytes, so no table is copied here.

const MAP_ID = 113960;
// HBLK01.DAT copy behind [0x209390] ([PROVEN] ledger), supplied as ctx.hblk.
const hblkBytes = (ctx) => ctx.hblk;

// ---- 0x1FE366 block decoder -------------------------------------------------
// Block layout (bytes at 0x1FE40E, 0x1FE477, ...):
//  8B DE              MOV EBX,ESI
//  81 C3 k32          ADD EBX,K
//  2B 1D 88 93 20 00  SUB EBX,[0x209388]
//  81 FB 00 C0 00 00  CMP EBX,0xC000 ; 7D r8 | 0F 8D r32  JGE next
//  83 FB 00           CMP EBX,0      ; 7C r8 | 0F 8C r32  JL next
//  8B 9E k32          MOV EBX,[ESI+K]
//  0F B6 5B t | 0F B6 1B   MOVZX EBX,byte [EBX+T]
//  83 FB 04           CMP EBX,4      ; 7E r8 | 0F 8E r32  JLE next
//  6B DB 18           IMUL EBX,EBX,0x18
//  03 1D 90 93 20 00  ADD EBX,[0x209390]
//  8B 5B f | 8B 1B    MOV EBX,[EBX+F]
//  83 FB 00           CMP EBX,0      ; 74 r8 | 0F 84 r32  JZ next
//  03 1D 90 93 20 00  ADD EBX,[0x209390]
//  85 04 19           TEST [ECX+EBX],EAX ; 75 r8 | 0F 85 r32  JNZ next
//  2B 35 88 93 20 00  SUB ESI,[0x209388]
//  C1 EE 02           SHR ESI,2
//  81 C6 d32          ADD ESI,D
//  89 35 DC 4A 21 00  MOV [0x214ADC],ESI
//  66 C7 05 48 4B 21 00 r16   MOV word [0x214B48],R
//  E9 r32 | EB r8     JMP 0x20015E
// Decoded per executable image (the build's absolute operands come from exe.g).
const decoded = new WeakMap();
function decodeChains(exe) {
  if (decoded.has(exe)) return decoded.get(exe);
  const le = (a) => [a & 0xff, (a >>> 8) & 0xff, (a >>> 16) & 0xff, a >>> 24];
  const A88 = le(exe.g.x209388), A90 = le(exe.g.x209390), ADC = le(exe.g.x214adc), B48 = le(exe.g.x214b48);
  const decode = (start, end) => {
    const code = exe.bytes(start, end - start);
    let p = 0;
    const blocks = [];
    const u32 = () => { const v = code[p] | (code[p + 1] << 8) | (code[p + 2] << 16) | (code[p + 3] << 24); p += 4; return v >>> 0; };
    const i32 = () => u32() | 0;
    const expect = (...bytes) => {
      for (const b of bytes) {
        if (code[p] !== b) throw new Error(`0x1FE366 decode: unexpected byte 0x${code[p]?.toString(16)} at 0x${(start + p).toString(16)}`);
        p++;
      }
    };
    const jcc = (short, near) => {
      if (code[p] === short) { p += 2; return; }
      if (code[p] === 0x0f && code[p + 1] === near) { p += 6; return; }
      throw new Error(`0x1FE366 decode: expected Jcc at 0x${(start + p).toString(16)}`);
    };
    const i8 = () => { const v = (code[p] << 24) >> 24; p++; return v; };
    // r/m operand [base+disp] with mod 00/01/10 and the given base register field
    const rmDisp = (op, reg, base) => {
      const m = code[p];
      if ((m & 7) !== base || ((m >> 3) & 7) !== reg) throw new Error(`0x1FE366 decode: ${op} modrm 0x${m.toString(16)} at 0x${(start + p).toString(16)}`);
      p++;
      const mod = m >> 6;
      if (mod === 0) return 0;
      if (mod === 1) return i8();
      if (mod === 2) return i32();
      throw new Error(`0x1FE366 decode: ${op} register form at 0x${(start + p).toString(16)}`);
    };
    const addImm = (reg) => { // ADD r32,imm (81 /0 id | 83 /0 ib)
      if (code[p] === 0x81 && code[p + 1] === (0xc0 | reg)) { p += 2; return i32(); }
      if (code[p] === 0x83 && code[p + 1] === (0xc0 | reg)) { p += 2; return i8(); }
      throw new Error(`0x1FE366 decode: expected ADD at 0x${(start + p).toString(16)}`);
    };
    while (code[p] === 0x8b && code[p + 1] === 0xde) {
      const at = start + p;
      expect(0x8b, 0xde); const k = addImm(3);
      expect(0x2b, 0x1d, ...A88, 0x81, 0xfb, 0x00, 0xc0, 0x00, 0x00); jcc(0x7d, 0x8d);
      expect(0x83, 0xfb, 0x00); jcc(0x7c, 0x8c);
      expect(0x8b); if (rmDisp("MOV EBX,[ESI+K]", 3, 6) !== k) throw new Error(`0x1FE366 decode: K mismatch at 0x${at.toString(16)}`);
      expect(0x0f, 0xb6); const t = rmDisp("MOVZX EBX,[EBX+T]", 3, 3);
      expect(0x83, 0xfb, 0x04); jcc(0x7e, 0x8e);
      expect(0x6b, 0xdb, 0x18, 0x03, 0x1d, ...A90, 0x8b);
      const f = rmDisp("MOV EBX,[EBX+F]", 3, 3);
      expect(0x83, 0xfb, 0x00); jcc(0x74, 0x84);
      expect(0x03, 0x1d, ...A90, 0x85, 0x04, 0x19); jcc(0x75, 0x85);
      expect(0x2b, 0x35, ...A88, 0xc1, 0xee, 0x02); const d = addImm(6) >>> 0;
      expect(0x89, 0x35, ...ADC, 0x66, 0xc7, 0x05, ...B48);
      const r = code[p] | (code[p + 1] << 8); p += 2;
      if (code[p] === 0xe9) p += 5; else if (code[p] === 0xeb) p += 2; else throw new Error(`0x1FE366 decode: expected JMP at 0x${(start + p).toString(16)}`);
      blocks.push({ at, k, t, f, d, r });
    }
    if (code[p] !== 0xe9 && code[p] !== 0xeb) throw new Error(`0x1FE366 decode: chain ends with 0x${code[p]?.toString(16)} at 0x${(start + p).toString(16)}`);
    return blocks;
  };
  // Chain A follows the prologue at 0x1FE3F5..0x1FE40D, chain B 0x1FF2A7..0x1FF2BF
  // (both: EAX = bswap(0x80000000 ror CL), ECX = arg4 * 0x14).
  const chains = { a: decode(0x1fe40e, 0x1ff2a7), b: decode(0x1ff2c0, 0x20014a) };
  decoded.set(exe, chains);
  return chains;
}

const bswap = (v) => (((v & 0xff) << 24) | ((v & 0xff00) << 8) | ((v >>> 8) & 0xff00) | (v >>> 24)) >>> 0;

// 0x1FE366(arg1 = world x*8, arg2 = world y*8, arg3 = pixel column 0..31, arg4 = pixel row 0..15)
function pick(machine, ctx, a1, a2, a3, a4) {
  if (!(machine.u8(machine.g.x218135) & 2)) return; // 0x1FE36E: TEST [0x218135],2 / JZ 0x20014A (tail writes nothing)
  const map = ctx.mapFor(machine.level.u16(MAP_ID));
  const h = hblkBytes(ctx);
  const hv = new DataView(h.buffer, h.byteOffset, h.byteLength);
  const { a, b } = decodeChains(ctx.exe);
  // 0x1FE37B..0x1FE3A1: 16-bit SAR/SHL, SI = (x>>8) + ((y>>8)<<7)
  const s16 = (v) => (v << 16) >> 16;
  const col = (s16(a1) >> 8) + (((s16(a2) >> 8) << 7) & 0xffff);
  let esi = ((col & 0xffff) * 4) >>> 0; // relative to [0x209388]
  const cx = a1 & 0xff, dx = a2 & 0xff;
  const sel = ((s16((cx + dx) & 0xffff) >= 0x100) ? 8 : 0) + (s16(cx) >= s16(dx) ? 4 : 0);
  // jump table 0x1FE3D7: 0 -> 0x1FE3F5 (A), 4 -> 0x1FF2A7 (B), 8 -> 0x1FE3E7 (ESI+=0x200, B), 12 -> 0x1FE3F2 (ESI+=4, A)
  let blocks;
  if (sel === 0) blocks = a;
  else if (sel === 4) blocks = b;
  else if (sel === 8) { esi = (esi + 0x200) >>> 0; blocks = b; }
  else { esi = (esi + 4) >>> 0; blocks = a; }
  const mask = bswap((0x80000000 >>> (a3 & 31)) >>> 0); // MOV EAX,0x80000000; ROR EAX,CL; XCHG/ROL16/XCHG
  const row = (a4 & 0xffff) * 0x14;
  for (const blk of blocks) {
    const rel = (esi + blk.k) | 0;
    if (rel >= 0xc000 || rel < 0) continue;
    if (rel & 3) throw new Error(`0x1FE366: unaligned column slot ${rel} (block 0x${blk.at.toString(16)})`);
    const ptr = map.columnPointer(rel >> 2, blk.at);
    const tile = map.byte(ptr + blk.t, blk.at);
    if (tile <= 4) continue;
    const off = hv.getUint32(tile * 0x18 + blk.f, true);
    if (off === 0) continue;
    if (hv.getUint32(off + row, true) & mask) continue;
    machine.view.setUint32(machine.offset(machine.g.x214adc, 4), ((esi >>> 2) + blk.d) >>> 0, true);
    machine.setU16(machine.g.x214b48, blk.r & 0xffff);
    return;
  }
}

// ---- 0x1C5ED0 ---------------------------------------------------------------
// Upper 16 bits of EAX at 0x1C5EE4 are the caller's; they only reach bits above
// bit 15 of values that are stored as words, so they are modelled as 0.
export function cursorPick(machine, ctx) {
  const u32 = (a) => machine.view.getUint32(machine.offset(a, 4), true);
  const s16 = (v) => (v << 16) >> 16;
  const mx = machine.u16(machine.g.x2093c0), my = machine.u16(machine.g.x2093c2);
  let t = ((mx - 0x80) & ~0xffff) | ((mx - 0x80) & 0x1f); // [ESP+4] (0x1C5EE4..0x1C5EF4)
  let e = my & 0xf; // EDI (0x1C5EF8..0x1C5EFF)
  const arg4 = e, arg3 = t & 0x1f;
  machine.view.setUint32(machine.offset(machine.g.x214adc, 4), 0, true); // 0x1C5F0D
  const half = (mx - 0x80) >> 1; // SAR EAX,1 (signed 32)
  const arg2 = s16((((machine.i16(machine.g.x218032) << 4) + (my - half)) * 8) & 0xffff); // 0x1C5F16..0x1C5F3F
  const arg1 = s16((((machine.i16(machine.g.x218030) << 4) + (my + half)) * 8) & 0xffff); // 0x1C5F41..0x1C5F6E
  pick(machine, ctx, arg1 & 0xffff, arg2 & 0xffff, arg3, arg4);
  const v = u32(machine.g.x214adc);
  let esi = (((v >>> 7) % 0x60) << 8) >>> 0; // 0x1C5F75..0x1C5F93
  let ebx = ((v & 0x7f) << 8) >>> 0; // 0x1C5F99..0x1C5FAB
  machine.setU16(machine.g.x214b4c, ((Math.trunc(v / 0x3000) << 7) + 0x80) & 0xffff); // 0x1C5F97..0x1C5FBA
  const face = machine.u16(machine.g.x214b48); // 0x1C5FB3 (read after the call)
  if (face <= 5) {
    // jump table 0x1C5E70
    switch (face) {
      case 0: t = t - 0x20; break; // 0x1C5FF2
      case 1: e = e + 0x10; t = t - 0x20; break; // 0x1C5FE7
      case 2: e = e + 0x20; t = t - 0x20; break; // 0x1C5FF0
      case 3: break; // 0x1C5FFF
      case 4: e = e + 0x10; break; // 0x1C5FF8
      case 5: e = e + 0x20; break; // 0x1C5FFD
    }
  }
  // 0x1C5FFF..0x1C6077
  const l8 = ((t + 2 * e) << 2) | 0; // [ESP+8]
  const lC = ((2 * e - t) << 2) | 0; // [ESP+0xC]
  const ty = Math.trunc((esi & 0xffff) % 0x6000 / 256); // IDIV 0x6000, signed /256 (non-negative here)
  const tx = ((ebx & 0xff00) >> 8); // XOR AL,BL then signed /256 of a non-negative word
  const z = Math.trunc((((machine.u16(machine.g.x214b4c) - 1) | 0)) / 128); // DEC EDX; signed /128
  const map = ctx.mapFor(machine.level.u16(MAP_ID));
  const cls = ctx.peds.col[map.byte(map.columnPointer(((ty << 7) + tx), 0x1c607b) + z, 0x1c607f)]; // [0x214AF0]
  if (cls <= 0x10) {
    let code;
    // jump table 0x1C5E88 (17 entries)
    switch (cls) {
      case 0: case 16: code = 0; break; // 0x1C60AE
      case 1: case 2: case 3: case 4: case 5: case 14: code = 3; break; // 0x1C60B5/CA/DF/F1; 5,14 -> 0x1C60F8
      case 6: case 7: case 8: case 9: case 11: case 15: code = 4; break; // 0x1C6112
      case 10: code = 2; break; // 0x1C613D
      case 12: code = 1; break; // 0x1C614F
      case 13: code = 5; break; // 0x1C612B
    }
    // every target ends with EBX = [ESP+8] + EBX, ESI = [ESP+0xC] + ESI
    ebx = (ebx + l8) >>> 0;
    esi = (esi + lC) >>> 0;
    machine.setU16(machine.g.x214b3e, code);
  }
  machine.setU16(machine.g.x214b4e, esi & 0xffff); // 0x1C615E
  machine.setU16(machine.g.x214b50, ebx & 0xffff); // 0x1C6165
}
