// [WF] DRAFT: new-game state init, MAIN 0x1D78B0 (+ name picker 0x1D7570).
// Subagent draft, not integrated. Every rule cites the disassembly it was read
// from (ndisasm over game/flat/MAIN.canon.bin, canonical-boot addresses).
//
// Call sites: 0x1C4212 (first thing in 0x1C4210, segment 0x1C4212 -> 0x1C4217),
// front-end state 5 (0x1EBBCE) and game lost (0x1EC24F). Export signature is
// fn(machine, ctx) so tools/replay-segment.js can run it directly.
//
// Not written by this function (left as they were): order slot +8, player
// record bytes other than the ones listed, agent bytes +5/+6, country +5,
// the last 9 bytes of each weapon record (+0x1E2..+0x1EA), the last byte of
// each mod record (+0x1F4 is written, see 0x1D7EFB; bytes +0x1F2/+0x1F3 of the
// zero-fill range end are written), and byte 0x2097AC (memset quirk below).
import { gate } from "./verdicts.js";
import { random } from "../sim/rng.js";
import { memset203A81 } from "./brackets.js";

const PLAYER_SIZE = 0x417; // PLAYER = g.x2124cc // 1047 = ((p*33)*4 - p)*8 - p, [WF] MAIN 0x1D792A..0x1D7941
const ORDER_SIZE = 14; // ORDER = g.x214604 // eax = 7p, [eax*2 + ...], [WF] MAIN 0x1D78DC..0x1D78E3
const AGENT_SIZE = 40; // AGENT = g.x2125e9 // (a*5)*8, [WF] MAIN 0x1D7A86..0x1D7A8F

const setU32 = (m, a, v) => { m.setU16(a, v & 0xffff); m.setU16(a + 2, (v >>> 16) & 0xffff); };
const u32 = (m, a) => (m.u16(a) | (m.u16(a + 2) << 16)) >>> 0;

// 0x1D7570: name index for a new agent. random(69), then a linear probe
// against the 18 name bytes (+0) of player [0x214B46]: on any hit, +1 (wrap
// 69 -> 0) and restart the scan from slot 0. No further RNG.
export function pickName1D7570(m) {
  const si = m.u16(m.g.x214b46); // [WF] MAIN 0x1D7575
  let ch = random(m.level, 0x45) & 0xff; // [WF] MAIN 0x1D757C..0x1D7586
  const rec = m.g.x2124cc + m.build.player.stride * ((si << 16) >> 16); // MOVSX EDX,SI, [WF] MAIN 0x1D75AD..0x1D75C7 (DD 0x1D9780: identical, IMUL 0x42D at 0x1D97C6)
  for (let cl = 0; cl < 0x12; ) { // [WF] MAIN 0x1D75A8 / 0x1D758A..0x1D758F
    // BUILD: stride
    if (ch === m.u8(rec - m.g.x2124cc + (m.g.x2124cc + 0x11d) + AGENT_SIZE * cl)) { // [WF] MAIN 0x1D75D6 CMP CH,[EBX+EAX*8+0x2125E9]
      ch = (ch + 1) & 0xff; // [WF] MAIN 0x1D75DF
      if (ch >= 0x45) ch = 0; // [WF] MAIN 0x1D75E1..0x1D75E6
      m.setU16(m.g.x214b46, si); // [WF] MAIN 0x1D75E8 (rewrites the same value)
      cl = 0; // [WF] MAIN 0x1D75EF -> 0x1D759F XOR CL,CL
      continue;
    }
    cl++;
  }
  m.setU16(m.g.x214b46, si); // [WF] MAIN 0x1D7594
  return ch; // [WF] MAIN 0x1D75F1
}

export function newGame(m, ctx) {
  gate(m, 0x1d78b0); // [WF] build verdict (verdicts.js)
  if (m.build.id === "dd") return newGameDD(m);
  m.setU16(m.g.x214b46, 0); // [WF] MAIN 0x1D78C5
  const cheatMoney = m.u8(m.g.x214b73) !== 0;
  for (let p = 0; p < 8; p++) { // [WF] MAIN 0x1D7BF5..0x1D7C0E
    // BUILD: stride
    const o = m.g.x214604 + ORDER_SIZE * p;
    m.setU8(o + 0xc, p); // [WF] MAIN 0x1D78EB 0x214610
    m.setU16(o + 0xa, 0); // [WF] MAIN 0x1D78F2 0x21460E
    m.setU16(o + 0x0, 0); // [WF] MAIN 0x1D78FA
    m.setU16(o + 0x2, 0); // [WF] MAIN 0x1D7902
    m.setU16(o + 0x4, 0); // [WF] MAIN 0x1D790A
    m.setU8(o + 0xd, 0); // [WF] MAIN 0x1D7914 0x214611
    m.setU16(o + 0x6, m.u16(m.g.x218138)); // [WF] MAIN 0x1D791B..0x1D7922 live RNG word
    // BUILD: stride
    const r = m.g.x2124cc + PLAYER_SIZE * p;
    m.setU8(r + 0x11, 0); // [WF] MAIN 0x1D794C / 0x1D795E (0x2124DD)
    m.setU8(r + 0xe, p === 0 ? 1 : 2); // [WF] MAIN 0x1D7952 / 0x1D7964 (0x2124DA)
    for (let k = 0; k < 0x32; k++) { // [WF] MAIN 0x1D7970..0x1D79AA
      m.setU8(r + 0xb9 + k, 0); // 0x212585
      m.setU8(r + 0xeb + k, 0); // 0x2125B7
    }
    m.setU8(r + 0x10, p); // [WF] MAIN 0x1D79B0 (0x2124DC)
    m.setU8(r + 0xf, p); // [WF] MAIN 0x1D79B8 (0x2124DB)
    setU32(m, r + 0x4, 0); // [WF] MAIN 0x1D79C3 (0x2124D0, dword)
    m.setU16(r + 0x8, 1); // [WF] MAIN 0x1D79CE (0x2124D4)
    m.setU16(r + 0xa, 0x55); // [WF] MAIN 0x1D79DB (0x2124D6)
    setU32(m, r + 0x0, cheatMoney ? 0x5f5e100 : 0x7530); // [WF] MAIN 0x1D79E2..0x1D79F2
    m.setU8(r + 0xb6, 0); // [WF] MAIN 0x1D7A1E (0x212582)
    m.setU8(r + 0x11, 0); // [WF] MAIN 0x1D7A24 (0x2124DD)
    m.setU8(r + 0x23, 0); // [WF] MAIN 0x1D7A2C (0x2124EF)
    m.setU16(r + 0xc, 0); // [WF] MAIN 0x1D7A34 (0x2124D8)
    m.setU8(r + 0xb5, (8 * p) & 0xff); // [WF] MAIN 0x1D7A43 (0x212581 = [esp+0x10], +8 per player 0x1D7BFD)
    for (let a = 0; a < 0x12; a++) { // [WF] MAIN 0x1D7BE3..0x1D7BEF
      // BUILD: stride
      const g = (m.g.x2124cc + 0x11d) + PLAYER_SIZE * p + AGENT_SIZE * a;
      if (a < 8) { // [WF] MAIN 0x1D7A4D..0x1D7A51 (a = 0 enters at 0x1D7A53)
        const r3 = random(m.level, 3); // [WF] MAIN 0x1D7A53..0x1D7A54 (EBP = 3)
        m.setU16(g + 3, r3 & 1); // [WF] MAIN 0x1D7A7E..0x1D7A9B CX = AL & 1 (CH = AH ^ AH)
        m.setU16(g + 1, 0x10); // [WF] MAIN 0x1D7AA2
        m.setU8(g + 0, pickName1D7570(m)); // [WF] MAIN 0x1D7AAB..0x1D7AB0
      } else {
        m.setU16(g + 1, 0xffff); // [WF] MAIN 0x1D7AC7..0x1D7ACE
        m.setU16(g + 3, 0); // [WF] MAIN 0x1D7AD8
        m.setU8(g + 0, 0xff); // [WF] MAIN 0x1D7AE0
      }
      if (a < 4) { // [WF] MAIN 0x1D7AEA
        m.setU8(g + 7, a + 1); // [WF] MAIN 0x1D7B2B (0x2125F0)
        m.setU8(m.g.x214ad4 + a, a); // [WF] MAIN 0x1D7B35
      } else m.setU8(g + 7, 0); // [WF] MAIN 0x1D7B6D
      for (let c = 0; c < 8; c++) { // [WF] MAIN 0x1D7B78..0x1D7BCB
        m.setU16(g + 8 + 4 * c, 0); // 0x2125F1
        m.setU16(g + 10 + 4 * c, 0); // 0x2125F3
      }
      m.setU16(g + 10, 2); // [WF] MAIN 0x1D7BCD
      m.setU16(g + 8, m.u16(m.g.x20e76e)); // [WF] MAIN 0x1D7BD6..0x1D7BDC
    }
  }
  for (let i = 0; i < 0x32; i++) { // [WF] MAIN 0x1D7C14..0x1D7CCF
    const c = m.g.x2093cc + 10 * i;
    if (m.u8(m.g.x214b81) !== 0 && i !== 0) m.setU8(c + 2, 0); // [WF] MAIN 0x1D7C20..0x1D7C3E (no RNG call)
    else m.setU8(c + 2, (random(m.level, 7) + 1) & 0xff); // [WF] MAIN 0x1D7C47..0x1D7C63
    m.setU16(c + 0, 0); // [WF] MAIN 0x1D7C7E
    const d = (random(m.level, 0x14) & 0xffff) + 0x28; // [WF] MAIN 0x1D7C7C..0x1D7C8F
    setU32(m, c + 6, Math.imul(d, 1000000) >>> 0); // [WF] MAIN 0x1D7C92..0x1D7CB5 (shift/add chain = d*1,000,000)
    m.setU8(c + 3, 0x1e); // [WF] MAIN 0x1D7CBC
    m.setU8(c + 4, 0x1e); // [WF] MAIN 0x1D7CC5
  }
  for (let s = 0; s < 0x12; s++) { // weapon research, stride 0x1EB, [WF] MAIN 0x1D7CD5..0x1D7DD0
    const w = m.g.x2097b8 + 0x1eb * s;
    m.setU16(w, cheatMoney ? 0x960 : m.u16(m.g.x20f4a4 + 2 * s)); // [WF] MAIN 0x1D7CFC / 0x1D7D70..0x1D7D79
    for (let k = 0; k < 10; k++) for (let b = 0; b < 0x18; b++) m.setU16(w + 2 + 48 * k + 2 * b, 0); // [WF] MAIN 0x1D7D46 / 0x1D7DB6
  }
  for (let di = 0; di < 0x14; di++) { // mods, stride 0x1F5, [WF] MAIN 0x1D7DD6..0x1D7F06
    const base = 0x1f5 * di;
    if (cheatMoney) {
      if (m.u8(m.g.x20bc24 + base) === 0xfe) continue; // [WF] MAIN 0x1D7DF5..0x1D7DFC -> 0x1D7F01
      m.setU16(m.g.x20bc35 + base, 0x960); // [WF] MAIN 0x1D7E0D
    } else m.setU16(m.g.x20bc35 + base, m.u16(m.g.x20f4c8 + 2 * di)); // [WF] MAIN 0x1D7E8A..0x1D7E95
    for (let k = 0; k < 10; k++) for (let b = 0; b < 0x18; b++) m.setU16(m.g.x20bc37 + base + 48 * k + 2 * b, 0); // [WF] MAIN 0x1D7E55 / 0x1D7ED6
    m.setU8(m.g.x20be18 + base, m.u8(m.g.x20f860 + di)); // [WF] MAIN 0x1D7EF5..0x1D7EFB
  }
  memset203A81(m, m.g.x2095c4, 0, 0x1e9); // [WF] MAIN 0x1D7F0C..0x1D7F1D: REP STOSW x244, byte 0x2097AC untouched
  setU32(m, m.g.x2095c7, 0xffffffff); // [WF] MAIN 0x1D7F27
  m.setU8(m.g.x2095c4, 2); // [WF] MAIN 0x1D7F2D
  void ctx;
}
// [WF] DD 0x1D9AF0 (American Revolt counterpart of 0x1D78B0), transcribed from
// game/flat/DD_MAIN.canon.bin. Differs throughout: 9 player records (stride 0x42D)
// and 9 order records (25 bytes) zeroed by memset first, money 250000 (player 8:
// 100000), agents with a default weapon (type 6, player 8 type 4) instead of base's
// type 2, the RNG agent-flag draw only for player 8, a second weapon/mods research
// copy (DD-only tables), and the cheat flag [x214b73] cleared instead of read.
function newGameDD(m) {
  const S = m.build.player.stride; // 0x42D [WF] DD 0x1D9B54
  m.setU16(m.g.x214b46, 0); // [WF] DD 0x1D9B02
  m.setU8(m.g.x2093ca, 0); // [WF] DD 0x1D9B0B
  m.setU8(m.g.x214b82, 0); // [WF] DD 0x1D9B12
  m.setU8(m.g.x214b73, 0); // [WF] DD 0x1D9B18
  m.setU8(m.g.x214b78, 0); // [WF] DD 0x1D9B23
  setU32(m, m.dg.d20cb94, 0); // [WF] DD 0x1D9B29
  memset203A81(m, m.g.x2124cc, 0, 9 * S); // [WF] DD 0x1D9AF7..0x1D9B2F memset(0x21B4CC, 0, 0x2595) (0x206B01 = base 0x203A81)
  memset203A81(m, m.g.x214604, 0, 9 * m.build.order.stride); // [WF] DD 0x1D9B37..0x1D9B47 memset(0x21DA64, 0, 0xE1)
  for (let p = 0; p < 9; p++) { // [WF] DD 0x1D9B4F / 0x1D9DF4..0x1D9E02
    const r = m.g.x2124cc + S * p;
    setU32(m, r + 0, 0x3d090); // [WF] DD 0x1D9B63..0x1D9B6C
    // jump table 0x1D9AC0: p 8 -> 0x1D9B85, p 0 -> 0x1D9B8F, p 1..7 -> 0x1D9BA2
    if (p === 8) setU32(m, r + 0, 0x186a0); // [WF] DD 0x1D9B85
    m.setU8(r + 0xe, p === 0 || p === 8 ? 1 : 2); // [WF] DD 0x1D9B99 / 0x1D9BAC
    const dl = p & 7; // [WF] DD 0x1D9BBD..0x1D9BC6
    m.setU16(r + 0x8, 1); // [WF] DD 0x1D9BD0
    m.setU16(r + 0xa, 0x55); // [WF] DD 0x1D9BDA
    m.setU8(r + 0xb5, (dl << 3) & 0xff); // [WF] DD 0x1D9BE1
    m.setU8(r + 0xf, dl); // [WF] DD 0x1D9BE7
    m.setU8(r + 0x10, dl); // [WF] DD 0x1D9BED
    for (let a = 0; a < 0x12; a++) { // [WF] DD 0x1D9BF3..0x1D9DBD
      const g = r + 0x28 * a; // agent record: +0x11D name, +0x11E word, +0x120 word, +0x124 index, +0x125/+0x127 pairs
      for (let c = 0; c < 8; c++) { // [WF] DD 0x1D9C00..0x1D9C45
        m.setU16(g + 0x125 + 4 * c, 0); // 0x21B5F1
        m.setU16(g + 0x127 + 4 * c, 0); // 0x21B5F3
      }
      if (a < 8) { // [WF] DD 0x1D9C5F (p 8) / 0x1D9D0A (else)
        if (p === 8) {
          m.setU16(g + 0x120, random(m.level, 3) & 1); // [WF] DD 0x1D9C64..0x1D9C6F (0x1C6750 = base RNG 0x1C4E50)
          m.setU16(g + 0x11e, 0x10); // [WF] DD 0x1D9C7E
        } else {
          m.setU16(g + 0x120, 0x1fff); // [WF] DD 0x1D9D1A
          m.setU16(g + 0x11e, 0x10); // [WF] DD 0x1D9D21
        }
        m.setU8(g + 0x11d, pickName1D7570(m)); // [WF] DD 0x1D9C85..0x1D9C8A / 0x1D9D28..0x1D9D2D (0x1D9780)
        if (a < 4) { // [WF] DD 0x1D9C90 / 0x1D9D33
          m.setU8(g + 0x124, a + 1); // [WF] DD 0x1D9C9A / 0x1D9D3D
          m.setU8(m.g.x214ad4 + a, a); // [WF] DD 0x1D9CA4 / 0x1D9D47
        } else m.setU8(g + 0x124, 0); // [WF] DD 0x1D9CAE / 0x1D9D51
      } else {
        m.setU16(g + 0x120, 0); // [WF] DD 0x1D9CBB / 0x1D9D5E (DX = 0)
        m.setU16(g + 0x11e, 0xffff); // [WF] DD 0x1D9CC4 / 0x1D9D65
        m.setU8(g + 0x11d, 0xff); // [WF] DD 0x1D9CCB / 0x1D9D6C
      }
      const type = p === 8 ? 4 : 6; // [WF] DD 0x1D9CE9 / 0x1D9D8B
      m.setU16(g + 0x127, type); // [WF] DD 0x1D9CFD / 0x1D9D9F
      m.setU16(g + 0x125, m.u16(m.g.x20e76a + 2 * type)); // [WF] DD 0x1D9CF5 / 0x1D9D97, 0x1D9DA7
    }
    for (let k = 0; k < 0x32; k++) { // [WF] DD 0x1D9DC3..0x1D9DF2
      m.setU8(r + 0xb9 + k, 0); // 0x21B585
      m.setU8(r + 0xeb + k, 0); // 0x21B5B7
    }
  }
  for (let i = 0; i < 0x32; i++) { // [WF] DD 0x1D9E08..0x1D9EB8
    const c = m.g.x2093cc + 10 * i;
    if (m.u8(m.g.x214b81) !== 0 && i !== 0) m.setU8(c + 2, 0); // [WF] DD 0x1D9E10..0x1D9E2E
    else m.setU8(c + 2, (random(m.level, 7) + 1) & 0xff); // [WF] DD 0x1D9E30..0x1D9E4C
    m.setU16(c + 0, 0); // [WF] DD 0x1D9E67
    const d = (random(m.level, 0x14) & 0xffff) + 0x28; // [WF] DD 0x1D9E65..0x1D9E78
    m.setU8(c + 3, 0x1e); // [WF] DD 0x1D9E9A
    m.setU8(c + 4, 0x1e); // [WF] DD 0x1D9EA2
    setU32(m, c + 6, Math.imul(d, 1000000) >>> 0); // [WF] DD 0x1D9E7B..0x1D9EAE (shift/add chain = d * 1,000,000)
  }
  // Weapon research, stride 0x1EB: the primary table 0x20D008 (g.x2097b8) from the cost table
  // 0x217CEE, the DD-only copy 0x211F84 from 0x217CA2 (g.x20f4a4). [WF] DD 0x1D9EBE..0x1D9F67
  for (let s = 0; s < 0x12; s++) {
    const w = m.g.x2097b8 + 0x1eb * s, w2 = m.dg.d211f84 + 0x1eb * s;
    m.setU16(w, m.u16(m.dg.d217cee + 2 * s)); // [WF] DD 0x1D9EF4..0x1D9EFD
    m.setU16(w2, m.u16(m.g.x20f4a4 + 2 * s)); // [WF] DD 0x1D9F04..0x1D9F09
    for (let k = 0; k < 10; k++) for (let b = 0; b < 0x18; b++) {
      m.setU16(w + 2 + 48 * k + 2 * b, 0); // [WF] DD 0x1D9F42
      m.setU16(w2 + 2 + 48 * k + 2 * b, 0); // [WF] DD 0x1D9F4D
    }
  }
  // Mods, stride 0x1F5: primary (g.x20bc24 records) and the DD-only copy 0x2143F0. [WF] DD 0x1D9F6D..0x1DA075
  const M2 = m.dg.d214401 - 0x11; // second mods record base (+0x11 word at 0x214401)
  for (let di = 0; di < 0x14; di++) {
    const base = 0x1f5 * di;
    m.setU16(m.g.x20bc35 + base, m.u16(m.dg.d217cee + 0x24 + 2 * di)); // [WF] DD 0x1D9F91..0x1D9F9A
    m.setU16(M2 + 0x11 + base, m.u16(m.g.x20f4a4 + 0x24 + 2 * di)); // [WF] DD 0x1D9FA1..0x1D9FAA
    for (let k = 0; k < 10; k++) for (let b = 0; b < 0x18; b++) {
      m.setU16(m.g.x20bc37 + base + 48 * k + 2 * b, 0); // [WF] DD 0x1D9FF6
      m.setU16(M2 + 0x13 + base + 48 * k + 2 * b, 0); // [WF] DD 0x1DA000 (0x214403)
    }
    const f = m.u8(m.g.x20f860 + di); // [WF] DD 0x1DA017
    m.setU8(m.g.x20be18 + base, f); // [WF] DD 0x1DA024
    m.setU8(M2 + 0x1f4 + base, f); // [WF] DD 0x1DA02A (0x2145E4)
    if (m.u16(m.g.x20bc35 + base) !== 0x960) setU32(m, m.g.x20bc25 + base, (-u32(m, m.g.x20bc25 + base)) >>> 0); // [WF] DD 0x1DA01D..0x1DA03F
    if (m.u16(M2 + 0x11 + base) !== 0x960) setU32(m, M2 + 1 + base, (-u32(m, m.g.x20bc25 + base)) >>> 0); // [WF] DD 0x1DA045..0x1DA062 (0x2143F1)
  }
  // Second pass over the primary tables only. [WF] DD 0x1DA07B..0x1DA1CA
  for (let s = 0; s < 0x12; s++) {
    const w = m.g.x2097b8 + 0x1eb * s;
    m.setU16(w, m.u16(m.dg.d217cee + 2 * s)); // [WF] DD 0x1DA09F..0x1DA0AA
    for (let k = 0; k < 10; k++) for (let b = 0; b < 0x18; b++) m.setU16(w + 2 + 48 * k + 2 * b, 0); // [WF] DD 0x1DA0F5
  }
  for (let di = 0; di < 0x14; di++) {
    const base = 0x1f5 * di;
    m.setU16(m.g.x20bc35 + base, m.u16(m.dg.d217cee + 0x24 + 2 * di)); // [WF] DD 0x1DA131..0x1DA13B
    for (let k = 0; k < 10; k++) for (let b = 0; b < 0x18; b++) m.setU16(m.g.x20bc37 + base + 48 * k + 2 * b, 0); // [WF] DD 0x1DA186
    m.setU8(m.g.x20be18 + base, m.u8(m.g.x20f860 + di)); // [WF] DD 0x1DA19D..0x1DA1A9
    const v = u32(m, m.g.x20bc25 + base) | 0;
    if (v < 0) setU32(m, m.g.x20bc25 + base, (-v) >>> 0); // [WF] DD 0x1DA1A3..0x1DA1B7 (JGE signed)
  }
  memset203A81(m, m.g.x2095c4, 0, 0x1e9); // [WF] DD 0x1DA1D0..0x1DA1E1 memset(0x20CE14, 0, 0x1E9)
  setU32(m, m.g.x2095c7, 0xffffffff); // [WF] DD 0x1DA1EB
  m.setU8(m.g.x2095c4, 2); // [WF] DD 0x1DA1F1
  // 0x1D9A80: countries flagged in the DD table 0x217C12 get the owner byte [x214b46]. [WF] DD 0x1D9A80..0x1D9ABE
  for (let i = 0; i < 0x32; i++) if (m.u8(m.dg.d217c12 + i) !== 0) m.setU8(m.g.x2093cc + 10 * i + 2, m.u8(m.g.x214b46)); // [WF] DD 0x1D9A95..0x1D9AAF
}
// Segment alias for tools/replay-segment.js: 0x1C4212 -> 0x1C4217.
export const run1D78B0 = newGame;
