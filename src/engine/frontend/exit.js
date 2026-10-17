// [WF] DRAFT (subagent): mission exit -> post-mission persistence -> outcome
// -> front-end re-entry -> debrief -> exit to the world map. Data effects
// only; drawing, VGA, DAC and AIL calls have no data-region writes here and
// are comments or ctx.ail hooks. Every rule cites ndisasm of
// game/flat/MAIN.canon.bin (canonical-boot linear addresses). Branches the
// recordings do not reach are either ported and tagged "UNVERIFIED" or throw
// Unported.
//
// Segments (oracle-menu stop names, as in game/traces/menu3):
//   missionExit 0x1C4319 -> exitTail 0x1C432C   missionExitTail (brackets.js, already ported)
//   exitTail    0x1C432C -> persist  0x1D8700   exitToPersist
//   persist     0x1D8700 -> campaign 0x1EBFB0   run1D8700(m, p) (p = word [0x214B46], pushed at 0x1C4348)
//   campaign    0x1EBFB0 -> enterScreen (8)     campaignToFrontEnd: 0x1EBFB0, 0x1C4362, front-end
//                                                prologue 0x1EB630 (title.js), entry case [0x2095C0]=1
//   enterScreen(8)       -> debrief 0x1CD020    debriefEntry: 0x1EBF20(8), 0x1EB893..0x1EBBE8
//   debrief 0x1CD020     -> enterScreen (next)  debrief: entry, free loop, exit FLIC, 0x1EBC12..0x1EBC30
//   enterScreen(2)       -> mapFrame            screens.js enterScreen (already ported)
//
// Environment inputs (ctx.frontend.env, per segment, from the recording):
//   heapGlobals, alloc, dosAlloc, rncTail  front-end prologue loads (see title.js header)
//   dosHandle                              DOS handle of every FLIC open() (0x1F05CF)
//   ctx.brackets.heapAfterFree             nfree state after 0x1D9010 (brackets.js)
// Events: {mask, x, y} mouse callback or {key: sc} keyboard ISR store (sc =
// EAX & 0xFF at 0x1DBCF9, as title.js).
import { gate, at } from "./verdicts.js";
import { flic1F0588, Unported } from "./screens.js";
import { title, keyEvent } from "./title.js";
import { fe, load1CEC20, samples1EC750 } from "./loader.js";
import { missionExitTail, run1EF970 } from "./brackets.js";
import { pickName1D7570, newGame } from "./newgame.js";
import { mouseEvent } from "../sim/input.js";
import { run1EA1C0 } from "./research-commit.js";
import { submitRecovered } from "./ddsave.js";

export { missionExitTail, Unported };
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const i32 = (m, a) => m.view.getInt32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
const copyBytes = (m, dst, src, n) => { for (let i = 0; i < n; i++) m.setU8(dst + i, m.u8(src + i)); };
const strcpy = (m, dst, src) => { for (let i = 0; ; i++) { const c = m.u8(src + i); m.setU8(dst + i, c); if (c === 0) return; } };
const apply = (m, e) => (e.key !== undefined ? keyEvent(m, e.key & 0xff) : mouseEvent(m, e));
const REC_SIZE = 0x417; // REC = g.x2124cc // 1047 = ((p*33)*4 - p)*8 - p
// AGENT = g.x2125e9 // +0 name, +1 i16 health, +3 word, +5 word, +7 team slot, +8 weapons 8 x {u16 +0, u16 +2}
const PED_SIZE = 0x5c; // PED = g.x220140, PED_END = g.x225d40
// FLIC_CUES = g.x20f988

// ------------------------------------------------------------ cursor (copied from screens.js, not exported there)
function cursorDraw(m) { // 0x1F568E
  m.setU16(m.g.x20909c, 1); // [WF] MAIN 0x1F5694
  setU32(m, m.g.x211f70, u32(m, m.g.x209398)); // [WF] MAIN 0x1F569D..0x1F56A2 (excluded: presentation)
  // [WF] MAIN 0x1F5353..0x1F540D cursor position by video mode [0x218135] (as sim/refresh.js saveUnder):
  // mode 1 (13h) the mouse position; mode 2 (12h, e.g. the front end reached from a mission by F10
  // without the campaign's mode switch) x - 0x10 (+0x280 if negative), y - 0x10; else both - 0x20.
  const mode = m.u8(m.g.x218135), mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
  const s16c = (v) => (v << 16) >> 16;
  if (mode === 1) { m.setU16(m.g.x20908c, mx); m.setU16(m.g.x209090, my); } // [WF] MAIN 0x1F53FB..0x1F540D (excluded: presentation)
  else {
    let x = mode === 2 ? s16c(mx - 0x10) : s16c(s16c(mx - 0x10) - 0x10); // [WF] MAIN 0x1F53C4..0x1F53CA / 0x1F5385..0x1F538F
    if (x < 0) x = s16c(x + 0x280); // [WF] MAIN 0x1F53CE..0x1F53D4 / 0x1F5393..0x1F5399
    m.setU16(m.g.x20908c, x & 0xffff);
    m.setU16(m.g.x209090, (mode === 2 ? my - 0x10 : s16c(my - 0x10) - 0x10) & 0xffff); // [WF] MAIN 0x1F53DE..0x1F53E8 / 0x1F53A3..0x1F53B1
  }
  // [WF] MAIN 0x1F5498..0x1F567B background save to 0x190B90 and the blit (0x200FB0 / 0x200F22): pixels only
  m.setU16(m.g.x209094, 0x10); // [WF] MAIN 0x1F5683
}
const cursorDone = (m) => m.setU16(m.g.x20909c, 0); // [WF] MAIN 0x1F570F
// 0x1D6E50(table, mouse, end): button hit test (copied from screens.js).
function hit1D6E50(m, table, mouse, end) {
  let r = end;
  for (let e = table; m.u8(e + 8) !== end; e += 10) {
    if (!mouse) {
      const k = m.u8(e + 9);
      if (k !== 0 && m.u8(m.g.x2122b4 + k) !== 0) { m.setU8(m.g.x2122b4 + k, 0); r = m.u8(e + 8); } // [WF] MAIN 0x1D6E80
    } else {
      const x = m.u16(m.g.x214b52), y = m.u16(m.g.x214b54);
      if (m.u16(e) < x && x < m.u16(e + 4) && m.u16(e + 2) < y && y < m.u16(e + 6)) r = m.u8(e + 8);
    }
  }
  return r;
}

// ------------------------------------------------------------ 0x1C432C -> 0x1D8700
// Returns the 0x1D8700 argument, or null when F10 is held ([0x2122F8] != 0):
// 0x1C4333 JNE 0x1C421C skips the persistence and the campaign and calls the
// front-end dispatcher 0x1EB630 again (prologue + entry case on [0x2095C0]:
// frontEndReentry, or title.js for 3); its loop top then sees F10 (quit).
export function exitToPersist(m) {
  gate(m, 0x1c432c); // [WF] build verdict (verdicts.js)
  if (m.u8(m.g.x2122f8) !== 0) return null; // [WF] MAIN 0x1C432C..0x1C4333 / DD 0x1C5B85..0x1C5B8C
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1C4349
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1C434F
  return m.u16(m.g.x214b46); // [WF] MAIN 0x1C4340..0x1C4348 PUSH (zero-extended word)
}

// ------------------------------------------------------------ 0x1D8700(p): post-mission persistence
function clearWeapons(m, s) { // 8 x (word +0x2125F1, word +0x2125F3) = 0
  // BUILD: stride
  for (let k = 0; k < 8; k++) { m.setU16((m.g.x2124cc + 0x127) + s + 4 * k, 0); m.setU16((m.g.x2124cc + 0x125) + s + 4 * k, 0); }
}
export function run1D8700(m, p) {
  gate(m, 0x1d8700); // [WF] build verdict (verdicts.js)
  p &= 0xffff; // DI = word argument, [WF] MAIN 0x1D8707
  const dd = m.build.id === "dd";
  // Network flag: base skips the agent loop (0x1D8712, unported: base network is unreachable); DD marks the
  // mission won unless already won/lost and pays the reward [0x21B490] * 10000, then runs the same loop.
  const net = m.u8(m.g.x214b75) !== 0;
  if (net && !dd) throw new Unported(0x1d8712, "network game persistence"); // [WF] MAIN 0x1D870B
  const rec = m.build.player.stride * p;
  if (net) {
    const st = m.u8(m.g.x214b2c); // [STATIC] DD 0x1DA8D4
    if (!(st & 6)) m.setU8(m.g.x214b2c, st | 2); // [STATIC] DD 0x1DA8DA..0x1DA8E4
    setU32(m, m.g.x2124cc + rec, u32(m, m.g.x2124cc + rec) + m.u8(m.g.x214b28) * 10000); // [STATIC] DD 0x1DA8F3..0x1DA920 (((5d*8-d)*16+d)*16)
  } // [WF] MAIN 0x1D8720..0x1D873E; DD 0x1DA935 IMUL 0x42D
  for (let a = 0; a < 0x12; a++) { // [WF] MAIN 0x1D8718 / 0x1D8C23..0x1D8C30
    const s = rec + 40 * a;
    // BUILD: stride
    const slot = m.u8((m.g.x2124cc + 0x124) + s); // [WF] MAIN 0x1D8759
    if (slot === 0) continue; // [WF] MAIN 0x1D875F
    // BUILD: stride
    const ped = m.g.x220140 + PED_SIZE * ((m.u8((m.g.x2124cc + 0xb5) + rec) + slot - 1) | 0); // [WF] MAIN 0x1D8767..0x1D877E
    const link = (ped - m.g.x22013e) & 0xffff; // [WF] MAIN 0x1D8788 (compared as BX)
    if (m.u8(m.g.x214b2c) & 2) { // [WF] MAIN 0x1D8782..0x1D8797 won. UNVERIFIED (no recording)
      for (let q = m.g.x220140; q < m.g.x225d40; q += PED_SIZE) { // [WF] MAIN 0x1D879D..0x1D87A8 / 0x1D8A1C..0x1D8A25
        if (m.u16(q + 0x20) !== link || (!dd && (m.u8(q + 0xb) & 1))) continue; // [WF] MAIN 0x1D87AE..0x1D87C0; DD has no [EBP+0xB] & 1 test (fdiff: base 0x1D87BC deleted)
        const ch = m.u8(q + 0x1c); // [WF] MAIN 0x1D87C6
        const bonus = ch & 1 ? 0x32 : ch & 8 ? 0x96 : ch & 4 ? 0x96 : ch & 0x10 ? 0x12c : 0; // [WF] MAIN 0x1D87C9/0x1D8817/0x1D886A/0x1D88BD
        if (bonus) {
          // BUILD: stride
          setU32(m, m.g.x2124cc + rec, u32(m, m.g.x2124cc + rec) + bonus); // [WF] MAIN 0x1D87EC..0x1D87F6 (and 0x1D883A, 0x1D888D, 0x1D88E0)
          m.setU16(q + 0x20, 0); // [WF] MAIN 0x1D87FD
          m.setU8(m.g.x214b2d, (m.u8(m.g.x214b2d) + 1) & 0xff); // [WF] MAIN 0x1D8803..0x1D880D
          continue;
        }
        if (!(ch & 2)) continue; // [WF] MAIN 0x1D8910 persuaded ped
        m.setU8(m.g.x214b2d, (m.u8(m.g.x214b2d) + 1) & 0xff); // [WF] MAIN 0x1D8919..0x1D892B
        m.setU16(q + 0x20, 0); // [WF] MAIN 0x1D891F
        if (m.i16(q + 0x14) < 0) continue; // [WF] MAIN 0x1D8927..0x1D8934 dead recruit
        for (let b = 0; b < 0x12; b++) { // [WF] MAIN 0x1D893A / 0x1D8A07..0x1D8A0C
          const t = rec + 40 * b;
          // BUILD: stride
          if (m.u8((m.g.x2124cc + 0x11d) + t) !== 0xff) continue; // [WF] MAIN 0x1D8971
          m.setU8(m.g.x214b2b, (m.u8(m.g.x214b2b) + 1) & 0xff); // [WF] MAIN 0x1D897E..0x1D8996
          // BUILD: stride
          m.setU16((m.g.x2124cc + 0x120) + t, m.u16(q + 0x3c)); // [WF] MAIN 0x1D8984..0x1D898A
          // BUILD: stride
          m.setU16((m.g.x2124cc + 0x11e) + t, 0x10); // [WF] MAIN 0x1D8991..0x1D899C
          // BUILD: stride
          m.setU8((m.g.x2124cc + 0x11d) + t, pickName1D7570(m)); // [WF] MAIN 0x1D89A3..0x1D89A8 (RNG)
          clearWeapons(m, t); // [WF] MAIN 0x1D89AE..0x1D8A05 (DX = BX ^ EBX = 0)
          break;
        }
      }
    }
    if (m.i16(ped + 0x14) < 0) { // [WF] MAIN 0x1D8A2B..0x1D8A33 dead agent (replayed exact: game/traces/go-lose)
      // BUILD: stride
      m.setU16((m.g.x2124cc + 0x11e) + s, 0xffff); // [WF] MAIN 0x1D8A70
      // BUILD: stride
      m.setU8((m.g.x2124cc + 0x11d) + s, 0xff); // [WF] MAIN 0x1D8A7A
      // BUILD: stride
      m.setU16((m.g.x2124cc + 0x122) + s, 0); // [WF] MAIN 0x1D8A81
      // BUILD: stride
      m.setU16((m.g.x2124cc + 0x120) + s, 0); // [WF] MAIN 0x1D8A8B
      // BUILD: stride
      m.setU8((m.g.x2124cc + 0x124) + s, 0); // [WF] MAIN 0x1D8A89..0x1D8A93 (BL = 0 ^ 0)
      clearWeapons(m, s); // [WF] MAIN 0x1D8A9A..0x1D8AF5
      continue;
    }
    // BUILD: stride
    m.setU16((m.g.x2124cc + 0x11e) + s, 0x10); // [WF] MAIN 0x1D8B25..0x1D8B2D
    // BUILD: stride
    m.setU16((m.g.x2124cc + 0x120) + s, m.u16(ped + 0x3c)); // [WF] MAIN 0x1D8B35..0x1D8B39
    if (m.u8(m.g.x214b2c) & 8) continue; // [WF] MAIN 0x1D8B41..0x1D8B48 aborted: slots kept
    // UNVERIFIED (no recording without bit 8): carried weapons back into the 8 slots.
    clearWeapons(m, s); // [WF] MAIN 0x1D8B4E..0x1D8BA3
    let w = m.u16(ped + 0x3a); // [WF] MAIN 0x1D8BA5..0x1D8BA8
    for (let b = 0; w !== 0 && b < 8; b++) { // [WF] MAIN 0x1D8BAE..0x1D8BB7 / 0x1D8C1A..0x1D8C21
      const o = (w + m.g.x22013e) >>> 0; // [WF] MAIN 0x1D8BF7
      // BUILD: stride
      m.setU16((m.g.x2124cc + 0x125) + s + 4 * b, m.u16(o + 0x14)); // [WF] MAIN 0x1D8C00..0x1D8C04
      // BUILD: stride
      m.setU16((m.g.x2124cc + 0x127) + s + 4 * b, m.u8(o + 0x19)); // [WF] MAIN 0x1D8C0C..0x1D8C11
      w = m.u16(o + 0x1c); // [WF] MAIN 0x1D8C1A
    }
  }
  // Network: player record p becomes record 0 and the player index 0 (base only for p > 0: 0x1D8C36 JNA; DD always).
  if (net && (dd || p > 0)) {
    const n = m.build.player.stride; // [STATIC] DD 0x1DAD66 PUSH 0x42D / base 0x1D8C60 PUSH 0x417
    for (let i = 0; i < n; i++) m.setU8(m.g.x2124cc + i, m.u8(m.g.x2124cc + rec + i)); // [STATIC] DD 0x1DAD78 -> 0x206B43 (forward copy src [ebp+8] = record p, dst record 0)
    m.setU16(m.g.x214b46, 0); // [STATIC] DD 0x1DAD80 / base 0x1D8C7C (BX = 0)
  }
  if (u32(m, m.g.x214b2e) > u32(m, m.g.x214b32)) setU32(m, m.g.x214b2e, u32(m, m.g.x214b32)); // [WF] MAIN 0x1D8C83..0x1D8C92 (unsigned)
}

// ------------------------------------------------------------ 0x1EBFB0: outcome (country takeover, FLICs, game over)
// opts.events: events for the outcome FLIC/wait; opts.flicSkipFrame: skip frame
// of the skippable outcome FLIC; opts.waitTimeout: the 0x870-tick wait ran out.
export function run1EBFB0(m, ctx, opts = {}) {
  gate(m, 0x1ebfb0); // [WF] build verdict (verdicts.js)
  const back = u32(m, m.g.x209398);
  setU32(m, m.g.x2093a0, back + 0x1f400); // [WF] MAIN 0x1EBFC0..0x1EBFCE
  setU32(m, m.g.x214ae0, back + 0x1f400 + 0xfa00); // [WF] MAIN 0x1EBFD3..0x1EBFDA
  m.setU8(m.g.x2093af, 1); // [WF] MAIN 0x1EBFE4
  setU32(m, m.g.x214ad8, back + 0x1f400 + 0xfa00 + 0x1000); // [WF] MAIN 0x1EBFDF..0x1EBFEA
  m.setU8(m.g.x214b7d, 1); // [WF] MAIN 0x1EBFF4
  m.setU8(m.g.x214b65, m.u8(m.g.x218135)); // [WF] MAIN 0x1EBFEF..0x1EBFFA
  m.setU8(m.g.x218135, 1); // [WF] MAIN 0x1EBFFF
  // [WF] MAIN 0x1EC005 0x2001D7(0x13): mode 13h + mouse ranges, no region bytes (title.js)
  if (m.u8(m.g.x214b2c) & 8) { // [WF] MAIN 0x1EC00A..0x1EC014 mission aborted
    setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EC022
    setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1EC028
    setU32(m, m.g.x20fe28, 5); // [WF] MAIN 0x1EC030
    m.setU8(m.g.x2095c0, 1); // [WF] MAIN 0x1EC036 -> 0x1EC2FF return
    return;
  }
  // Everything below is UNVERIFIED: no recording of a won or lost mission yet.
  if (m.u8(m.g.x214b7a) !== 0) reload1EC04F(m, ctx); // [WF] MAIN 0x1EC041..0x1EC057 (drafts/ai4)
  let flic = 0, wait = false; // EBX cue table (0 = no FLIC), [ESP+4]
  const p = m.u16(m.g.x214b46);
  if (m.u8(m.g.x214b2c) & 2) { // [WF] MAIN 0x1EC05C won
    if (m.build.id === "dd" && m.u8(m.g.x214b75) !== 0) { // [STATIC] DD 0x1EEF59..0x1EEF60 network: no takeover
      copyBytes(m, m.g.x20fe2c, m.g.x207ca4, 18); // [STATIC] DD 0x1EF091..0x1EF0A4 (MOVSD x4, MOVSW)
      flic = m.g.x20fbe4; // [STATIC] DD 0x1EF09B EBX = 0x21844C, then the lost test 0x1EF0A6
    } else {
      const e = m.g.x2093cc + 10 * m.u8(m.g.x214b66); // [WF] MAIN 0x1EC069..0x1EC07A
      if (m.u16(e) === 0xff && m.u8(e + 2) === p) m.setU16(e, 0xaa); // [WF] MAIN 0x1EC07C..0x1EC09B
      else { m.setU16(e, 0); m.setU8(e + 2, p & 0xff); } // [WF] MAIN 0x1EC0BF / 0x1EC0C7
      m.setU8(e + 3, 0x1e); // [WF] MAIN 0x1EC0E8
      m.setU8(e + 4, 0x1e); // [WF] MAIN 0x1EC0F1
      setU32(m, m.g.x20fe28, 10); // [WF] MAIN 0x1EC0FF
      let owned = 0;
      for (let c = 0; c < 0x32; c++) // [WF] MAIN 0x1EC110..0x1EC13E
        if (m.u8(m.g.x2093ce + 10 * c) === p && m.i16(m.g.x2093cc + 10 * c) < 0xff) owned++;
      copyBytes(m, m.g.x20fe2c, m.g.x207ca4, 18); // [WF] MAIN 0x1EC14A..0x1EC15F / 0x1EC191..0x1EC1A4
      if (owned === 0x32) { // [WF] MAIN 0x1EC140 campaign won
        flic1F0588(m, ctx, 0, 1, m.g.x20fbe4); // [WF] MAIN 0x1EC16D
        copyBytes(m, m.g.x20fe2c, m.g.x207cb8, 17); // [WF] MAIN 0x1EC163..0x1EC181
        wait = true; // [WF] MAIN 0x1EC185
        m.setU8(m.g.x214b2c, m.u8(m.g.x214b2c) | 0x10); // [WF] MAIN 0x1EC174..0x1EC189
        flic = m.g.x20fc04; // [WF] MAIN 0x1EC154
      } else flic = m.g.x20fbe4; // [WF] MAIN 0x1EC19B
    }
  }
  if (m.u8(m.g.x214b2c) & 4) { // [WF] MAIN 0x1EC1A6 lost
    // BUILD: stride
    const rec = m.g.x2124cc + m.build.player.stride * m.i16(m.g.x214b46); // [WF] MAIN 0x1EC1C0 MOVSX; DD 0x1EF0C7 IMUL 0x42D
    let alive = false;
    // BUILD: stride
    // BUILD: stride
    for (let a = 0; a < 0x12; a++) if (m.i16((m.g.x2124cc + 0x11e) - m.g.x2124cc + rec + 40 * a) > 0) alive = true; // [WF] MAIN 0x1EC1C0..0x1EC201
    if (alive) { copyBytes(m, m.g.x20fe2c, m.g.x207ccc, 18); flic = m.g.x20fbc4; } // [WF] MAIN 0x1EC209..0x1EC21C
    else { // [WF] MAIN 0x1EC220..0x1EC24F game over: new game
      setU32(m, m.g.x20fe28, 10); // [WF] MAIN 0x1EC230
      m.setU8(m.g.x214b2c, m.u8(m.g.x214b2c) | 0x10); // [WF] MAIN 0x1EC243
      copyBytes(m, m.g.x20fe2c, m.g.x207ce0, 18); // [WF] MAIN 0x1EC249..0x1EC24D
      flic = m.g.x20fbf8;
      newGame(m, ctx); // [WF] MAIN 0x1EC24F 0x1D78B0
    }
  }
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EC25B
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1EC261
  if (flic && wait) {
    flic1F0588(m, ctx, 0, 1, flic); // [WF] MAIN 0x1EC27C
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1EC286
    m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1EC28C
    // opts.queue (campaignToFrontEnd): shared with the re-entry, which gets what the wait left
    const ev = opts.queue ?? [...(opts.events ?? [])];
    const done = () => m.u8(m.g.x214b6f) || m.u8(m.g.x214b71) || m.u8(m.g.x214b6e) || m.u8(m.g.x214b70) || m.u8(m.g.x2093ae) <= 0x7f; // [WF] MAIN 0x1EC298..0x1EC2C3
    while (!done()) { // [WF] MAIN 0x1EC2C5..0x1EC2CC timeout 0x870 ticks of [0x214B08] (wall clock)
      if (ev.length) apply(m, ev.shift());
      else if (opts.waitTimeout) break;
      else throw new Unported(0x1ec2a1, "outcome wait: no event or timeout ends it");
    }
    if (!opts.queue) for (const e of ev) apply(m, e);
  } else if (flic) {
    flic1F0588(m, ctx, 1, 1, flic, opts.flicSkipFrame ?? null); // [WF] MAIN 0x1EC2E1 (skippable)
    for (const e of opts.events ?? []) apply(m, e);
  }
  setU32(m, m.g.x20fe28, 5); // [WF] MAIN 0x1EC2E9
  run1EF970(m, ctx); // [WF] MAIN 0x1EC2F3
  m.setU8(m.g.x2095c0, 1); // [WF] MAIN 0x1EC2F8
}

// 0x1EC04F..0x1EC05C (drafts/ai4): sound-1 (table 0x20FB40: sound-1.dat into DOS memory,
// sound-1.tab on the heap) is loaded again after a won/lost mission, then 0x1EC750
// registers its samples. Environment inputs (ctx.frontend.env.reload, else the
// segment env): alloc [sound-1.tab], dosAlloc, rncTail; heapGlobals (Watcom heap
// words after this nmalloc; the front-end prologue that follows sets them again).
function reload1EC04F(m, ctx) {
  const f = fe(ctx), saved = f.env;
  f.env = { ...saved, ...(saved.reload ?? {}) };
  try {
    const st = { alloc: 0, heapCall: false };
    load1CEC20(m, ctx, st, m.g.x20fb40); // [WF] MAIN 0x1EC04A..0x1EC04F
    if (st.heapCall) {
      const hg = f.env.heapGlobals;
      if (!hg) throw new Unported(0x1f135c, "Watcom heap words after the sound-1 reload not supplied");
      for (const [a, v] of Object.entries(hg)) setU32(m, Number(a), v);
    }
    samples1EC750(m, ctx); // [WF] MAIN 0x1EC057
  } finally { f.env = saved; }
}

// ------------------------------------------------------------ 0x1C4362 -> 0x1EB630 entry case -> 0x1EBF20(state)
// Returns the state passed to 0x1EBF20. events: arrive before the entry FLIC
// (mscrenup), e.g. the ESC release after an abort.
// Also the F10 path from the mission exit (0x1C4333 -> 0x1C421C), which
// reaches the prologue with [0x2095C0] as the mission left it.
// late: events that arrived after the entry FLIC's scancode reset (recorded input, providers `late`).
export function frontEndReentry(m, ctx, events = [], late = []) {
  gate(m, 0x1ebfb0); // [WF] build verdict (verdicts.js): campaign re-entry case of the 0x1EB630 prologue
  // 0x1C421C CALL 0x1EB630: the prologue (asset loads, sprite fix-ups, buffer
  // pointers, latch clear, [0x20FE28] = 5) is title.js's, which stops with
  // Unported at the entry-case jump 0x1EB78C for [0x2095C0] != 3.
  const mode = m.u8(m.g.x2095c0);
  if (mode === 3) throw new Unported(at(m, 0x1eb794, 0x1ee59a), "title entry after a mission");
  try { title(m, ctx, []); throw new Error("title() ran past the prologue"); } catch (e) {
    if (!(e instanceof Unported) || e.address !== at(m, 0x1eb78c, 0x1ee585)) throw e;
  }
  let state;
  if (mode === 0) state = 0; // [WF] MAIN 0x1EB828..0x1EB82A (jump table 0x1EB5F0[0]) UNVERIFIED
  else if (mode === 2) { // [WF] MAIN 0x1EB7F5 (table 0x1EB5F0[2]; DD 0x1EE5FB): the title case's mscrenup tail
    copyBytes(m, m.g.x20fe2c, m.g.x207c68, 18); // [WF] MAIN 0x1EB7F5..0x1EB805 "data/mscrenup.dat"
    if (m.u8(m.g.x214b7a) && m.u8(m.g.x2093af)) ctx.ail?.playSample?.(1); // [WF] MAIN 0x1EB807 0x1EC860(1): no region bytes
    for (const e of events) apply(m, e); // before the FLIC's 0x1F059A reset
    events = [];
    flic1F0588(m, ctx, 0, 1, m.g.x20f988); // [WF] MAIN 0x1EB818
    m.setU8(m.g.x2095c1, 1); // [WF] MAIN 0x1EB81D..0x1EB822
    state = 0; // [WF] MAIN 0x1EB828..0x1EB82A
  } else if (mode === 1) { // [WF] MAIN 0x1EB830 (table 0x1EB5F0[1])
    copyBytes(m, m.g.x20fe2c, m.g.x207c68, 18); // [WF] MAIN 0x1EB830..0x1EB840 "data/mscrenup.dat"
    if (m.u8(m.g.x214b7a) && m.u8(m.g.x2093af)) ctx.ail?.playSample?.(1); // [WF] MAIN 0x1EB842 0x1EC860(1): no region bytes
    for (const e of events) apply(m, e); // before the FLIC's 0x1F059A reset
    events = [];
    flic1F0588(m, ctx, 0, 1, m.g.x20f988); // [WF] MAIN 0x1EB855
    m.setU8(m.g.x2095c1, 1); // [WF] MAIN 0x1EB85D
    state = 8; // [WF] MAIN 0x1EB863
    if (m.u8(m.g.x214b2c) & 0x10) { m.setU8(m.g.x2095c0, 0); state = 0; } // [WF] MAIN 0x1EB86B..0x1EB87E UNVERIFIED
  } else throw new Unported(at(m, 0x1eb78c, 0x1ee585), `front-end entry with [0x2095C0] = ${mode} after a mission`);
  for (const e of events) apply(m, e);
  for (const e of late) apply(m, e);
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1EB882..0x1EB884
  return state; // [WF] MAIN 0x1EB889..0x1EB88E PUSH state; CALL 0x1EBF20
}

// Segment campaign (0x1EBFB0 entry) -> 0x1EBF20 entry.
// Returns null when F10 is down after the outcome: 0x1C4362 CMP [0x2122F8], 1;
// JNE 0x1C421C not taken -> 0x1C436F, 0x1C4210 returns to main 0x1DB9D2
// (shutdown, no LOGGING OUT exit, no dispatcher).
export function campaignToFrontEnd(m, ctx, events = [], opts = {}) {
  gate(m, 0x1ebfb0); // [WF] build verdict (verdicts.js)
  events = [...events];
  run1EBFB0(m, ctx, { ...opts, queue: events }); // the outcome wait (campaign won) takes events from the front
  if (m.u8(m.g.x2122f8) === 1) { for (const e of events) apply(m, e); return null; } // [WF] MAIN 0x1C4362..0x1C4369 / DD 0x1C5BBB..0x1C5BC2
  return frontEndReentry(m, ctx, events);
}

// ------------------------------------------------------------ 0x1EBF20(state) from the prologue path -> screen call
// 0x1EBF20 (copied from screens.js enter1EBF20, not exported there).
function enter1EBF20(m, ctx, state) {
  const name = u32(m, m.g.x20f4f0 + 4 * state); // [WF] MAIN 0x1EBF27
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EBF3B
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1EBF41
  strcpy(m, m.g.x20fe2c, name); // [WF] MAIN 0x1EBF47 0x1F11BF
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1EBF51
  if (m.u8(m.g.x2095c1) !== 0) m.setU8(m.g.x2095c1, 0); // [WF] MAIN 0x1EBF57..0x1EBF71 (0x200166 DAC upload of [0x214AD0])
  flic1F0588(m, ctx, 0, 0, m.g.x20f988); // [WF] MAIN 0x1EBF77..0x1EBF80
  // [WF] MAIN 0x1EBF8D 0x1EBE70, 0x1EBF92 0x1EBE20: background copies (heap)
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EBF97
}
// From the 0x1EBF20 call at 0x1EB88E (first screen after the prologue) to
// the screen call; only state 8 (debrief) is ported here.
export function debriefEntry(m, ctx, state, events = [], hooks = {}) {
  gate(m, 0x1cd020); // [WF] build verdict (verdicts.js)
  enter1EBF20(m, ctx, state);
  for (const e of events) apply(m, e);
  setU32(m, m.g.x20909c, 0); // [WF] MAIN 0x1EB896..0x1EB89C
  if (state === 10 || state === 6) throw new Unported(0x1eb8a5, `state ${state} right after re-entry`); // [WF] MAIN 0x1EB8A2 / 0x1EB8B3
  if (m.u8(m.g.x2122f8) !== 0) return { quit: true }; // [WF] MAIN 0x1EB8BE..0x1EB8C7 F10: state 6, the rest is menus.js quitFromTop
  hooks.head?.(state); // [WF] MAIN 0x1EB8D7 0x1EBE20 (heap); switch 0x1EB8EB table 0x1EB600 (runtime stop "mainMenuFrame")
  if (state !== 8) throw new Unported(0x1eb8eb, `screen ${state} after re-entry (not ported here)`);
  // [WF] MAIN 0x1EBBE8 CALL 0x1CD020 -> stop at its entry
}

// ------------------------------------------------------------ debrief 0x1CD020
// DEBRIEF_BUTTONS = g.x20f838 // {x0,y0,x1,y1,id,key}: 0 REPLAY 'R', 1 ACCEPT ENTER, 2 MENU ESC, end 3
// From the 0x1CD020 entry to the next 0x1EBF20 entry. The loop free-runs
// (no pacer): each iteration is idempotent on the data region unless an
// event changed the latches or key bytes, so the JS runs one iteration, then
// applies the next event, until an iteration exits. Events still queued at
// the exit are applied at the end (before the 0x1EBF20 stop).
export function debrief(m, ctx, events = []) {
  gate(m, 0x1cd020); // [WF] build verdict (verdicts.js)
  const queue = [...events];
  while (m.u8(m.g.x214b71) === 1 || m.u8(m.g.x214b70) === 1) { // [WF] MAIN 0x1CD03E..0x1CD04E busy wait
    if (!queue.length) throw new Unported(0x1cd040, "debrief entry: button still held, no release event");
    apply(m, queue.shift());
  }
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1CD052
  m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1CD058
  m.setU8(m.g.x2122b5, 0); // [WF] MAIN 0x1CD05E
  m.setU8(m.g.x2122d0, 0); // [WF] MAIN 0x1CD064
  const rec = REC_SIZE * m.i16(m.g.x214b46); // MOVSX, [WF] MAIN 0x1CD06D..0x1CD08B
  // [WF] MAIN 0x1CD06A..0x1CD733 team slots: recovered weapons submitted to research (0x1CD1C9..0x1CD711,
  // ddsave.js submitRecovered, the rule of menus.js debriefStart; was a throw at 0x1CD1C9; UNVERIFIED)
  submitRecovered(m, (mm) => run1EA1C0(mm, ctx));
  // BUILD: stride
  setU32(m, m.g.x2124cc + 4 + rec, Math.imul(u32(m, m.g.x2124cc + 4 + rec), 4)); // [WF] MAIN 0x1CD764..0x1CD77A (LEA ECX*4)
  setU32(m, m.g.x214b36, Math.imul(u32(m, m.g.x214b36), 4)); // [WF] MAIN 0x1CD75E..0x1CD76A, 0x1CD7B7
  // [WF] MAIN 0x1CD780..0x1CD7A6 days/hours (registers/stack, text only); 0x1CD7BD 0x1ECA90 title (drawing)
  let exit = false, ret = 0; // [EBP-0x14], [EBP-0x1C]
  for (;;) {
    // [WF] MAIN 0x1CD7D0..0x1CE106 drawing: 0x1EBE20, 0x1ECB80, 0x1ECC20, 0x1CC720, 0x1ECF80 texts, REPLAY button
    let b = 3; // [EBP-0xC] (3 at entry 0x1CD03B and after every iteration 0x1CE194)
    if (m.u8(m.g.x214b6f) !== 0) { // [WF] MAIN 0x1CE10E
      m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1CE122
      b = hit1D6E50(m, m.g.x20f838, 1, 3); // [WF] MAIN 0x1CE128
    }
    if (b === 3) b = hit1D6E50(m, m.g.x20f838, 0, 3); // [WF] MAIN 0x1CE133..0x1CE142
    if (b === 0) { if (m.u8(m.g.x214b78) && m.u8(m.g.x214b2c) !== 2) { ret = 7; exit = true; } } // [WF] MAIN 0x1CE15C..0x1CE17C REPLAY (DO IT AGAIN)
    else if (b === 1) { ret = 2; exit = true; } // [WF] MAIN 0x1CE181..0x1CE18B ACCEPT
    else if (b === 2) exit = true; // [WF] MAIN 0x1CE190 MENU (ret stays 0)
    cursorDraw(m); // [WF] MAIN 0x1CE198
    cursorDone(m); // [WF] MAIN 0x1CE1A2 (after the 0x1EBEC0 present)
    if (exit) break; // [WF] MAIN 0x1CE1A7
    if (!queue.length) throw new Unported(0x1cd7d0, "debrief free loop: no event ends it");
    apply(m, queue.shift());
  }
  if (m.u8(m.g.x2095c4) === 1) run1EA1C0(m, ctx); // [WF] MAIN 0x1CE1B1..0x1CE1BA 0x1EA1C0 research commit (was a throw; UNVERIFIED)
  const c = m.u8(m.g.x214b66);
  const kills = m.u8(m.g.x214b24) + m.u8(m.g.x214b25) + m.u8(m.g.x214b26) + m.u8(m.g.x214b27) + m.u8(m.g.x214b29); // [WF] MAIN 0x1CE1D4..0x1CE1FE
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1CE20F
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1CE221
  copyBytes(m, m.g.x20fe2c, m.g.x2040d0, 16); // [WF] MAIN 0x1CE229..0x1CE22C "data/mdeout.dat"
  setU32(m, m.g.x2093d2 + 10 * c, u32(m, m.g.x2093d2 + 10 * c) - Math.imul(kills, 100)); // [WF] MAIN 0x1CE21A..0x1CE22D population (UNVERIFIED for kills > 0)
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1CE238
  if (m.u8(m.g.x214b7a) && m.u8(m.g.x2093af)) ctx.ail?.playSample?.(2); // [WF] MAIN 0x1CE23E 0x1EC860(2): no region bytes
  flic1F0588(m, ctx, 0, 0, m.g.x20f988); // [WF] MAIN 0x1CE24F
  // [WF] MAIN 0x1CE257 0x1EBE70 (heap)
  // dispatcher 0x1EBC12 [ESP+4] = ret; 0x1EBC16..0x1EBC30: ret != 10, != 8 (prev), != 6 -> 0x1EBF20(ret)
  if (ret === 10 || ret === 8 || ret === 6) throw new Unported(0x1ebc16, `debrief returned ${ret}`);
  for (const e of queue) apply(m, e);
  return ret;
}
