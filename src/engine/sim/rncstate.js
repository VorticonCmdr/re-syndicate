// Register-exact port of MAIN's RNC unpacker 0x1F0AD4 (its Huffman tables and
// bit-reader state live in the data region at 0x20FE60..0x20FFF1). Drafted by
// a subagent ([WF]); checked via tools/replay-start.js.
// [WF] Register-level port of MAIN's RNC method-1 unpacker 0x1F0AD4 (called
// in place as unpack(buf, buf) by the file loaders 0x1CEDA0 and 0x1CF1D0).
// Its working state lives in MAIN's data region and survives the call, so the
// port reproduces it byte for byte:
//   0x20FE60  raw-length Huffman table   (16 x {mask u16, code u16}, then
//   0x20FEE0  distance Huffman table      16 x {symbol u8, bits u8} at +0x40)
//   0x20FF60  length Huffman table
//   0x20FFE0  u32 unpacked size, 0x20FFE4 u32 packed size
//   0x20FFEA  u16 symbols left in block, 0x20FFEC u16 bit buffer,
//   0x20FFEE  u16 next word, 0x20FFF0 u8 blocks left, 0x20FFF1 u8 bit count
// Table entries beyond a block's symbol count keep their previous contents
// (only matched lengths are stored, [WF] MAIN 0x1F0D6C..0x1F0DB5), so every
// unpack between two states must be replayed in order.
//
// mem: { u8(a), setU8(a, v), u16(a), setU16(a, v) } over linear addresses;
// the caller maps the heap buffer and MAIN's data region. The table builder's
// 16-byte length scratch lives on the (dead) stack and is kept local here.
// T_RAW = g.x20fe60, T_DIST = g.x20fee0, T_LEN = g.x20ff60
// UNP = g.x20ffe0, PAK = g.x20ffe4, CNT = g.x20ffea, BUF = g.x20ffec, NXT = g.x20ffee, BLK = g.x20fff0, BITS = g.x20fff1
const mask = (n) => ((1 << (n & 0x1f)) - 1) & 0xffff; // MOV DX,1 / SHL DX,CL / DEC DX (16-bit)
const shr16 = (v, n) => ((n & 0x1f) >= 16 ? 0 : (v & 0xffff) >>> (n & 0x1f));
const shl16 = (v, n) => ((n & 0x1f) >= 16 ? 0 : (v << (n & 0x1f)) & 0xffff);
const ror16 = (v, n) => { const c = (n & 0x1f) % 16; return c === 0 ? v & 0xffff : (((v & 0xffff) >>> c) | (v << (16 - c))) & 0xffff; };
const rol16 = (v, n) => { const c = (n & 0x1f) % 16; return c === 0 ? v & 0xffff : (((v << c) | ((v & 0xffff) >>> (16 - c))) & 0xffff); };

export function unpack1F0AD4(mem, src, dst) {
  const u32be = (a) => ((mem.u8(a) << 24) | (mem.u8(a + 1) << 16) | (mem.u8(a + 2) << 8) | mem.u8(a + 3)) >>> 0;
  const setU32 = (a, v) => { mem.setU16(a, v & 0xffff); mem.setU16(a + 2, (v >>> 16) & 0xffff); };
  const getU32 = (a) => (mem.u16(a) | (mem.u16(a + 2) << 16)) >>> 0;
  // [WF] MAIN 0x1F0AE1..0x1F0AF3: "RN" "C\1" signature, else return 0 (no state written)
  if (mem.u16(src) !== 0x4e52 || mem.u16(src + 2) !== 0x143) return 0;
  setU32(mem.g.x20ffe0, u32be(src + 4)); // [WF] MAIN 0x1F0AF9..0x1F0AFE (0x1F0C62 byte swap)
  setU32(mem.g.x20ffe4, u32be(src + 8)); // [WF] MAIN 0x1F0B03..0x1F0B08
  mem.setU8(mem.g.x20fff0, mem.u8(src + 0x11)); // [WF] MAIN 0x1F0B0D..0x1F0B10
  let esi = (src + 0x12) >>> 0; // [WF] MAIN 0x1F0B16
  let edi = dst >>> 0;
  const edx = (src + getU32(mem.g.x20ffe4) + 0x12) >>> 0; // [WF] MAIN 0x1F0B19..0x1F0B22
  if (edx > dst) { // [WF] MAIN 0x1F0B24..0x1F0B26 JBE
    const ebx = (dst + mem.u8(src + 0x10) + getU32(mem.g.x20ffe0)) >>> 0; // [WF] MAIN 0x1F0B28..0x1F0B36 (leeway)
    if (ebx > edx) { // [WF] MAIN 0x1F0B38..0x1F0B3A JBE
      // [WF] MAIN 0x1F0B3C..0x1F0B6D: move the packed body up so it ends at ebx (STD REP MOVSD, then MOVSB)
      const n = getU32(mem.g.x20ffe4);
      for (let i = 1; i <= n; i++) mem.setU8(ebx - i, mem.u8(edx - i)); // backward copy == memmove for this overlap
      esi = (ebx - n) >>> 0;
    }
  }
  let ecxHi = 0; // upper half of ECX is 0 after the move / first table build (XOR ECX,ECX at 0x1F0D3F)
  mem.setU8(mem.g.x20fff1, 0); // [WF] MAIN 0x1F0B72
  mem.setU16(mem.g.x20ffec, mem.u16(esi)); // [WF] MAIN 0x1F0B79..0x1F0B7C
  // 0x1F0CAE getbits(n): returns the low n bits of the buffer and refills.
  const getbits = (n) => {
    let cl = n & 0xff;
    let ax = mem.u16(mem.g.x20ffee), bx = mem.u16(mem.g.x20ffec), ch = mem.u8(mem.g.x20fff1); // [WF] MAIN 0x1F0CB2..0x1F0CBF
    const result = mask(cl) & bx; // [WF] MAIN 0x1F0CC5..0x1F0CCE
    let t = ch - cl; // [WF] MAIN 0x1F0CD3 SUB CH,CL
    if (t < 0) { // [WF] MAIN 0x1F0CD5 JNC not taken (borrow)
      // [WF] MAIN 0x1F0CD7..0x1F0CFF: drain the remaining ch bits, fetch the next word
      const c = ch; // XCHG CH,CL -> CL = c, CH = n
      let dx = ror16(mask(c) & ax, c);
      ax = shr16(ax, c);
      bx = shr16(bx, c) | dx;
      esi = (esi + 2) >>> 0;
      ax = mem.u16(esi);
      cl = (n - c) & 0xff; // XCHG back; SUB CL,CH
      ch = (16 - cl) & 0xff; // MOV CH,0x10; SUB CH,CL
    } else ch = t & 0xff;
    const dx = ror16(mask(cl) & ax, cl); // [WF] MAIN 0x1F0D01..0x1F0D0D
    ax = shr16(ax, cl); // [WF] MAIN 0x1F0D10
    bx = (shr16(bx, cl) | dx) & 0xffff; // [WF] MAIN 0x1F0D13..0x1F0D16
    mem.setU16(mem.g.x20ffee, ax); // [WF] MAIN 0x1F0D19
    mem.setU16(mem.g.x20ffec, bx); // [WF] MAIN 0x1F0D1F
    mem.setU8(mem.g.x20fff1, ch); // [WF] MAIN 0x1F0D26
    return result;
  };
  // 0x1F0D31 build(table)
  const build = (table) => {
    const n = getbits(5); // [WF] MAIN 0x1F0D38..0x1F0D41
    ecxHi = 0;
    if (n === 0) return; // [WF] MAIN 0x1F0D44 JECXZ
    const len = new Uint8Array(16);
    for (let i = 0; i < n; i++) len[i & 15] = getbits(4) & 0xff; // [WF] MAIN 0x1F0D48..0x1F0D53 (SS:[EDI] byte)
    if (n > 16) throw new Error("unported: RNC table with more than 16 lengths overruns the stack scratch (MAIN 0x1F0D4F)");
    let e = table, al = 1, bx = 0, dx = 0x8000; // [WF] MAIN 0x1F0D5C..0x1F0D65
    do {
      for (let j = 0; j < n; j++) { // [WF] MAIN 0x1F0D6C..0x1F0DB5
        if (al !== len[j]) continue;
        mem.setU16(e, mask(al)); // [WF] MAIN 0x1F0D77..0x1F0D82 STOSW
        let b = shr16(bx, 16 - al), r = 0; // [WF] MAIN 0x1F0D84..0x1F0D8A
        for (let k = 0; k < al; k++) { r = ((r << 1) | (b & 1)) & 0xffff; b >>>= 1; } // [WF] MAIN 0x1F0D92..0x1F0D98 RCR/RCL
        mem.setU16(e + 2, r); // [WF] MAIN 0x1F0D9A STOSW
        mem.setU16(e + 0x40, j | (len[j] << 8)); // [WF] MAIN 0x1F0D9C..0x1F0DA7 (symbol, bit length)
        e += 4;
        bx = (bx + dx) & 0xffff; // [WF] MAIN 0x1F0DB1
      }
      dx >>>= 1; // [WF] MAIN 0x1F0DBA
      al++; // [WF] MAIN 0x1F0DBD
    } while (al !== 0x11); // [WF] MAIN 0x1F0DBF
  };
  // 0x1F0C6B decode(table): first entry with (buffer & mask) == code, unbounded scan.
  const decode = (table) => {
    const cx = mem.u16(mem.g.x20ffec); // [WF] MAIN 0x1F0C6D
    let e = table;
    for (let guard = 0; ; e += 4) { // [WF] MAIN 0x1F0C74..0x1F0C81
      if ((mem.u16(e) & cx) === mem.u16(e + 2)) break;
      if (++guard > 0x10000) throw new Error("RNC decode found no code (MAIN 0x1F0C81)");
    }
    const w = mem.u16(e + 0x40); // [WF] MAIN 0x1F0C83 MOV CX,[ESI+0x3C]
    let cl = w & 0xff;
    getbits(w >>> 8); // [WF] MAIN 0x1F0C89..0x1F0C8B
    if (cl < 2) return cl; // [WF] MAIN 0x1F0C90..0x1F0C95
    cl = (cl - 1) & 0xff; // [WF] MAIN 0x1F0C97
    const ax = getbits(cl); // [WF] MAIN 0x1F0C99..0x1F0C9B
    return (ax | shl16(1, cl)) & 0xffff; // [WF] MAIN 0x1F0CA0..0x1F0CAA
  };
  const out = (v) => { mem.setU8(edi, v); edi = (edi + 1) >>> 0; };
  getbits(2); // [WF] MAIN 0x1F0B82..0x1F0B84
  do {
    build(mem.g.x20fe60); build(mem.g.x20fee0); build(mem.g.x20ff60); // [WF] MAIN 0x1F0B89..0x1F0BA2
    mem.setU16(mem.g.x20ffea, getbits(16)); // [WF] MAIN 0x1F0BA7..0x1F0BAE
    let first = true;
    do {
      if (!first) {
        const dist = decode(mem.g.x20fee0); // [WF] MAIN 0x1F0BB6..0x1F0BBB
        const count = (decode(mem.g.x20ff60) + 2) & 0xffff; // [WF] MAIN 0x1F0BC2..0x1F0BCC
        const from = (edi - ((dist + 1) & 0xffff)) >>> 0; // [WF] MAIN 0x1F0BD0..0x1F0BDA (XOR EAX; POP AX; INC AX)
        for (let i = 0; i < count + ecxHi; i++) out(mem.u8(from + i)); // [WF] MAIN 0x1F0BDC REP MOVSB
      }
      first = false;
      const raw = decode(mem.g.x20fe60); // [WF] MAIN 0x1F0BE0..0x1F0BE5
      if (raw) { // [WF] MAIN 0x1F0BEA JCXZ
        for (let i = 0; i < raw; i++) { out(mem.u8(esi)); esi = (esi + 1) >>> 0; } // [WF] MAIN 0x1F0BED
        // [WF] MAIN 0x1F0BEF..0x1F0C25: re-sync the bit buffer after the literal run
        const cl = mem.u8(mem.g.x20fff1);
        let ax = mem.u16(esi);
        let bx = ax;
        ax = rol16(ax, cl);
        let dx = mask(cl);
        mem.setU16(mem.g.x20ffec, mem.u16(mem.g.x20ffec) & dx);
        dx &= ax;
        ax = mem.u16(esi + 2);
        bx = shl16(bx, cl);
        ax = shl16(ax, cl) | dx;
        mem.setU16(mem.g.x20ffec, mem.u16(mem.g.x20ffec) | bx);
        mem.setU16(mem.g.x20ffee, ax & 0xffff);
      }
      mem.setU16(mem.g.x20ffea, (mem.u16(mem.g.x20ffea) - 1) & 0xffff); // [WF] MAIN 0x1F0C2B
    } while (mem.u16(mem.g.x20ffea) !== 0); // [WF] MAIN 0x1F0C32
    mem.setU8(mem.g.x20fff0, (mem.u8(mem.g.x20fff0) - 1) & 0xff); // [WF] MAIN 0x1F0C34
  } while (mem.u8(mem.g.x20fff0) !== 0); // [WF] MAIN 0x1F0C3A
  return getU32(mem.g.x20ffe0); // [WF] MAIN 0x1F0C40
}
