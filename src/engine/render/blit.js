// JS transcription of MAIN's 32 sprite blitters (0x201A06..0x2033B3). The x86
// interpreter in tools/oracles/x86.js is a test oracle only (tools/diff-blitters.js).
// [WF] Planar sprite blitters of MAIN.EXE, transcribed to JavaScript from the
// disassembly of /flat/MAIN.canon.bin (canonical live linear addresses):
// dispatcher 0x20195B, jump table 0x201986 (32 dword targets), routines
// 0x201A06..0x2033B3. Pure, DOM-free, integer-only. No machine code is run.
//
// The 32 routines are 4 flip kinds x 8 widths (1..8 bytes). Each one that
// draws is the same prologue (clip + address setup) followed by a per-row loop
// unrolled over the byte columns; the unrolled column blocks are identical up
// to the destination offset and, for flip 1, a lookup through the bit-reverse
// table 0x20EF90. They are written here as one prologue and one row loop,
// parameterised per routine by the table ROUTINES below (every entry cites its
// own addresses). Widths 3, 5, 6, 7 bytes are bare RETs; flip 3 routines run
// the prologue and RET without drawing.
//
// Memory model (same as drafts/render-world/render.js): `dst` is the planar
// back buffer with `base` bytes of padding in front (and behind); plane p of
// line l, byte c is dst[base + p*0x7D00 + l*0x50 + c]. Writes are raw, word
// wide and unclipped, so they spill into the next byte, the next line, the
// next plane or the padding exactly as the original does; a write outside the
// whole array throws instead of being silently dropped. Source bytes outside
// `src` read as 0 (UNKNOWN_BLIT_SRC_OOB: the original reads unrelated heap).

const PLANE = 0x7d00; // [WF] MAIN 0x201A83.. plane offsets +0x7D00/+0xFA00/+0x17700
const LINE = 0x50; // [WF] MAIN 0x201A73 imul ebx,ebx,0x50; 0x201AD0 add edi,0x50

// kind: 0 = plain, 1 = horizontal mirror (columns n-1..0, bytes via 0x20EF90),
// 2 = vertical (rows bottom-up, one line higher), 3 = prologue then RET,
// -1 = bare RET. n = byte columns drawn = row stride / 5.
// [WF] MAIN 0x201986: dword table, index (flip & 3) * 8 + bytes - 1.
const ROUTINES = new Map([
  // flip 0
  [0x201a06, { kind: 0, n: 1 }], // [WF] MAIN 0x201A06..0x201AD7: prologue ..0x201A76 (imul 5), row 0x201A78, add edi,0x50 / dec ch / jnz 0x201AD0..0x201AD5
  [0x201ad8, { kind: 0, n: 2 }], // [WF] MAIN 0x201AD8..0x201C07: prologue ..0x201B48 (imul 0xA), columns 0x201B4A (+0), 0x201BA2 (+1), loop 0x201BFC..0x201C01
  [0x201c08, { kind: -1 }], // [WF] MAIN 0x201C08: ret (3 bytes)
  [0x201c09, { kind: 0, n: 4 }], // [WF] MAIN 0x201C09..0x201DEC: prologue ..0x201C79 (imul 0x14), columns 0x201C7B/0x201CD3/0x201D2D/0x201D87 (+0..+3), loop 0x201DE1..0x201DE6
  [0x201ded, { kind: -1 }], // [WF] MAIN 0x201DED: ret (5 bytes)
  [0x201dee, { kind: -1 }], // [WF] MAIN 0x201DEE: ret (6 bytes)
  [0x201def, { kind: -1 }], // [WF] MAIN 0x201DEF: ret (7 bytes)
  [0x201df0, { kind: 0, n: 8 }], // [WF] MAIN 0x201DF0..0x20213B: prologue ..0x201E60 (imul 0x28), columns 0x201E62..0x2020D6 (+0..+7), loop 0x202130..0x202135
  // flip 1
  [0x20213c, { kind: 1, n: 1 }], // [WF] MAIN 0x20213C..0x202234: prologue ..0x2021AC (imul 5), column 0x2021AE (+0, via 0x20EF90), loop 0x202229..0x20222E
  [0x202235, { kind: 1, n: 2 }], // [WF] MAIN 0x202235..0x2023AA: prologue ..0x2022A5 (imul 0xA), columns 0x2022A7 (+1), 0x202324 (+0), loop 0x20239F..0x2023A4
  [0x2023ab, { kind: -1 }], // [WF] MAIN 0x2023AB: ret
  [0x2023ac, { kind: 1, n: 4 }], // [WF] MAIN 0x2023AC..0x20261B: prologue ..0x20241C (imul 0x14), columns 0x20241E/0x20249B/0x202518/0x202595 (+3..+0), loop 0x202610..0x202615
  [0x20261c, { kind: -1 }], // [WF] MAIN 0x20261C: ret
  [0x20261d, { kind: -1 }], // [WF] MAIN 0x20261D: ret
  [0x20261e, { kind: -1 }], // [WF] MAIN 0x20261E: ret
  [0x20261f, { kind: 1, n: 8 }], // [WF] MAIN 0x20261F..0x202A82: prologue ..0x20268F (imul 0x28), columns 0x202691..0x2029FC (+7..+0), loop 0x202A77..0x202A7C
  // flip 2
  [0x202a83, { kind: 2, n: 1 }], // [WF] MAIN 0x202A83..0x202B5E: prologue ..0x202AFB (imul 5; edi += ch*0x50), row 0x202AFD sub edi,0x50, column 0x202B00 at [edi-0x50], loop 0x202B5A..0x202B5C
  [0x202b5f, { kind: 2, n: 2 }], // [WF] MAIN 0x202B5F..0x202C98: prologue ..0x202BD7 (imul 0xA), row 0x202BD9, columns 0x202BDC (-0x50), 0x202C36 (-0x4F), loop 0x202C90..0x202C92
  [0x202c99, { kind: -1 }], // [WF] MAIN 0x202C99: ret
  [0x202c9a, { kind: 2, n: 4 }], // [WF] MAIN 0x202C9A..0x202E87: prologue ..0x202D12 (imul 0x14), row 0x202D14, columns 0x202D17..0x202E25 (-0x50..-0x4D), loop 0x202E7F..0x202E81
  [0x202e88, { kind: -1 }], // [WF] MAIN 0x202E88: ret
  [0x202e89, { kind: -1 }], // [WF] MAIN 0x202E89: ret
  [0x202e8a, { kind: -1 }], // [WF] MAIN 0x202E8A: ret
  [0x202e8b, { kind: 2, n: 8 }], // [WF] MAIN 0x202E8B..0x2031E0: prologue ..0x202F03 (imul 0x28), row 0x202F05, columns 0x202F08..0x20317E (-0x50..-0x49), loop 0x2031D8..0x2031DA
  // flip 3: the prologue only, then ret (no write)
  [0x2031e1, { kind: 3, n: 1 }], // [WF] MAIN 0x2031E1..0x203253 (imul 5, ret 0x203253)
  [0x203254, { kind: 3, n: 2 }], // [WF] MAIN 0x203254..0x2032C6 (imul 0xA, ret 0x2032C6)
  [0x2032c7, { kind: -1 }], // [WF] MAIN 0x2032C7: ret
  [0x2032c8, { kind: 3, n: 4 }], // [WF] MAIN 0x2032C8..0x20333A (imul 0x14, ret 0x20333A)
  [0x20333b, { kind: -1 }], // [WF] MAIN 0x20333B: ret
  [0x20333c, { kind: -1 }], // [WF] MAIN 0x20333C: ret
  [0x20333d, { kind: -1 }], // [WF] MAIN 0x20333D: ret
  [0x20333e, { kind: 3, n: 8 }], // [WF] MAIN 0x20333E..0x20339C (imul 0x28, ret 0x20339C)
]);

const s16 = (v) => (v << 16) >> 16;
const s8 = (v) => (v << 24) >> 24;
// [WF] MAIN 0x201A7D etc.: ror ax,cl with cl = 0..7 (16-bit rotate right)
const ror16 = (v, k) => ((v >>> k) | (v << (16 - k))) & 0xffff;

// Dispatcher 0x20195B..0x20197F: the jump-table index for a width / flip.
// [WF] MAIN 0x201968 and edx,3; 0x20196B shl edx,3; 0x20196F add cl,7;
// 0x201972 and cl,0xF8; 0x201975 sar cl,3 (8-bit); 0x201978 movzx edi,cl;
// 0x20197B dec edi; 0x20197C add edx,edi.
export function blitIndex(w, flip) {
  const cl = (s8((w + 7) & 0xf8) >> 3) & 0xff;
  return ((flip & 3) << 3) + cl - 1;
}

// makeBlitter(exe, rev) -> blit(dst, base, x, y, w, h, src, srcOff, flip)
// exe: MAIN image ({ u16 }), read only for the jump table 0x201986 (each
// target must be one of the transcribed routines). rev: 256-byte bit-reverse
// table (MAIN 0x20EF90). The [0x218135] & 2 mode gate (0x20195B) is the
// caller's. blit() returns the routine address it dispatched to.
export function makeBlitter(exe, rev) {
  const table = [];
  for (let i = 0; i < 32; i++) {
    const target = exe.u16(0x201986 + i * 4) | (exe.u16(0x201988 + i * 4) << 16); // [WF] MAIN 0x20197F jmp [edx*4+0x201986]
    const r = ROUTINES.get(target);
    if (!r) throw new Error(`blit: jump table entry ${i} -> 0x${target.toString(16)} is not a transcribed routine`);
    table.push({ target, ...r });
  }
  return function blit(dst, base, x, y, w, h, src, srcOff, flip) {
    const idx = blitIndex(w, flip);
    if (idx < 0 || idx > 31) throw new Error(`blit: dispatch index ${idx} outside the jump table (w ${w}, flip ${flip})`); // UNKNOWN_BLIT_DISPATCH
    const r = table[idx];
    if (r.kind < 0) return r.target; // bare RET
    const n = r.n;
    const stride = 5 * n; // [WF] imul edx,edx,5n: mask + 4 planes per byte column

    // ---- prologue (identical in all 16 drawing/flip-3 routines; addresses of 0x201A06) ----
    const shift = x & 7; // [WF] MAIN 0x201A06 mov cl,al; 0x201A08 and cl,7
    const col = s16(x) >> 3; // [WF] MAIN 0x201A0B movsx eax,ax; 0x201A0E sar eax,3
    if (col >= 0x50) return r.target; // [WF] MAIN 0x201A11 cmp eax,0x50; jnl ret
    if (col < 0) return r.target; // [WF] MAIN 0x201A1A cmp eax,0; jl ret
    let di = base + col; // [WF] MAIN 0x201A23 add edi,eax
    const by = s16(y); // bx
    let ch = h & 0xff;
    const dx = s16(ch + by); // [WF] MAIN 0x201A25 movzx dx,ch; 0x201A29 add dx,bx (16-bit)
    if (by >= 0x190) return r.target; // [WF] MAIN 0x201A2C cmp bx,0x190; jnl ret
    if (dx < 0) return r.target; // [WF] MAIN 0x201A37 cmp dx,0; jl ret
    let si = srcOff;
    let row;
    if (dx >= 0x190) { // [WF] MAIN 0x201A41 cmp dx,0x190; jnl 0x201A67
      ch = (0x190 - by) & 0xff; // [WF] MAIN 0x201A67 mov ax,0x190; sub ax,bx; mov ch,al
      row = by & 0xffff; // [WF] MAIN 0x201A70 movzx ebx,bx
    } else if (by >= 0) { // [WF] MAIN 0x201A48 cmp bx,0; jnl 0x201A70
      row = by & 0xffff; // [WF] MAIN 0x201A70 movzx ebx,bx
    } else {
      ch = (ch + (by & 0xff)) & 0xff; // [WF] MAIN 0x201A4E add ch,bl (8-bit)
      if (ch === 0) return r.target; // [WF] MAIN 0x201A50 jz ret
      si += -s8(by) * stride; // [WF] MAIN 0x201A56 movsx edx,bl; neg edx; imul edx,edx,5n; add esi,edx
      row = 0; // [WF] MAIN 0x201A60 mov ebx,0
    }
    di += row * LINE; // [WF] MAIN 0x201A73 imul ebx,ebx,0x50; add edi,ebx
    if (r.kind === 3) return r.target; // [WF] flip 3: ret right after the prologue (e.g. 0x203253)
    if (r.kind === 2) di += ch * LINE; // [WF] MAIN 0x202AF5 movzx ebx,ch; imul ebx,ebx,0x50; add edi,ebx

    const rd = (o) => (o >= 0 && o < src.length ? src[o] : 0); // UNKNOWN_BLIT_SRC_OOB outside src
    const op = (a, v, or) => { // one byte of a word and/or at dst[a]
      if (a < 0 || a >= dst.length) throw new Error(`blit write outside the back buffer: ${a - base}`);
      dst[a] = or ? dst[a] | v : dst[a] & v;
    };
    const word = (a, v, or) => { op(a, v & 0xff, or); op(a + 1, v >>> 8, or); }; // little-endian [a], [a+1]

    // ---- per-row loop: do { ... } while (--ch & 0xff) ----
    do {
      let line = di;
      if (r.kind === 2) { di -= LINE; line = di - LINE; } // [WF] MAIN 0x202AFD sub edi,0x50; columns address [edi-0x50]
      for (let k = 0; k < n; k++) {
        const c = r.kind === 1 ? n - 1 - k : k; // [WF] flip 1 columns run +n-1 .. +0 (0x202235: +1 then +0)
        // mask: [WF] MAIN 0x201A78 mov ah,0xFF; mov al,[esi]; inc esi (flip 1: 0x2021B0 movzx ebx,[esi]; mov al,[ebx+0x20EF90]);
        // ror ax,cl; and [edi+c],ax; and [edi+c+0x7D00],ax; and [edi+c+0xFA00],ax; and [edi+c+0x17700],ax
        let m = rd(si++);
        if (r.kind === 1) m = rev[m];
        const mw = ror16(0xff00 | m, shift);
        for (let p = 0; p < 4; p++) word(line + c + p * PLANE, mw, false);
        // planes: [WF] MAIN 0x201A98 movzx ax,byte [esi]; inc esi (flip 1: via 0x20EF90); ror ax,cl; or [edi+c+p*0x7D00],ax
        for (let p = 0; p < 4; p++) {
          let v = rd(si++);
          if (r.kind === 1) v = rev[v];
          word(line + c + p * PLANE, ror16(v, shift), true);
        }
      }
      if (r.kind !== 2) di += LINE; // [WF] MAIN 0x201AD0 add edi,0x50
      ch = (ch - 1) & 0xff; // [WF] MAIN 0x201AD3 dec ch; jnz (8-bit: ch = 0 on entry runs 256 rows)
    } while (ch !== 0);
    return r.target;
  };
}
