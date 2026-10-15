// TEST ORACLE ONLY: executes MAIN.EXE blitter code to cross-check the JS
// transcription (src/engine/render/blit.js). Never import from src/.
// [WF] Minimal 32-bit x86 interpreter for MAIN's planar sprite blitters
// (0x20195B jump table at 0x201986: 32 routines in 0x201A06..0x2033B3).
// Those routines are 16 prologue variants plus unrolled per-row code; rather
// than transcribing 6.5 KB of unrolled code, the renderer executes the
// user's own MAIN.EXE bytes with this interpreter. Only the instruction forms
// that occur in that range are implemented (each one listed below); any other
// byte sequence throws, so an unexpected form cannot be silently mis-run.
// Integer-only, DOM-free.
//
// Memory is supplied as two callbacks (read8(addr), write8(addr, v)) on 32-bit
// linear addresses.

const R = { eax: 0, ecx: 1, edx: 2, ebx: 3, esp: 4, ebp: 5, esi: 6, edi: 7 };

export class Cpu {
  constructor(code, read8, write8) {
    this.code = code; // (addr) => byte of MAIN.EXE
    this.read8 = read8;
    this.write8 = write8;
    this.r = new Uint32Array(8);
    this.zf = 0; this.sf = 0; this.of = 0; this.cf = 0;
    this.steps = 0;
  }
  // register access by size (8-bit: 0..3 = al,cl,dl,bl, 4..7 = ah,ch,dh,bh)
  get(size, n) {
    if (size === 32) return this.r[n];
    if (size === 16) return this.r[n] & 0xffff;
    return n < 4 ? this.r[n] & 0xff : (this.r[n - 4] >>> 8) & 0xff;
  }
  set(size, n, v) {
    if (size === 32) this.r[n] = v >>> 0;
    else if (size === 16) this.r[n] = ((this.r[n] & 0xffff0000) | (v & 0xffff)) >>> 0;
    else if (n < 4) this.r[n] = ((this.r[n] & 0xffffff00) | (v & 0xff)) >>> 0;
    else this.r[n - 4] = ((this.r[n - 4] & 0xffff00ff) | ((v & 0xff) << 8)) >>> 0;
  }
  rd(size, a) {
    let v = 0;
    for (let i = 0; i < size >> 3; i++) v |= this.read8((a + i) >>> 0) << (8 * i);
    return v >>> 0;
  }
  wr(size, a, v) {
    for (let i = 0; i < size >> 3; i++) this.write8((a + i) >>> 0, (v >>> (8 * i)) & 0xff);
  }
  flags(size, res) {
    const mask = size === 32 ? 0xffffffff : (1 << size) - 1;
    const v = res & mask;
    this.zf = (v >>> 0) === 0 ? 1 : 0;
    this.sf = (v >>> (size - 1)) & 1;
  }
  arith(op, size, a, b) { // returns result; sets ZF SF OF CF
    const mask = size === 32 ? 0xffffffff : (1 << size) - 1;
    const sign = size === 32 ? 0x80000000 : 1 << (size - 1);
    a = (a & mask) >>> 0; b = (b & mask) >>> 0;
    let r;
    if (op === "add") {
      r = (a + b) >>> 0; if (size < 32) r &= mask;
      this.cf = size === 32 ? (a + b > 0xffffffff ? 1 : 0) : (a + b > mask ? 1 : 0);
      this.of = ((~(a ^ b) & (a ^ r)) & sign) ? 1 : 0;
    } else if (op === "sub") {
      r = (a - b) >>> 0; if (size < 32) r &= mask;
      this.cf = a < b ? 1 : 0;
      this.of = (((a ^ b) & (a ^ r)) & sign) ? 1 : 0;
    } else if (op === "and" || op === "or") {
      r = (op === "and" ? a & b : a | b) >>> 0;
      this.cf = 0; this.of = 0;
    }
    this.flags(size, r);
    return r >>> 0;
  }
  // ModRM decoding: returns {reg, mod, rm, addr} (addr for memory operands)
  modrm(p) {
    const m = this.code(p++);
    const mod = m >> 6, reg = (m >> 3) & 7, rm = m & 7;
    if (mod === 3) return { p, reg, mod, rm };
    let addr;
    if (rm === 4) { // SIB
      const s = this.code(p++);
      const scale = 1 << (s >> 6), index = (s >> 3) & 7, base = s & 7;
      let a = index === 4 ? 0 : this.r[index] * scale;
      if (base === 5 && mod === 0) { a += this.d32(p); p += 4; } else a += this.r[base];
      addr = a;
    } else if (rm === 5 && mod === 0) { addr = this.d32(p); p += 4; }
    else addr = this.r[rm];
    if (mod === 1) { addr += (this.code(p++) << 24) >> 24; }
    else if (mod === 2) { addr += this.d32(p) | 0; p += 4; }
    return { p, reg, mod, rm, addr: addr >>> 0 };
  }
  d32(p) { return (this.code(p) | (this.code(p + 1) << 8) | (this.code(p + 2) << 16) | (this.code(p + 3) << 24)) >>> 0; }
  d16(p) { return this.code(p) | (this.code(p + 1) << 8); }
  ea(size, m) { return m.mod === 3 ? this.get(size, m.rm) : this.rd(size, m.addr); }
  setEa(size, m, v) { if (m.mod === 3) this.set(size, m.rm, v); else this.wr(size, m.addr, v); }
  jcc(cc) {
    switch (cc) {
      case 0x4: return this.zf === 1; // JZ
      case 0x5: return this.zf === 0; // JNZ
      case 0xc: return this.sf !== this.of; // JL
      case 0xd: return this.sf === this.of; // JNL
      case 0xe: return this.zf === 1 || this.sf !== this.of; // JNG
      default: throw new Error(`x86: jcc ${cc.toString(16)} not implemented`);
    }
  }
  // Run from `ip` until the outermost RET.
  run(ip, limit = 1 << 22) {
    let p = ip;
    for (;;) {
      if (++this.steps > limit) throw new Error("x86: step limit");
      const at = p;
      let op = this.code(p++);
      let size = 32;
      if (op === 0x66) { size = 16; op = this.code(p++); }
      let m;
      switch (op) {
        case 0xc3: return; // RET
        case 0x02: { m = this.modrm(p); p = m.p; this.set(8, m.reg, this.arith("add", 8, this.get(8, m.reg), this.ea(8, m))); break; } // add r8, r/m8
        case 0x03: { m = this.modrm(p); p = m.p; this.set(size, m.reg, this.arith("add", size, this.get(size, m.reg), this.ea(size, m))); break; } // add r, r/m
        case 0x2b: { m = this.modrm(p); p = m.p; this.set(size, m.reg, this.arith("sub", size, this.get(size, m.reg), this.ea(size, m))); break; } // sub r, r/m
        case 0x09: { m = this.modrm(p); p = m.p; this.setEa(size, m, this.arith("or", size, this.ea(size, m), this.get(size, m.reg))); break; } // or r/m, r
        case 0x21: { m = this.modrm(p); p = m.p; this.setEa(size, m, this.arith("and", size, this.ea(size, m), this.get(size, m.reg))); break; } // and r/m, r
        case 0x8a: { m = this.modrm(p); p = m.p; this.set(8, m.reg, this.ea(8, m)); break; } // mov r8, r/m8
        case 0x6b: { m = this.modrm(p); p = m.p; const imm = (this.code(p++) << 24) >> 24; this.set(size, m.reg, Math.imul(this.ea(size, m) | 0, imm)); break; } // imul r, r/m, imm8
        case 0x80: { // grp1 r/m8, imm8
          m = this.modrm(p); p = m.p; const imm = this.code(p++);
          if (m.reg === 4) this.setEa(8, m, this.arith("and", 8, this.ea(8, m), imm));
          else throw new Error(`x86: 80 /${m.reg} at 0x${at.toString(16)}`);
          break;
        }
        case 0x81: case 0x83: { // grp1 r/m, imm
          m = this.modrm(p); p = m.p;
          let imm;
          if (op === 0x83) imm = (this.code(p++) << 24) >> 24;
          else if (size === 16) { imm = this.d16(p); p += 2; } else { imm = this.d32(p); p += 4; }
          const a = this.ea(size, m);
          if (m.reg === 0) this.setEa(size, m, this.arith("add", size, a, imm));
          else if (m.reg === 5) this.setEa(size, m, this.arith("sub", size, a, imm));
          else if (m.reg === 7) this.arith("sub", size, a, imm);
          else throw new Error(`x86: ${op.toString(16)} /${m.reg} at 0x${at.toString(16)}`);
          break;
        }
        case 0xc1: { // shift r/m32, imm8
          m = this.modrm(p); p = m.p; const n = this.code(p++) & 31;
          const a = this.ea(size, m);
          if (m.reg === 7) { const v = size === 32 ? (a | 0) >> n : ((a << (32 - size)) >> (32 - size)) >> n; this.setEa(size, m, v); this.flags(size, v); }
          else throw new Error(`x86: c1 /${m.reg} at 0x${at.toString(16)}`);
          break;
        }
        case 0xd3: { // ror r/m16, cl
          m = this.modrm(p); p = m.p;
          if (m.reg !== 1 || size !== 16) throw new Error(`x86: d3 /${m.reg} at 0x${at.toString(16)}`);
          const n = this.r[R.ecx] & 31;
          const a = this.ea(16, m);
          const k = n & 15; // rotation count masked to 5 bits, effective mod 16
          const v = k ? ((a >>> k) | (a << (16 - k))) & 0xffff : a;
          this.setEa(16, m, v);
          break;
        }
        case 0xf6: { // test r/m8, imm8
          m = this.modrm(p); p = m.p; const imm = this.code(p++);
          if (m.reg !== 0) throw new Error(`x86: f6 /${m.reg}`);
          this.arith("and", 8, this.ea(8, m), imm);
          break;
        }
        case 0xf7: { // neg r/m32
          m = this.modrm(p); p = m.p;
          if (m.reg !== 3) throw new Error(`x86: f7 /${m.reg}`);
          const a = this.ea(size, m);
          this.setEa(size, m, this.arith("sub", size, 0, a));
          this.cf = a !== 0 ? 1 : 0;
          break;
        }
        case 0xfe: { // dec r/m8
          m = this.modrm(p); p = m.p;
          if (m.reg !== 1) throw new Error(`x86: fe /${m.reg}`);
          const cf = this.cf;
          this.setEa(8, m, this.arith("sub", 8, this.ea(8, m), 1));
          this.cf = cf;
          break;
        }
        case 0x0f: {
          const op2 = this.code(p++);
          if (op2 >= 0x80 && op2 <= 0x8f) { const rel = this.d32(p) | 0; p += 4; if (this.jcc(op2 & 15)) p = (p + rel) >>> 0; break; }
          m = this.modrm(p); p = m.p;
          if (op2 === 0xb6) this.set(size, m.reg, this.ea(8, m)); // movzx r, r/m8
          else if (op2 === 0xb7) this.set(size, m.reg, this.ea(16, m)); // movzx r, r/m16
          else if (op2 === 0xbe) this.set(size, m.reg, (this.ea(8, m) << 24) >> 24); // movsx r, r/m8
          else if (op2 === 0xbf) this.set(size, m.reg, (this.ea(16, m) << 16) >> 16); // movsx r, r/m16
          else throw new Error(`x86: 0f ${op2.toString(16)} at 0x${at.toString(16)}`);
          break;
        }
        case 0x74: case 0x75: case 0x7c: case 0x7d: case 0x7e: { const rel = (this.code(p++) << 24) >> 24; if (this.jcc(op & 15)) p = (p + rel) >>> 0; break; }
        case 0xeb: { const rel = (this.code(p++) << 24) >> 24; p = (p + rel) >>> 0; break; }
        default:
          if (op >= 0x40 && op <= 0x47) { const cf = this.cf; this.set(size, op & 7, this.arith("add", size, this.get(size, op & 7), 1)); this.cf = cf; break; } // inc r
          if (op >= 0xb0 && op <= 0xb7) { this.set(8, op & 7, this.code(p++)); break; } // mov r8, imm8
          if (op >= 0xb8 && op <= 0xbf) { // mov r, imm
            if (size === 16) { this.set(16, op & 7, this.d16(p)); p += 2; } else { this.set(32, op & 7, this.d32(p)); p += 4; }
            break;
          }
          throw new Error(`x86: opcode ${op.toString(16)} at 0x${at.toString(16)} not implemented`);
      }
    }
  }
}
export { R };
