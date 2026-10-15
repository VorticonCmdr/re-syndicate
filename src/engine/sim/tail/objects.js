// Drafted by a subagent from disassembly ([WF] tags); integrated by the main
// session and checked by tools/replay-world.js (whole-region conformance). Port of MAIN 0x1DF970, the static-object update
// (4th call of the world update 0x1DD280).
// Iterates objects from 0x2267C0 (level offset 59,016), stride 0x1E, while the
// record address is below dword [0x214B1C] (outside the block; re-read every
// iteration at 0x1e0253 -> ctx.objectsEnd). Skips records with +0x18 == 0.
// Dispatch on +0x19 (0..0x2A, table 0x1DF88C); any other value goes to the tail
// with si = 0. Writes (per record): +0x0A, +0x10, +0x12, +0x14, +0x19, +0x1A;
// outside the block: dword [0x214B20] (+0x578 / +0x28 / +0x64 in states 2, 20, 23).
// RNG: random(0x2E3) in states 32 and 37 (twice), random(2) in state 33 only
// when advanceFrame returned 1. No other RNG in the handlers ported here.
// Ported: all 43 dispatch entries except states 5..8 (0x1DF5F0 -> 0x1C68B0
// damage area; 0x1DF7B0 reads map tiles via [0x209388] and calls 0x1EA930),
// which raise Unported. Callees ported: 0x1DD2C0, 0x1C91A0, 0x1C9310, 0x1DF720.
import { Unported, half } from "./mem.js";
import { advanceFrame, setAnim, findPedNear, findTypeInRect } from "./anim.js";
import { random } from "../rng.js";
import { sides1DF5F0, drift1DF7B0 } from "./area.js";

const STRIDE = 0x1e; // [WF] MAIN 0x1e0259
const T22 = [0x22e, 0xe3, 0xe6, 0xe9]; // [WF] MAIN 0x1df938 -> 0x1dfe0a/14/1e/28
const T23 = [0x22f, 0xe4, 0xe7, 0xea]; // [WF] MAIN 0x1df948 -> 0x1dfe7b/85/8f/99
const T24 = [0x230, 0xe5, 0xe8, 0xeb]; // [WF] MAIN 0x1df958 -> 0x1dfebe/c8/d2/dc

// [WF] MAIN 0x1DF720 objectDamage(o): consume damage bits in +0xC, lowering +0x14.
function objectDamage(m, o) {
  if (m.u16(o + 0xc) === 0) return; // [WF] MAIN 0x1df727
  const hitBit = (bit, amount) => {
    if (!(m.u8(o + 0xc) & bit)) return;
    m.w16(o + 0x14, m.u16(o + 0x14) - amount);
    m.w8(o + 0xc, m.u8(o + 0xc) & ~bit);
  };
  hitBit(0x08, 5); // [WF] MAIN 0x1df732..0x1df749
  hitBit(0x01, 0x14); // [WF] MAIN 0x1df74c..0x1df763
  hitBit(0x10, 0x46); // [WF] MAIN 0x1df766..0x1df77d
  hitBit(0x80, 0x6e); // [WF] MAIN 0x1df780..0x1df797
  if (m.u8(o + 0xc) & 0x40) m.w8(o + 0xc, m.u8(o + 0xc) & 0xbf); // [WF] MAIN 0x1df79a..0x1df7a7
}

export function updateObjects(m, ctx, stats = {}) {
  const hit = (k) => (stats[k] = (stats[k] ?? 0) + 1);
  for (let o = m.g.x2267c0; o < ctx.objectsEnd; o += STRIDE) { // [WF] MAIN 0x1df974..0x1df97f, 0x1e0253..0x1e025e
    if (m.u8(o + 0x18) === 0) continue; // [WF] MAIN 0x1df985
    const state = m.u8(o + 0x19); // [WF] MAIN 0x1df98f
    hit(`obj.state${state}`);
    let si = 0; // [WF] MAIN 0x1df992 XOR ESI,ESI
    const dir = () => m.u8(o + 0x1a);
    const inc19 = () => m.w8(o + 0x19, m.u8(o + 0x19) + 1);
    const dec14 = () => { const v = (m.i16(o + 0x14) - 1) << 16 >> 16; m.w16(o + 0x14, v); return v; };
    const near = () => findPedNear(m, o, 0xffff, m.i16(o + 4), m.i16(o + 6), m.i16(o + 8), 0x100, 0x100, 0x100);
    switch (state) { // [WF] MAIN 0x1df994 CMP DL,0x2a; JA tail; JMP [0x1df88c + 4*state]
      case 1: // [WF] MAIN 0x1df9a9
        objectDamage(m, o);
        if (m.i16(o + 0x14) < 0) { m.w16(o + 0x14, 0x64); inc19(); } // [WF] MAIN 0x1df9af..0x1df9c6
        advanceFrame(m, ctx, o);
        si = 0x26a + half(dir());
        break;
      case 26: // [WF] MAIN 0x1dfef0
        objectDamage(m, o);
        if (m.i16(o + 0x14) < 0) { m.w16(o + 0x14, 0x64); ctx.globals.add("0x214B20", 0x14); inc19(); } // [WF] MAIN 0x1dfef6..0x1dff1c
        si = 0x232; advanceFrame(m, ctx, o); // [WF] MAIN 0x1dff1f..0x1dff25
        break;
      case 2: // [WF] MAIN 0x1df9f5
        if (dec14() < 0) { inc19(); ctx.globals.add("0x214B20", 0x578); }
        advanceFrame(m, ctx, o);
        si = 0x26c + half(dir());
        break;
      case 3: si = 0x26e + half(dir()); break; // [WF] MAIN 0x1dfa3c
      case 4: // [WF] MAIN 0x1dfa60
        m.w8(o + 0x1a, 0); m.w16(o + 0x14, 0x64); inc19();
        break;
      case 5: case 6: case 7: case 8: { // [WF] MAIN 0x1DFA77..0x1DFB5D (drafts/missions)
        const sides = { 5: [0, 1, 1, 1], 6: [1, 0, 1, 1], 7: [1, 1, 0, 1], 8: [1, 1, 1, 0] }[state]; // [WF] MAIN 0x1DFA77 / 0x1DFAAF / 0x1DFAEC / 0x1DFB29 pushes
        sides1DF5F0(m, ctx, o, ...sides); // [WF] MAIN 0x1DFA83 / 0x1DFAC0 / 0x1DFAFD / 0x1DFB35
        const al = dir(); // [WF] MAIN 0x1DFA88
        m.w8(o + 0x1a, al + 1); // [WF] MAIN 0x1DFA8B..0x1DFA92
        if (!(al & 0x3f)) { if (state === 8) m.w8(o + 0x19, 5); else inc19(); } // [WF] MAIN 0x1DFA95..0x1DFA99 / 0x1DFB47..0x1DFB4B
        si = 0x410 + (state - 5); // [WF] MAIN 0x1DFA9D / 0x1DFADA / 0x1DFB17 / 0x1DFB50
        drift1DF7B0(m, ctx, o); // [WF] MAIN 0x1DFAA2 (ESI preserved by the callee)
        break;
      }
      case 9: si = 0x414; advanceFrame(m, ctx, o); break; // [WF] MAIN 0x1dfb62
      case 10: advanceFrame(m, ctx, o); si = m.u16(o + 0xe) + half(dir()); break; // [WF] MAIN 0x1dfb75
      case 11: case 16: advanceFrame(m, ctx, o); break; // [WF] MAIN 0x1dfba5 (si stays 0)
      case 12: // [WF] MAIN 0x1dfbb3: door-like: wait for a ped in a 0x100 box
        if (near() !== 0) m.w8(o + 0x19, 0xd); // [WF] MAIN 0x1dfbdd
        si = m.u16(o + 0xe) + half(dir()); // [WF] MAIN 0x1dfbe1..0x1dfc03
        break;
      case 13: // [WF] MAIN 0x1dfc0a
        if (advanceFrame(m, ctx, o)) m.w8(o + 0x19, 0xe);
        si = m.u16(o + 0xe) + 2 + half(dir());
        break;
      case 14: // [WF] MAIN 0x1dfc48
        m.w8(o + 0xa, m.u8(o + 0xa) & 0xfd); // [WF] MAIN 0x1dfc68 (before the scan)
        if (near() === 0) m.w8(o + 0x19, 0xf);
        si = m.u16(o + 0xe) + 4 + half(dir());
        break;
      case 15: // [WF] MAIN 0x1dfcab
        if (advanceFrame(m, ctx, o)) { m.w8(o + 0x19, 0xc); m.w16(o + 0x14, 0x28); }
        si = m.u16(o + 0xe) + 6 + half(dir());
        break;
      case 18: case 19: // [WF] MAIN 0x1dfcef / 0x1dfd25
        if (m.u8(o + 0xc) & 0xd0) m.w8(o + 0x19, 0x14);
        advanceFrame(m, ctx, o);
        si = (state === 18 ? 0x228 : 0x226) + half(dir());
        break;
      case 20: // [WF] MAIN 0x1dfd5c
        if (advanceFrame(m, ctx, o)) { ctx.globals.add("0x214B20", 0x28); inc19(); }
        si = 0x22a + half(dir());
        break;
      case 21: si = 0x22c + half(dir()); break; // [WF] MAIN 0x1dfda4
      case 22: { // [WF] MAIN 0x1dfdc8
        if (m.u8(o + 0xc) & 0x98) { m.w16(o + 0x14, 0x64); inc19(); }
        if (m.i16(o + 0x14) < 0) { m.w16(o + 0x14, 0x64); inc19(); }
        const k = m.u16(o + 0xe); // unsigned JA
        if (k <= 3) si = T22[k];
        break;
      }
      case 23: { // [WF] MAIN 0x1dfe32
        if (dec14() < 0) { ctx.globals.add("0x214B20", 0x64); inc19(); }
        advanceFrame(m, ctx, o);
        const k = m.u16(o + 0xe);
        if (k <= 3) si = T23[k];
        break;
      }
      case 24: { const k = m.u16(o + 0xe); if (k <= 3) si = T24[k]; break; } // [WF] MAIN 0x1dfea3
      case 25: si = 0x231; break; // [WF] MAIN 0x1dfee6
      case 27: // [WF] MAIN 0x1dff32
        if (dec14() < 0) { m.w16(o + 0x14, 0x32); m.w8(o + 0x19, 0x1a); }
        si = 0x233; advanceFrame(m, ctx, o);
        break;
      case 31: advanceFrame(m, ctx, o); si = m.u16(o + 0xe); break; // [WF] MAIN 0x1dff5d
      case 32: // [WF] MAIN 0x1dff6f
        if (random(m.level, 0x2e3) === 0) m.w8(o + 0x19, 0x21);
        si = 0x7a7 + half(dir());
        break;
      case 33: // [WF] MAIN 0x1dffaa
        if (advanceFrame(m, ctx, o) && random(m.level, 2) === 0) {
          m.w8(o + 0x19, 0x25); m.w8(o + 0xa, m.u8(o + 0xa) | 1);
        }
        si = 0x7a9 + half(dir());
        break;
      case 34: // [WF] MAIN 0x1dfffb
        if (advanceFrame(m, ctx, o)) { m.w8(o + 0x19, 0x23); m.w16(o + 0x14, 0x1e); }
        si = 0x7ab + half(dir());
        break;
      case 35: { // [WF] MAIN 0x1e0037: tests the value BEFORE the decrement
        const old = m.i16(o + 0x14);
        m.w16(o + 0x14, old - 1);
        if (old < 0) m.w8(o + 0x19, 0x24);
        si = 0x7ad + half(dir());
        break;
      }
      case 36: // [WF] MAIN 0x1e006f
        if (advanceFrame(m, ctx, o)) { m.w8(o + 0x19, 0x25); m.w8(o + 0xa, m.u8(o + 0xa) | 1); }
        si = 0x7af + half(dir());
        break;
      case 37: // [WF] MAIN 0x1e00ae: two independent draws, both always made
        if (random(m.level, 0x2e3) === 0) { m.w8(o + 0x19, 0x20); m.w8(o + 0xa, m.u8(o + 0xa) & 0xfe); }
        if (random(m.level, 0x2e3) === 0) { m.w8(o + 0x19, 0x22); m.w8(o + 0xa, m.u8(o + 0xa) & 0xfe); }
        si = 0x7a7 + half(dir());
        break;
      case 38: case 40: { // [WF] MAIN 0x1e0110 / 0x1e01b3: look for a vehicle (type 2) in 5x5 cells
        const found = findTypeInRect(m, o, 2, (m.u16(o + 4) - 0x200) << 16 >> 16, (m.u16(o + 6) - 0x200) << 16 >> 16, 5, 5);
        const straight = dir() === 0 || dir() === 0x80;
        if (state === 38) {
          if (found !== 0) { m.w8(o + 0x19, 0x27); si = straight ? 0x18c : 0x189; } // [WF] MAIN 0x1e013b..0x1e0155
          else si = straight ? 0x18b : 0x188; // [WF] MAIN 0x1e015f..0x1e0173, 0x1e022c
        } else if (found === 0) { // [WF] MAIN 0x1e01dc (found -> tail with si = 0)
          m.w8(o + 0x19, 0x29); m.w8(o + 0xa, m.u8(o + 0xa) & 0xfe); // [WF] MAIN 0x1e01de..0x1e01eb
          si = straight ? 0x18d : 0x18a; // [WF] MAIN 0x1e01ee..0x1e01fd
        }
        break;
      }
      case 39: // [WF] MAIN 0x1e017d
        if (advanceFrame(m, ctx, o)) { m.w8(o + 0xa, m.u8(o + 0xa) | 1); m.w8(o + 0x19, 0x28); }
        else si = dir() === 0 || dir() === 0x80 ? 0x18c : 0x189; // [WF] MAIN 0x1e019d..0x1e01ae
        break;
      case 41: // [WF] MAIN 0x1e0204
        if (advanceFrame(m, ctx, o)) {
          m.w8(o + 0x19, 0x26); m.w16(o + 0x14, 0x28);
          si = dir() === 0 || dir() === 0x80 ? 0x18b : 0x188; // [WF] MAIN 0x1e0216..0x1e022c
        }
        break;
      default: break; // [WF] MAIN 0x1df88c[0,17,28,29,30,42] = 0x1e0231 and 0x1df997 JA: tail with si = 0
    }
    setAnim(m, ctx, o, si); // [WF] MAIN 0x1e0231..0x1e024f
  }
}
