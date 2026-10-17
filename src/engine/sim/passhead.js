// Port of two mission-loop calls of MAIN.EXE, drafted by a subagent ([WF]
// tags), integrated by the main session; exercised paths [PROVEN] (ledger):
//   0x1E08B0  first call of every pass after the first (0x1C4255)
//   0x1EC920  digital-sound queue service (0x1C4283, loop EBX > 2)
// Every rule cites the disassembly address it comes from. Everything is read
// from and written to MAIN's data region at its original linear address
// (Machine). Heap/driver inputs are explicit ctx members:
//   ctx.anim.frameNext/frameLast  HFRA-0.ANI copy at [0x209368] ([PROVEN] ledger)
//   ctx.sounds                    SOUND-0.TAB copy at [0x209380] ([PROVEN] ledger)
//   ctx.ail                       AIL digital-driver calls (0x1F03CF/E3/ED), see run1EC920
// Branches that are not ported throw an Error naming the first address.

// PED0 = g.x220140 // [WF] MAIN 0x1E28B2, 0x1E384D: pedestrian record 0
const PED_SIZE = 0x5c; // [WF] MAIN 0x1E28AF
// THING = g.x22013e // [WF] MAIN 0x1E389A: thing handle base
// Player record stride: m.build.player.stride (base 1047, [WF] MAIN 0x1E2880..0x1E289E: ((p*33)*4 - p)*8 - p; DD 0x42D).
const END = -0x63; // [WF] MAIN 0x1E27E0: table terminator word -99
import { view1D2330 } from "./view.js";

const s8 = (v) => (v << 24) >> 24;
const s16 = (v) => (v << 16) >> 16;

function unported(address, what) {
  throw new Error(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
}
function u32(m, a) {
  return m.view.getUint32(m.offset(a, 4), true);
}
// Watcom IDIV: truncates toward zero; #DE on zero.
function idiv(a, b, at) {
  if ((b | 0) === 0) unported(at, "divide by zero");
  return Math.trunc((a | 0) / (b | 0)) | 0;
}

// ------------------------------------------------------------- shared helpers
// Player record offset 1047 * s16[0x214B46] ([WF] MAIN 0x1E2880).
function playerOffset(m) {
  return m.i16(m.g.x214b46) * m.build.player.stride;
}
// u8 [0x212581 + o]: first ped index of the player's team ([WF] MAIN 0x1E28A2).
function teamBase(m) {
  // BUILD: stride
  return m.u8((m.g.x2124cc + 0xb5) + playerOffset(m));
}
// Selected agent ped: base + s8 [0x212582 + o] ([WF] MAIN 0x1E3835..0x1E3852).
function selectedPed(m) {
  const o = playerOffset(m);
  // BUILD: stride
  return m.g.x220140 + (m.u8((m.g.x2124cc + 0xb5) + o) + s8(m.u8((m.g.x2124cc + 0xb6) + o))) * PED_SIZE;
}

// Mouse-rectangle test shared by 0x1E27D0/0x1E2590/0x1E2B00
// ([WF] MAIN 0x1E2815..0x1E286D): x+s8[+8] <= mx < that+u8[+6], same for y.
function hit(m, rec) {
  let a = m.u16(rec + 2) + s8(m.u8(rec + 8));
  const mx = m.u16(m.g.x214b52);
  if (mx < a) return false;
  a += m.u8(rec + 6);
  if (mx >= a) return false;
  a = m.u16(rec + 4) + s8(m.u8(rec + 9));
  const my = m.u16(m.g.x214b54);
  if (my < a) return false;
  a += m.u8(rec + 7);
  return my < a;
}

// Button flags shared by the hit paths ([WF] MAIN 0x1E28C1..0x1E28FB):
// args are the values passed on the stack, the globals are live.
function consumeButtons(m, b6f, b6e) {
  m.setU16(m.g.x212146, 0); // [WF] MAIN 0x1E28C7
  if (b6f) {
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E28D4
    m.setU16(m.g.x212146, 1); // [WF] MAIN 0x1E28DA
  }
  m.setU16(m.g.x212144, 0); // [WF] MAIN 0x1E28E9
  if (b6e) {
    m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1E28F6
    m.setU16(m.g.x212144, 1); // [WF] MAIN 0x1E28FB
  }
}

// 0x1E0270: advance a panel record's animation frame (+0x0C) through the
// HFRA-0.ANI frame table; returns the new frame's "last" bit.
function advanceFrame(m, ctx, rec) {
  const f = ctx.anim.frameNext(m.u16(rec + 0xc)); // [WF] MAIN 0x1E0277..0x1E028A
  m.setU16(rec + 0xc, f); // [WF] MAIN 0x1E028E
  return ctx.anim.frameLast(f); // [WF] MAIN 0x1E02A1..0x1E02A5
}

// Clears the 10 bytes 0x211F78..0x211F81 of entry (s8 id - 1) * 11.
function clearEntry11(m, rec) {
  const idx = (s8(m.u8(rec + 0xb)) - 1) * 11; // [WF] MAIN 0x1E2A45..0x1E2A4A
  for (let a = m.g.x211f78; a <= m.g.x211f78 + 0x9; a++) m.setU8(a + idx, 0); // [WF] MAIN 0x1E2A4F..0x1E2ACD
}

// --------------------------------------------------------------- 0x1E27D0
// Panel table at 0x209142 (18-byte records, -99 terminated): agent selectors.
function f1E27D0(m, ctx, tbl, sel, b6f, b6e) {
  let result = 0; // EDI ([WF] MAIN 0x1E27DB)
  for (let rec = tbl; s16(m.u16(rec)) !== END; rec += 0x12) {
    const state = m.u16(rec);
    let clear = false; // false: L2A3B (clear only if +0x0A != 0); true: L2A45
    let decided = false;
    if (state <= 4) {
      // [WF] MAIN 0x1E27FD jump table 0x1E27B8
      if (state === 1 || state === 3) {
        if (state === 3 && m.u8(rec + 0xa) !== 0) {
          result = s8(m.u8(rec + 0xb)) & 0xffff; // [WF] MAIN 0x1E2938 MOVSX DI
        } else if ((b6f | b6e) !== 0 && hit(m, rec)) {
          if (state === 1) {
            // L2880 via 0x1E286D
            if (selectablePed(m, rec)) {
              consumeButtons(m, b6f, b6e);
              m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E2907
              m.setU16(rec, (state + 2) & 0xffff); // [WF] MAIN 0x1E290B
              clear = decided = true;
            }
          } else {
            consumeButtons(m, b6f, b6e); // [WF] MAIN 0x1E29B8..0x1E29F1
            m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E29FA
            clear = decided = true;
          }
        } else if (state === 1) {
          // L286F
          if (sel === s8(m.u8(rec + 0xb)) && selectablePed(m, rec)) {
            consumeButtons(m, b6f, b6e);
            m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E2907
            m.setU16(rec, (state + 2) & 0xffff); // [WF] MAIN 0x1E290B
            clear = decided = true;
          }
        } else {
          // L2A00 (state 3, idle)
          if (sel !== s8(m.u8(rec + 0xb)) && m.u16(m.g.x212150) !== 2) {
            m.setU16(rec, 1); // [WF] MAIN 0x1E2A17
            m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E2A1C
            clear = decided = true;
          }
        }
      } else if (state === 2) {
        if (advanceFrame(m, ctx, rec)) m.setU16(rec, (m.u16(rec) + 1) & 0xffff); // [WF] MAIN 0x1E2919..0x1E2926
        m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E2929
        clear = decided = true;
      } else if (state === 4) {
        if (advanceFrame(m, ctx, rec)) m.setU16(rec, 1); // [WF] MAIN 0x1E2A23..0x1E2A30
        m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E2A35
        clear = decided = true;
      }
    }
    if (!decided) clear = m.u8(rec + 0xa) !== 0; // [WF] MAIN 0x1E2A3B
    if (clear) clearEntry11(m, rec);
  }
  return result;
}
// L2880: the agent's ped must have bit 2 of +0x1D ([WF] MAIN 0x1E2880..0x1E28BB).
function selectablePed(m, rec) {
  const ped = m.g.x220140 + (s8(m.u8(rec + 0xb)) - 1 + teamBase(m)) * PED_SIZE;
  return (m.u8(ped + 0x1d) & 4) !== 0;
}

// --------------------------------------------------------------- 0x1E2590
// Panel table at 0x2091C0 (mode buttons). Returns DI (never set except case 3).
function f1E2590(m, ctx, tbl, sel, b6f, b6e) {
  let result = 0; // [WF] MAIN 0x1E259B
  for (let rec = tbl; s16(m.u16(rec)) !== END; rec += 0x12) {
    const state = m.u16(rec);
    if (state > 4) continue; // [WF] MAIN 0x1E25B2
    if (state === 1) {
      if (((b6f | b6e) !== 0 && hit(m, rec)) || sel === s8(m.u8(rec + 0xb))) {
        consumeButtons(m, b6f, b6e); // [WF] MAIN 0x1E2640..0x1E267A
        m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E2686
        m.setU16(rec, 3); // [WF] MAIN 0x1E268A (state + 2)
      }
    } else if (state === 2) {
      if (advanceFrame(m, ctx, rec)) m.setU16(rec, (m.u16(rec) + 1) & 0xffff); // [WF] MAIN 0x1E2696..0x1E26A7
      m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E279D
    } else if (state === 3) {
      if (m.u8(rec + 0xa) !== 0) {
        result = s8(m.u8(rec + 0xb)) & 0xffff; // [WF] MAIN 0x1E26B5
      } else if ((b6f | b6e) !== 0 && hit(m, rec)) {
        consumeButtons(m, b6f, b6e); // [WF] MAIN 0x1E2735..0x1E2770
        m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E279D
      } else if (sel !== s8(m.u8(rec + 0xb))) {
        m.setU16(rec, 1); // [WF] MAIN 0x1E2798
        m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E279D
      }
    } else if (state === 4) {
      if (advanceFrame(m, ctx, rec)) m.setU16(rec, 1); // [WF] MAIN 0x1E278B..0x1E2798
      m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E279D
    }
  }
  return result;
}

// --------------------------------------------------------------- 0x1E2B00
// Panel table at 0x209286 (weapon slots). Returns the first active id.
function f1E2B00(m, ctx, tbl, sel, b6f, b6e) {
  let result = 0; // ESI ([WF] MAIN 0x1E2B0B)
  for (let rec = tbl; s16(m.u16(rec)) !== END; rec += 0x12) {
    const state = m.u16(rec);
    let decided = false;
    if (state <= 4) {
      if (state === 1) {
        if (((b6f | b6e) !== 0 && hit(m, rec)) || sel === s8(m.u8(rec + 0xb))) {
          consumeButtons(m, b6f, b6e); // [WF] MAIN 0x1E2BB0..0x1E2BEA
          m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E2BF6
          m.setU16(rec, 3); // [WF] MAIN 0x1E2BFA (state + 2)
          decided = true;
        }
      } else if (state === 2) {
        if (advanceFrame(m, ctx, rec)) m.setU16(rec, (m.u16(rec) + 1) & 0xffff); // [WF] MAIN 0x1E2C06..0x1E2C13
        m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E2C16
        decided = true;
      } else if (state === 3) {
        if (m.u8(rec + 0xa) !== 0) {
          if (result === 0) result = s8(m.u8(rec + 0xb)) & 0xffff; // [WF] MAIN 0x1E2C25..0x1E2C2E
        } else if ((b6f | b6e) !== 0 && hit(m, rec)) {
          consumeButtons(m, b6f, b6e); // [WF] MAIN 0x1E2CAE..0x1E2CE9
          m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E2CF2
          decided = true;
        } else if (sel !== s8(m.u8(rec + 0xb))) {
          m.setU16(rec, 1); // [WF] MAIN 0x1E2D05
          m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E2D0A
          decided = true;
        }
      } else if (state === 4) {
        if (advanceFrame(m, ctx, rec)) m.setU16(rec, 1); // [WF] MAIN 0x1E2D11..0x1E2D1E
        m.setU8(rec + 0xa, 2); // [WF] MAIN 0x1E2D23
        decided = true;
      }
    }
    if (decided || m.u8(rec + 0xa) !== 0) m.setU8(m.g.x211fa5 + s8(m.u8(rec + 0xb)), 0); // [WF] MAIN 0x1E2D29..0x1E2D35
  }
  return result;
}

// --------------------------------------------------- 0x1E2D50 / 0x1E2DD0
// Reset the 8 weapon-slot records 0x209286 from the template 0x2091E4.
function copySlot(m, i) {
  const s = m.g.x2091e4 + 18 * i, d = m.g.x209286 + 18 * i;
  m.setU16(d, m.u16(s)); // [WF] MAIN 0x1E2D61..0x1E2D69
  m.setU8(d + 0xa, m.u8(s + 0xa)); // [WF] MAIN 0x1E2D71..0x1E2D78
  m.setU16(d + 0xc, m.u16(s + 0xc)); // [WF] MAIN 0x1E2D7F..0x1E2D87
  m.setU16(d + 0xe, m.u16(s + 0xe)); // [WF] MAIN 0x1E2D8F..0x1E2D97
  m.setU16(d + 0x10, m.u16(s + 0x10)); // [WF] MAIN 0x1E2D9F..0x1E2DA7
  m.setU8(m.g.x211fa6 + i, 0); // [WF] MAIN 0x1E2DB2
}
function f1E2D50(m) {
  for (let i = 0; i < 8; i++) copySlot(m, i); // [WF] MAIN 0x1E2D53..0x1E2DBC
  m.setU16(m.g.x21214c, 0); // [WF] MAIN 0x1E2DC0
}
function f1E2DD0(m) {
  for (let i = 0; i < 8; i++) {
    const w = m.u16(m.g.x209286 + 18 * i); // [WF] MAIN 0x1E2DE4
    if (w === 2 || w === 3) continue; // [WF] MAIN 0x1E2DEB..0x1E2DF5
    copySlot(m, i); // [WF] MAIN 0x1E2DF7..0x1E2E3D (same field list)
  }
  m.setU16(m.g.x21214c, 0); // [WF] MAIN 0x1E2E4C
}

// --------------------------------------------------------------- 0x1E3810
// Weapon type -> slot icon id, jump table 0x1E37B4 ([WF] MAIN 0x1E38B0..0x1E38F6).
const SLOT_ICON = [null, 0x4b, 0x4f, 0x53, 0x57, 0x5b, 0x5f, 0x63, 0x67, 0x6b, 0x6f, 0x73, 0x77, 0x83, 0x83, 0x83, 0x87, 0x8b, 0x8b, 0x8b];
function f1E3810(m) {
  const o = playerOffset(m);
  // BUILD: stride
  const selIdx = s8(m.u8((m.g.x2124cc + 0xb6) + o)); // [WF] MAIN 0x1E383B
  // BUILD: stride
  const ped = m.g.x220140 + (m.u8((m.g.x2124cc + 0xb5) + o) + selIdx) * PED_SIZE; // [WF] MAIN 0x1E3835..0x1E3852
  const st = m.u8(ped + 0x19);
  if (st === 0x18 || st === 0x19) f1E2D50(m); // [WF] MAIN 0x1E3857..0x1E385F
  else if ((m.u8(ped + 0xb) & 1) && m.u8(m.g.x211f82 + selIdx * 11) < 2) f1E2D50(m); // [WF] MAIN 0x1E3861..0x1E3873
  if (m.u8(ped + 0x19) === 0xa) f1E2DD0(m); // [WF] MAIN 0x1E3878..0x1E387E
  let link = m.u16(ped + 0x3a); // [WF] MAIN 0x1E3883
  let slot = m.g.x209286; // [WF] MAIN 0x1E3887
  while (link !== 0) {
    const w = m.g.x22013e + link; // [WF] MAIN 0x1E389A
    const t = m.u8(w + 0x19); // [WF] MAIN 0x1E38A0
    const icon = t <= 0x13 ? SLOT_ICON[t] : null; // [WF] MAIN 0x1E38A3
    if (icon !== null) f1E3920(m, ped, slot, w, icon); // [WF] MAIN 0x1E38FE
    slot += 0x12; // [WF] MAIN 0x1E3906
    link = m.u16(w + 0x1c); // [WF] MAIN 0x1E3909
  }
}
function f1E3920(m, ped, slot, w, icon) {
  const st = m.u16(slot); // [WF] MAIN 0x1E3932
  const handle = (w - m.g.x22013e) & 0xffff; // [WF] MAIN 0x1E3935
  const held = handle === m.u16(ped + 0x44);
  if (st === 0) {
    m.setU16(slot, held ? 3 : 1); // [WF] MAIN 0x1E3940..0x1E394D
    m.setU8(slot + 0xa, 2); // [WF] MAIN 0x1E3952
    m.setU16(slot + 0x10, icon); // [WF] MAIN 0x1E3956
    return;
  }
  if (st === 1 && held) {
    m.setU16(slot, 3); // [WF] MAIN 0x1E3969
    m.setU8(slot + 0xa, 2); // [WF] MAIN 0x1E396E
    m.setU16(slot + 0x10, icon); // [WF] MAIN 0x1E3972
    return;
  }
  if (m.u16(slot) === 3 && m.u16(ped + 0x44) === 0 && m.i16(w + 0x14) < 0 && m.u8(slot + 0xa) === 0) {
    m.setU16(slot, 1); // [WF] MAIN 0x1E3997
    m.setU16(slot + 0x10, icon); // [WF] MAIN 0x1E399C
    m.setU8(slot + 0xa, 2); // [WF] MAIN 0x1E39A2
    m.setU16(m.g.x21214c, 0); // [WF] MAIN 0x1E39A6
  }
}

// ------------------------------------------------ status text 0x1E03C0 etc.
// 0x1E02B0: copy a NUL-terminated string centred into a 16-byte field.
function centred(m, dst, src) {
  let len = 0;
  while (m.u8(src + len) !== 0) len++; // [WF] MAIN 0x1E02BD..0x1E02C6 (REPNE SCASB)
  const t = 16 - s16(len); // [WF] MAIN 0x1E02C7..0x1E02CF
  const pad = s16(Math.trunc(t / 2)); // [WF] MAIN 0x1E02D1..0x1E02D8 (signed /2)
  const stop = s16(pad + len); // [WF] MAIN 0x1E02DE
  let p = src;
  for (let i = 0; i < 16; i++) {
    if (i < pad || i >= stop) m.setU8(dst + i, 0x20); // [WF] MAIN 0x1E02F0..0x1E02FA
    else m.setU8(dst + i, m.u8(p++)); // [WF] MAIN 0x1E02FF..0x1E0302
  }
}
const lang = (m) => m.u8(m.g.x20e53d); // [WF] MAIN 0x1E043C
const text = (m, table) => u32(m, table + 4 * lang(m)); // [WF] MAIN 0x1E0441
// Event-message switch 0x1E0370 on word +4 of the 14-byte records at 0x233E6A.
const EVENT_TEXT = (g) => ({ 1: g.x208468, 2: g.x208480, 3: g.x208474, 5: g.x208438, 10: g.x208480, 11: g.x20848c, 14: g.x208444, 15: g.x208450, 16: g.x20845c });
// 0x1E0310: the two "mission complete" panel lines (language-indexed tables) into 0x214594 / 0x2145A4.
export function run1E0310(m) {
  centred(m, m.g.x214594, text(m, m.g.x208498)); // [STATIC] MAIN 0x1E0310..0x1E0325
  centred(m, m.g.x2145a4, text(m, m.g.x2084a4)); // [STATIC] MAIN 0x1E032A..0x1E0341
}
// DD 0x1E30E0 with the network flag [0x214B75] set (DD 0x1E30E2..0x1E3116 / 0x1E3143..0x1E3148): the
// same two panel lines from the network tables DD 0x20BC44 / 0x20BC50 (language-indexed; DD-only
// literals, no base counterpart is read by base 0x1E0310). [STATIC] DD_MAIN.canon.bin
export function run1E30E0net(m) {
  centred(m, m.g.x214594, text(m, m.dg.d20bc44)); // [STATIC] DD 0x1E30EB..0x1E30FF
  centred(m, m.g.x2145a4, text(m, m.dg.d20bc50)); // [STATIC] DD 0x1E3104..0x1E3148
}
function f1E03C0(m, str, n) {
  centred(m, m.g.x214584, str); // [WF] MAIN 0x1E03C9..0x1E03CE
  m.setU16(m.g.x2093ac, n & 0xffff); // [WF] MAIN 0x1E03DA
  // DD 0x1E31D0 tests "mission over" before the network flag: a network game shows the won/lost
  // lines too ([STATIC] DD 0x1E31F0..0x1E3207, 0x1E335A..0x1E3372); base returns first.
  if (m.build.id !== "dd" && m.u8(m.g.x214b75) !== 0) return; // [WF] MAIN 0x1E03E0
  const flags = m.u8(m.g.x214b2c); // [WF] MAIN 0x1E03ED
  if (flags & 6) {
    if (flags & 2) {
      if (m.build.id === "dd" && m.u8(m.g.x214b75) !== 0) run1E30E0net(m); // [STATIC] DD 0x1E335F -> 0x1E30E0 network branch
      else {
        centred(m, m.g.x214594, text(m, m.g.x208498)); // [WF] MAIN 0x1E0310..0x1E0325
        centred(m, m.g.x2145a4, text(m, m.g.x2084a4)); // [WF] MAIN 0x1E0334..0x1E0341
      }
    }
    if (m.u8(m.g.x214b2c) & 4) centred(m, m.g.x214594, text(m, m.g.x2084b0)); // [WF] MAIN 0x1E0521..0x1E0364; [STATIC] DD 0x1E336D -> 0x1E3160
    return;
  }
  if (m.u8(m.g.x214b75) !== 0) { // DD only (base returned above): [STATIC] DD 0x1E3327..0x1E3352
    centred(m, m.g.x214594, text(m, m.dg.d20bc50)); // "GAME ACTIVE"
    centred(m, m.g.x2145a4, m.g.x207858); // [STATIC] DD 0x1E3343 (0x20B0D8)
    return;
  }
  for (let i = 0; i < 8; i++) {
    const r = m.g.x233e6a + 14 * i; // [WF] MAIN 0x1E0401..0x1E040C
    if (u32(m, r) !== 0) continue;
    const kind = m.u16(r + 4); // [WF] MAIN 0x1E0419
    const events = EVENT_TEXT(m.g);
    if (kind > 0x10 || !(kind in events)) continue; // [WF] MAIN 0x1E0420, table 0x1E0370 -> 0x1E04F5
    centred(m, m.g.x214594, text(m, events[kind])); // [WF] MAIN 0x1E04C3..0x1E04C8
    if (m.u16(m.g.x20935e) !== i) {
      m.setU16(m.g.x20935e, i); // [WF] MAIN 0x1E04E5
      m.setU16(m.g.x20935c, 0x10); // [WF] MAIN 0x1E04EC
    }
    break;
  }
  centred(m, m.g.x2145a4, m.g.x207858); // [WF] MAIN 0x1E0500..0x1E050A
}
// 0x1E13B0: status line for the selected ped's state (jump table 0x1E12F0).
const STATE_TEXT = (g) => ({
  2: g.x2084bc, 3: g.x2084bc, 9: g.x2084c8, 10: g.x2084e0, 18: g.x2084ec, 19: g.x2084f8, 23: g.x208504, 24: g.x208510,
  26: g.x20851c, 27: g.x20851c, 28: g.x208528, 30: g.x208534, 31: g.x208540, 33: g.x20854c, 38: g.x208558, 43: g.x208564, 44: g.x208570,
});
function f1E13B0(m, ped) {
  const st = m.u8(ped + 0x19); // [WF] MAIN 0x1E13B8
  if (st > 0x2c) return; // [WF] MAIN 0x1E13BC
  if (st === 0) return f1E03C0(m, m.g.x207858, 0x32); // [WF] MAIN 0x1E13CF
  if (st === 4 || st === 5) {
    const k = m.u8(ped + 0x58); // [WF] MAIN 0x1E1406
    const table = k === 6 ? m.g.x208450 : k === 9 ? m.g.x2084c8 : m.g.x2084d4; // [WF] MAIN 0x1E1409..0x1E144A
    return f1E03C0(m, text(m, table), 0x32);
  }
  const states = STATE_TEXT(m.g);
  if (st in states) f1E03C0(m, text(m, states[st]), 0x32); // [WF] MAIN 0x1E13E8..0x1E161C
}

// ------------------------------------------------------- small predicates
// 0x1E4090 / 0x1E40F0: scaled distance of byte +hi from +lo toward 0 / 255.
function scaled(m, ped, lo, hi, c) {
  const blo = m.u8(ped + lo);
  const d = s16(m.u8(ped + hi) - blo); // [WF] MAIN 0x1E40A3 (SUB DX,BX)
  if (d === 0) return 0; // [WF] MAIN 0x1E40A6
  if (d < 0) return idiv(c * d, blo, 0x1e40e1); // [WF] MAIN 0x1E40B1..0x1E40E1
  return idiv(c * d, 0xff - blo, 0x1e40e1); // [WF] MAIN 0x1E40C3..0x1E40E1
}
// 0x1EE0D0: class byte of the held weapon (table 0x20E71A), 0 if none.
function f1EE0D0(m, ped) {
  const w = m.g.x22013e + m.u16(ped + 0x44); // [WF] MAIN 0x1EE0D6..0x1EE0DA
  if (w < m.g.x2296a0) return 0; // [WF] MAIN 0x1EE0DF
  return m.u8(m.g.x20e71a + m.u8(w + 0x19)); // [WF] MAIN 0x1EE0E6..0x1EE0EE
}
// 0x1ED4D0: is ped in target's +0x1C/+0x22 chain (only if ped +0x24 != 0)?
function f1ED4D0(m, ped, target) {
  if (m.u16(ped + 0x24) === 0) return 0; // [WF] MAIN 0x1ED4D4
  let link = m.u16(target + 0x1c); // [WF] MAIN 0x1ED4DF
  for (let guard = 0; link !== 0; guard++) {
    if (guard > 0x10000) unported(0x1ed501, "cyclic chain");
    const t = m.g.x22013e + link; // [WF] MAIN 0x1ED4F2
    if (t === ped) return 1; // [WF] MAIN 0x1ED4F7..0x1ED4FB
    link = m.u16(t + 0x22); // [WF] MAIN 0x1ED501
  }
  return 0;
}
// 0x1EDEF0: n-th (1-based) weapon in ped's +0x3A / +0x1C list (clamped at the end).
function f1EDEF0(m, ped, n) {
  let w = m.g.x22013e + m.u16(ped + 0x3a); // [WF] MAIN 0x1EDEFC..0x1EDF05
  for (let i = 1; s16(i) < n; i++) {
    const link = m.u16(w + 0x1c); // [WF] MAIN 0x1EDF16
    if (link) w = m.g.x22013e + link; // [WF] MAIN 0x1EDF1F..0x1EDF27
    if (i > 0x10000) unported(0x1edf2c, "runaway loop");
  }
  return w;
}

// --------------------------------------------------------------- 0x1E1640
// Player command decoder: fills the per-player record rec (0x214604 + 14 p).
// DD (0x1E4500): order offsets from m.build.order; differing sites are marked DD.
function f1E1640(m, ctx, rec) {
  const dd = m.build.id === "dd";
  if (dd) {
    // [WF] DD 0x1E450A..0x1E4523: no key-0x0F/[0x214B75] test; word [0x20CB6E] cleared; key 0x20 -> code 0x10 unconditionally
    m.setU16(m.dg.d20cb6e, 0);
    if (m.u8(m.g.x2122d4)) {
      m.setU8(rec + m.build.order.code, 0x10);
      return;
    }
  } else {
    if (m.u8(m.g.x2122b5) && m.u8(m.g.x214b75)) {
      m.setU8(rec + m.build.order.code, 2); // [WF] MAIN 0x1E164A..0x1E165E
      return;
    }
    if (m.u8(m.g.x2122d4) && !m.u8(m.g.x214b75)) {
      m.setU8(rec + m.build.order.code, 0x10); // [WF] MAIN 0x1E166A..0x1E167E
      return;
    }
  }
  if (m.u8(m.g.x2122b6)) m.setU16(m.g.x212154, 1); // [WF] MAIN 0x1E168F..0x1E1698
  if (m.u8(m.g.x2122b7)) m.setU16(m.g.x212154, 2); // [WF] MAIN 0x1E16A1..0x1E16AA
  if (m.u8(m.g.x2122b8)) m.setU16(m.g.x212154, 3); // [WF] MAIN 0x1E16B3..0x1E16BC
  if (m.u8(m.g.x2122b9)) m.setU16(m.g.x212154, 4); // [WF] MAIN 0x1E16C5..0x1E16CE
  if (m.u8(m.g.x2122c7) && m.u8(m.g.x2122c6) && m.u8(m.g.x2122d3) && (!dd || m.u8(m.g.x214b78))) {
    m.setU8(rec + m.build.order.code, 0x17); // [WF] MAIN 0x1E16D7..0x1E16F4; DD 0x1E4570..0x1E4596 also tests [0x21DB59] (x214b78)
    return;
  }
  // [WF] DD 0x1E45A7..0x1E45C2: keys 0x12 and 0x14 with [0x21DB59] set -> word [0x20CB6E] = 1
  if (dd && m.u8(m.g.x2122c6) && m.u8(m.g.x2122b4 + 0x14) && m.u8(m.g.x214b78)) m.setU16(m.dg.d20cb6e, 1);
  // [WF] MAIN 0x1E1705..0x1E1731: click on a pedestrian while a team agent is under the cursor
  if (m.u16(m.g.x214b44) && m.u8(m.g.x214b6f) && m.u16(m.g.x214b4a) === 0) {
    const base = teamBase(m);
    const first = m.g.x220140 + base * PED_SIZE; // [WF] MAIN 0x1E1761..0x1E1773
    const target = m.u16(m.g.x214b44) + m.g.x22013e; // [WF] MAIN 0x1E1766..0x1E176D
    if (target >= first && target < m.g.x220140 + (base + 4) * PED_SIZE) {
      // [WF] MAIN 0x1E1779..0x1E178F
      if (m.u16(m.g.x212150) === 1) {
        if (target !== selectedPed(m)) {
          // [WF] MAIN 0x1E179B..0x1E17AE
          m.setU16(m.g.x212154, (idiv(target - first, PED_SIZE, 0x1e17bc) + 1) & 0xffff); // [WF] MAIN 0x1E17B0..0x1E17C1
          return;
        }
      } else {
        m.setU16(rec + m.build.order.x, m.u16(m.g.x214b50)); // [WF] MAIN 0x1E17D4..0x1E17DA
        m.setU16(rec + m.build.order.y, m.u16(m.g.x214b4e)); // [WF] MAIN 0x1E17DD..0x1E17E3
        m.setU16(rec + m.build.order.z, m.u16(m.g.x214b4c)); // [WF] MAIN 0x1E17E7..0x1E17ED
        m.setU8(rec + m.build.order.code, 0x1a); // [WF] MAIN 0x1E17F3
        return;
      }
    }
  }
  // 0x1E1804: if the selected agent is not selectable, pick the first one that is.
  {
    const sel = selectedPed(m);
    if ((m.u8(sel + 0xb) & 1) !== 0 || (m.u8(sel + 0x1d) & 4) === 0) {
      // [WF] MAIN 0x1E1840..0x1E184A
      m.setU16(m.g.x212154, 0); // [WF] MAIN 0x1E1887
      let i = 0;
      for (let p = m.g.x220140 + teamBase(m) * PED_SIZE; p < m.g.x220140 + (teamBase(m) + 4) * PED_SIZE; p += PED_SIZE) {
        if ((m.u8(p + 0xb) & 1) === 0 && (m.u8(p + 0x1d) & 4) !== 0) {
          // [WF] MAIN 0x1E1897..0x1E18A1
          m.setU16(m.g.x212152, m.u16(m.g.x212154)); // [WF] MAIN 0x1E18A8..0x1E18AF
          m.setU16(m.g.x212154, (i + 1) & 0xffff); // [WF] MAIN 0x1E18AE..0x1E18B5
          m.setU16(m.g.x212142, 1); // [WF] MAIN 0x1E18BC
          break;
        }
        i++; // [WF] MAIN 0x1E18C8
      }
    }
  }
  // 0x1E1903: selection changed -> select agent [0x212154]
  {
    const ped = m.g.x220140 + (teamBase(m) + m.u16(m.g.x212154) - 1) * PED_SIZE; // [WF] MAIN 0x1E1923..0x1E1949
    if (m.u16(m.g.x212142) && m.u16(m.g.x212154) && (m.u8(ped + 0x1d) & 4)) {
      // [WF] MAIN 0x1E194B..0x1E1966
      if (m.u16(m.g.x212146)) m.setU16(m.g.x212150, 1); // [WF] MAIN 0x1E196C..0x1E1976
      f1E2D50(m); // [WF] MAIN 0x1E197F
      m.setU8(rec + m.build.order.code, 6); // [WF] MAIN 0x1E198A
      m.setU16(rec + m.build.order.x, (m.u16(m.g.x212154) - 1) & 0xffff); // [WF] MAIN 0x1E1984..0x1E1996
      if (m.u16(m.g.x212144)) {
        // [WF] MAIN 0x1E199E..0x1E19C8 (DD 0x1E4800..0x1E482A): view on the agent (ESI), (c - off - z) SAR 7, low word signed
        const z = m.i16(ped + 8);
        const y = s16((m.i16(ped + 6) - 0x200 - z) >> 7); // [WF] MAIN 0x1E199E..0x1E19B1
        const x = s16((m.i16(ped + 4) - 0xa00 - z) >> 7); // [WF] MAIN 0x1E19B5..0x1E19C4
        view1D2330(m, ctx, x, y); // [WF] MAIN 0x1E19C8 CALL 0x1D2330; DD 0x1E482A CALL 0x1D3B20
      }
      m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E19D2
      m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1E19DD
      m.setU16(m.g.x212146, 0); // [WF] MAIN 0x1E19E9
      m.setU16(m.g.x212144, 0); // [WF] MAIN 0x1E19F1
      return;
    }
  }
  let ped = selectedPed(m); // [WF] MAIN 0x1E1A04..0x1E1A3B
  // [WF] MAIN 0x1E1A41..0x1E1A76: idle agent, levels above thresholds, holding a weapon
  if (
    m.u8(ped + 0x19) === 0 &&
    s16(scaled(m, ped, 0x50, 0x51, 10)) > 0 &&
    s16(scaled(m, ped, 0x4c, 0x4d, 100)) > 0 &&
    m.u16(ped + 0x44) !== 0 &&
    m.u8(ped + 0x46) === 0 &&
    // [WF] DD 0x1E48D2..0x1E48EB: also byte [0x20E6B6 + type of the held weapon] != 0
    (m.build.id !== "dd" || m.u8(m.g.x20e6b6 + m.u8(m.g.x22013e + m.u16(ped + 0x44) + 0x19)) !== 0)
  ) {
    m.setU8(rec + m.build.order.code, 0xf); // [WF] MAIN 0x1E1A78
    const dir = m.u8(ped + 0x1a);
    m.setU16(rec + m.build.order.x, (((m.i16(m.g.x20eb90 + 2 * dir) << 10) >> 8) + m.i16(ped + 4)) & 0xffff); // [WF] MAIN 0x1E1A7C..0x1E1A95
    m.setU16(rec + m.build.order.y, (((m.i16(m.g.x20ed90 + 2 * dir) << 10) >> 8) + m.i16(ped + 6)) & 0xffff); // [WF] MAIN 0x1E1A98..0x1E1AB1
    m.setU16(rec + m.build.order.z, m.u16(m.g.x214b4c)); // [WF] MAIN 0x1E1AB5..0x1E1ABB
  }
  if (m.u16(m.g.x212150) === 2) {
    // [WF] MAIN 0x1E1ABF..0x1E1B75: group mode, any team agent holding an empty-ammo weapon
    const base = teamBase(m);
    for (let p = m.g.x220140 + base * PED_SIZE; p < m.g.x220140 + (teamBase(m) + 4) * PED_SIZE; p += PED_SIZE) {
      if (!(m.u8(p + 0x1d) & 4)) continue; // [WF] MAIN 0x1E1B07
      const h = m.u16(p + 0x44);
      if (h === 0) continue; // [WF] MAIN 0x1E1B11 (CMP DI,CX with DI = 0)
      const w = m.g.x22013e + h;
      if (!(m.i16(w + 0x14) < 0)) continue; // [WF] MAIN 0x1E1B20
      if (m.u8(p + 0x19) === 0xa) continue; // [WF] MAIN 0x1E1B26
      m.setU8(rec + m.build.order.code, 0x16); // [WF] MAIN 0x1E1B2C
      m.setU16(rec + m.build.order.x, m.u8(w + 0x19)); // [WF] MAIN 0x1E1B30..0x1E1B35
    }
  } else {
    const p = selectedPed(m); // [WF] MAIN 0x1E1B77..0x1E1BAE
    const h = m.u16(p + 0x44);
    if (h !== 0) {
      const w = m.g.x22013e + h;
      if (m.i16(w + 0x14) < 0 && m.u8(p + 0x19) !== 0xa) {
        // [WF] MAIN 0x1E1BC7..0x1E1BD2
        m.setU8(rec + m.build.order.code, 0x16); // [WF] MAIN 0x1E1BD4
        m.setU16(rec + m.build.order.x, m.u8(w + 0x19)); // [WF] MAIN 0x1E1BD8..0x1E1BDD
      }
    }
  }
  ped = selectedPed(m); // [WF] MAIN 0x1E1BE0..0x1E1C17
  // [WF] MAIN 0x1E1C1D..0x1E1CF8: cursor over the scanner (minimap) -> world target
  if (m.u16(m.g.x2093c0) < 0x80 && m.u16(m.g.x2093c2) >= 0x110) {
    const q = idiv(0x100, m.u16(m.g.x209328), 0x1e1c57); // [WF] MAIN 0x1E1C44..0x1E1C57
    let v = (Math.imul(q, m.u16(m.g.x2093c0) - 0x40) + m.i16(ped + 4)) & 0xffff; // [WF] MAIN 0x1E1C59..0x1E1C63
    m.setU16(m.g.x214b50, v > 0x7f00 ? 0x7f00 : v < 0x100 ? 0x100 : v); // [WF] MAIN 0x1E1C65..0x1E1C82
    const q2 = idiv(0x100, m.u16(m.g.x209328), 0x1e1ca7);
    v = (Math.imul(q2, m.u16(m.g.x2093c2) - 0x150) + m.i16(ped + 6)) & 0xffff; // [WF] MAIN 0x1E1C8B..0x1E1CB6
    m.setU16(m.g.x214b4e, v > 0x5f00 ? 0x5f00 : v < 0x100 ? 0x100 : v); // [WF] MAIN 0x1E1CB8..0x1E1CD5
    m.setU16(m.g.x214b4c, (m.u16(ped + 8) + 0x80) & 0xffff); // [WF] MAIN 0x1E1CDE..0x1E1CE7
    m.setU8(m.g.x214b69, 1); // [WF] MAIN 0x1E1CED
  } else {
    m.setU8(m.g.x214b69, 0); // [WF] MAIN 0x1E1CF6..0x1E1CF8
  }
  f1E13B0(m, ped); // [WF] MAIN 0x1E1CFF
  const mode = m.u16(m.g.x212150); // [WF] MAIN 0x1E1D04, jump table 0x1E162C
  if (mode === 0) return; // [WF] MAIN 0x1E1D25
  if (mode === 1 || mode === 2) {
    if (commandInView(m, ctx, rec, ped)) return;
  }
  panelSliders(m, rec); // 0x1E2206 (modes 3, 4, > 4 and fall-through)
}

const recordTarget = (m, rec) => {
  m.setU16(rec + m.build.order.x, m.u16(m.g.x214b50));
  m.setU16(rec + m.build.order.y, m.u16(m.g.x214b4e));
  m.setU16(rec + m.build.order.z, m.u16(m.g.x214b4c));
};

// 0x1E1D34..0x1E2205; returns true when 0x1E1640 returns.
function commandInView(m, ctx, rec, ped) {
  if (m.u8(m.g.x214b71) && m.u8(m.g.x214b70)) {
    m.setU8(rec + m.build.order.code, 0x11); // [WF] MAIN 0x1E1D34..0x1E1D4C
    recordTarget(m, rec); // [WF] MAIN 0x1E1D46..0x1E1D63
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E1D69
    m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1E1D6F
    m.setU16(m.g.x212144, 0); // [WF] MAIN 0x1E1D77
    m.setU16(m.g.x212146, 0); // [WF] MAIN 0x1E1D7E
    return true;
  }
  if (m.u8(m.g.x214b69) && m.u8(m.g.x214b6f)) {
    m.setU8(rec + m.build.order.code, 3); // [WF] MAIN 0x1E1D92..0x1E1DAA
    recordTarget(m, rec); // [WF] MAIN 0x1E1DA4..0x1E1DC1
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E1DC7
    m.setU16(m.g.x212146, 0); // [WF] MAIN 0x1E1DD1
    return true;
  }
  if (m.u8(m.g.x214b6f) && m.u16(m.g.x214b52) >= 0x80) {
    // [WF] MAIN 0x1E1DE5..0x1E1DFB: left click in the view
    const over = m.u16(m.g.x214b42);
    if (over) {
      if (f1ED4D0(m, ped, m.g.x22013e + over)) m.setU8(rec + m.build.order.code, 0x19); // [WF] MAIN 0x1E1E0D..0x1E1E26
      else {
        m.setU8(rec + m.build.order.code, 9); // [WF] MAIN 0x1E1E32
        m.setU16(rec + m.build.order.x, m.u16(m.g.x214b42)); // [WF] MAIN 0x1E1E2C..0x1E1E36
      }
      m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E1E3B
      m.setU16(m.g.x212146, 0); // [WF] MAIN 0x1E1E45
      return true;
    }
    const obj = m.u16(m.g.x214b4a);
    if (obj) {
      m.setU8(rec + m.build.order.code, 5); // [WF] MAIN 0x1E1E64
      m.setU16(m.g.x212146, 0); // [WF] MAIN 0x1E1E68 (DX = 0)
      m.setU16(rec + m.build.order.x, obj); // [WF] MAIN 0x1E1E6F
      m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E1E74
      return true;
    }
    const p = m.u16(m.g.x214b44);
    if (p) {
      m.setU8(rec + m.build.order.code, m.g.x22013e + p === ped ? 0x18 : 4); // [WF] MAIN 0x1E1E95..0x1E1EB5
      m.setU16(rec + m.build.order.x, m.u16(m.g.x214b40)); // [WF] MAIN 0x1E1EA3/0x1E1EAF..0x1E1EB9
      m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E1EBE
      m.setU16(m.g.x212146, 0); // [WF] MAIN 0x1E1EC6
      return true;
    }
    // [WF] MAIN 0x1E1EE0; DD 0x1E4D19..0x1E4D35: code 0x1B instead of 3 while word [0x20CB6E] != 0
    m.setU8(rec + m.build.order.code, m.build.id === "dd" && m.u16(m.dg.d20cb6e) !== 0 ? 0x1b : 3);
    recordTarget(m, rec); // [WF] MAIN 0x1E1EDA..0x1E1EF7
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E1EFD
    m.setU16(m.g.x212146, 0); // [WF] MAIN 0x1E1F07
    return true;
  }
  if (m.u8(m.g.x214b69) && m.u8(m.g.x214b6e)) {
    // [WF] MAIN 0x1E1F17..0x1E1F86 (DD 0x1E4D6F..0x1E4DDE): right click on the scanner moves the view
    // to the scanner target (MOVZX words 0x214B50/0x214B4E/0x214B4C).
    const z = m.u16(m.g.x214b4c);
    const y = s16((m.u16(m.g.x214b4e) - 0x200 - z) >> 7); // [WF] MAIN 0x1E1F29..0x1E1F45
    const x = s16((m.u16(m.g.x214b50) - 0xa00 - z) >> 7); // [WF] MAIN 0x1E1F49..0x1E1F5D
    view1D2330(m, ctx, x, y); // [WF] MAIN 0x1E1F61 CALL 0x1D2330; DD 0x1E4DBB CALL 0x1D3B20
    m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1E1F69..0x1E1F6B; DD 0x1E4DC3
    m.setU16(m.g.x212144, 0); // [WF] MAIN 0x1E1F71..0x1E1F73; DD 0x1E4DCB
    return true; // [WF] MAIN 0x1E1F7A..0x1E1F86 (0x1E1640 returns 0)
  }
  // [WF] MAIN 0x1E1F87..0x1E1FC5: fire (right button) with a weapon
  if (m.u8(m.g.x214b70) && m.u16(m.g.x2093c0) >= 0x80 && m.u16(ped + 0x44)) {
    const cls = f1EE0D0(m, ped) & 0xffff; // [WF] MAIN 0x1E1FAF
    if ((cls && m.u8(m.g.x214b70)) || m.u8(m.g.x214b6e)) {
      if (m.u8(m.g.x214b6e)) m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1E1FD2..0x1E1FDD
      const p = m.u16(m.g.x214b44);
      let src = 0;
      if (p && m.g.x22013e + p !== ped) src = m.g.x22013e + p; // [WF] MAIN 0x1E1FE3..0x1E1FFB
      else if (m.u16(m.g.x214b42)) src = m.g.x22013e + m.u16(m.g.x214b42); // [WF] MAIN 0x1E2033..0x1E2044
      m.setU8(rec + m.build.order.code, 8); // [WF] MAIN 0x1E1FFD / 0x1E2049 / 0x1E2085
      if (src) {
        m.setU16(rec + m.build.order.x, m.u16(src + 4)); // [WF] MAIN 0x1E2001..0x1E2005 / 0x1E204D..0x1E2051
        m.setU16(rec + m.build.order.y, m.u16(src + 6)); // [WF] MAIN 0x1E2008..0x1E200C / 0x1E2054..0x1E2058
        m.setU16(m.g.x212144, 0); // [WF] MAIN 0x1E2016 / 0x1E2067
        m.setU16(rec + m.build.order.z, (m.u16(src + 8) + 0x80) & 0xffff); // [WF] MAIN 0x1E2012..0x1E2025 / 0x1E205C..0x1E2071
      } else {
        recordTarget(m, rec); // [WF] MAIN 0x1E207F..0x1E20A6
        m.setU16(m.g.x212144, 0); // [WF] MAIN 0x1E2092 (SI = 0)
      }
      return true;
    }
  }
  if (m.u16(m.g.x212148)) {
    // [WF] MAIN 0x1E20B4..0x1E2205: weapon-slot click
    if (m.u16(m.g.x212144)) {
      m.setU8(rec + m.build.order.code, 0xa); // [WF] MAIN 0x1E20F7
      const w = f1EDEF0(m, selectedPed(m), m.u16(m.g.x21214c)); // [WF] MAIN 0x1E20CE..0x1E2118
      m.setU16(m.g.x212144, 0); // [WF] MAIN 0x1E2127
      m.setU16(rec + m.build.order.x, (w - m.g.x22013e) & 0xffff); // [WF] MAIN 0x1E2122..0x1E212E
      m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1E2133
      return true;
    }
    if (m.u16(m.g.x212146)) {
      if (m.u16(m.g.x21214c) === m.u16(m.g.x21214a)) {
        m.setU16(m.g.x21214c, 0); // [WF] MAIN 0x1E2168 (CX = 0)
        m.setU8(rec + m.build.order.code, 0xb); // [WF] MAIN 0x1E216F
        m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E2173..0x1E2175 (AH ^ DH, equal words)
        m.setU16(m.g.x212146, 0); // [WF] MAIN 0x1E217B
        return true;
      }
      m.setU8(rec + m.build.order.code, 7); // [WF] MAIN 0x1E21B8
      const w = f1EDEF0(m, selectedPed(m), m.u16(m.g.x21214c)); // [WF] MAIN 0x1E218F..0x1E21D9
      m.setU16(rec + m.build.order.x, (w - m.g.x22013e) & 0xffff); // [WF] MAIN 0x1E21DE..0x1E21E6
      m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E21EB
      m.setU16(m.g.x212146, 0); // [WF] MAIN 0x1E21F2
      return true;
    }
  }
  return false;
}

// 0x1E2206..0x1E249E: clicks on the four agents' level sliders in the panel.
function panelSliders(m, rec) {
  if (!m.u8(m.g.x214b71) || m.u16(m.g.x214b52) >= 0x80) return; // [WF] MAIN 0x1E2206..0x1E221C
  const bands = [
    [0x2e, 0x3c, 0xc], // [WF] MAIN 0x1E2263..0x1E2290
    [0x3c, 0x4a, 0xe], // [WF] MAIN 0x1E2335..0x1E2362
    [0x4a, 0x58, 0xd], // [WF] MAIN 0x1E2406..0x1E2433
  ];
  for (let i = 0; i < 4; i++) {
    const e = m.g.x209144 + 18 * i; // [WF] MAIN 0x1E2224..0x1E2236
    for (const [lo, hi, cmd] of bands) {
      const x0 = m.u16(e), y0 = m.u16(e + 2);
      const mx = m.u16(m.g.x214b52), my = m.u16(m.g.x214b54);
      if (mx < x0 + 4 || mx > x0 + 0x3b || my < y0 + lo || my > y0 + hi) continue;
      m.setU8(rec + m.build.order.code, cmd);
      m.setU16(rec + m.build.order.x, i);
      const v = s16(idiv((m.u16(m.g.x2093c0) - (x0 + 4)) << 8, 0x37, 0x1e22be)); // [WF] MAIN 0x1E2297..0x1E22BE
      m.setU16(rec + m.build.order.y, v < 0 ? 0 : v > 0xff ? 0xff : v); // [WF] MAIN 0x1E22C0..0x1E22DB
      m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E22E1
      return;
    }
  }
}

// --------------------------------------------------------------- 0x1E08B0
export function run1E08B0(m, ctx) {
  const pass = m.u16(m.g.x21813c); // [WF] MAIN 0x1E08B3
  m.setU16(m.g.x212152, m.u16(m.g.x212154)); // [WF] MAIN 0x1E08BA..0x1E08C1
  m.setU16(m.g.x21813c, (pass + 1) & 0xffff); // [WF] MAIN 0x1E08C0..0x1E08C7
  if (m.build.id === "dd") {
    // [WF] DD 0x1E36E3..0x1E373B: the local player's order slot counts passes (dword +0xF) and
    // records the player's money (dword +0x15; 0 while word [0x20CBAA] == 1).
    const ord = m.g.x214604 + m.build.order.stride * m.i16(m.g.x214b46);
    const view = m.view;
    view.setUint32(m.offset(ord + 0xf, 4), (view.getUint32(m.offset(ord + 0xf, 4), true) + 1) >>> 0, true);
    const money = m.u16(m.dg.d20cbaa) === 1 ? 0 : view.getUint32(m.offset(m.g.x2124cc + m.build.player.stride * m.i16(m.g.x214b46), 4), true);
    view.setUint32(m.offset(ord + 0x15, 4), money, true);
  }

  // [WF] MAIN 0x1E08CE..0x1E08EE: agent selector panel
  const r1 = f1E27D0(m, ctx, m.g.x209142, m.u16(m.g.x212154), m.u8(m.g.x214b6f), m.u8(m.g.x214b6e));
  if (r1 & 0xffff) {
    m.setU16(m.g.x212142, 1); // [WF] MAIN 0x1E08FD
    if (m.u8(m.g.x214b6f) !== 0 && m.u16(m.g.x212154) === s16(r1)) m.setU16(m.g.x212142, 0); // [WF] MAIN 0x1E0906..0x1E091F
    m.setU16(m.g.x212154, r1 & 0xffff); // [WF] MAIN 0x1E0926
  }

  // [WF] MAIN 0x1E092D..0x1E094D: mode buttons
  const r2 = f1E2590(m, ctx, m.g.x2091c0, m.u16(m.g.x212150), m.u8(m.g.x214b6f), m.u8(m.g.x214b6e));
  if (r2 & 0xffff) {
    const old = m.u16(m.g.x212150); // [WF] MAIN 0x1E095E
    m.setU16(m.g.x21214e, old); // [WF] MAIN 0x1E0970 / 0x1E0982
    if (old === 2) {
      m.setU16(m.g.x212150, 1); // [WF] MAIN 0x1E096B..0x1E0977
    } else {
      m.setU16(m.g.x212150, r2 & 0xffff); // [WF] MAIN 0x1E0989
      // [WF] MAIN 0x1E098F..0x1E0A3E: put every agent selector into state 3
      for (let rec = m.g.x209142; s16(m.u16(rec)) !== END; rec += 0x12) {
        m.setU8(rec + 0xa, 1); // [WF] MAIN 0x1E09A8
        m.setU16(rec, 3); // [WF] MAIN 0x1E09AC
        clearEntry11(m, rec); // [WF] MAIN 0x1E09B1..0x1E0A32
      }
    }
    m.setU16(m.g.x212140, 1); // [WF] MAIN 0x1E0A44
  }

  f1E3810(m); // [WF] MAIN 0x1E0A4D

  // [WF] MAIN 0x1E0A52..0x1E0A72: weapon slots
  const r3 = f1E2B00(m, ctx, m.g.x209286, m.u16(m.g.x21214c), m.u8(m.g.x214b6f), m.u8(m.g.x214b6e));
  if (r3 & 0xffff) {
    m.setU16(m.g.x21214a, m.u16(m.g.x21214c)); // [WF] MAIN 0x1E0A7F..0x1E0A8B
    m.setU16(m.g.x21214c, r3 & 0xffff); // [WF] MAIN 0x1E0A92
    m.setU16(m.g.x212148, 1); // [WF] MAIN 0x1E0A98
  }

  // [WF] MAIN 0x1E0A9F..0x1E0AE5: per-player command record
  const O = m.build.order; // DD: stride 25, code +8 ([WF] DD 0x1E391F..0x1E396C)
  const off = m.i16(m.g.x214b46) * O.stride;
  if (m.u8((m.g.x214604 + O.code) + off) === 0) {
    f1E1640(m, ctx, m.g.x214604 + off); // [WF] MAIN 0x1E0AC0; DD 0x1E3947 (0x1E4500)
    if (m.u16(m.g.x212150) === 2) {
      const o2 = m.i16(m.g.x214b46) * O.stride;
      m.setU8((m.g.x214604 + O.code) + o2, (m.u8((m.g.x214604 + O.code) + o2) + 0x20) & 0xff); // [WF] MAIN 0x1E0AD5..0x1E0AE5
    }
  }
  m.setU16(m.g.x212148, 0); // [WF] MAIN 0x1E0AEF
  m.setU16(m.g.x212140, 0); // [WF] MAIN 0x1E0AF6
  m.setU16(m.g.x212142, 0); // [WF] MAIN 0x1E0AFD
}

// --------------------------------------------------------------- 0x1EC920
// Sound-queue service. Queue entries are byte pairs at 0x215C1C + 2k
// (k = 1..255: countdown, sub-priority); SOUND-0.TAB record k gives the
// priority (+0x1E) and a flag (+0x1F). The best pending entry is started on
// the digital driver. Driver calls go through ctx.ail:
//   ctx.ail.sampleStatus(handle)                      0x1F03E3 (AIL fn 0x7C)
//   ctx.ail.setSampleAddress(handle, k, ptr, len, -1)   0x1F03CF (AIL fn 0x7B; original args handle, [rec+0x12], DS, [rec+0xE], -1)
//   ctx.ail.startSample(handle)                       0x1F03ED (AIL fn 0x7D)
// The driver lives in the heap (dispatch table [0x20FD2A] -> heap), so these
// are outside inputs. If ctx.ail is missing, the status is only demanded when
// it can change the data region (i.e. [0x20FC18] != 0); otherwise it throws.
export function run1EC920(m, ctx) {
  if (m.u8(m.g.x214b7a) === 0 || m.u8(m.g.x2093af) === 0) return; // [WF] MAIN 0x1EC92A..0x1EC941
  const handle = u32(m, m.g.x215e1c); // [WF] MAIN 0x1EC947: AIL driver index (0x1EFB68 indexes [0x20FD2A + 4*idx])
  const sounds = ctx.sounds;
  if (!sounds) unported(0x1ec924, "SOUND-0.TAB copy at [0x209380] not supplied");
  let status;
  // [WF] MAIN 0x1EFB68..0x1EFB8F (AIL dispatch stub): index >= 16 or an empty
  // driver slot returns EAX = 0 without reaching any driver code.
  const noDriver = handle >= 0x10 || u32(m, m.g.x20fd2a + 4 * handle) === 0;
  if (noDriver) status = 0;
  else if (ctx.ail) status = ctx.ail.sampleStatus(handle) | 0;
  else if (m.u8(m.g.x20fc18) !== 0) unported(0x1ec94e, "driver sample status (ctx.ail.sampleStatus) required");
  if (status === 3) m.setU8(m.g.x20fc18, 0); // [WF] MAIN 0x1EC956..0x1EC95D
  let best = 0; // EBP ([WF] MAIN 0x1EC930)
  for (let k = 1; k < 0x100; k++) {
    // [WF] MAIN 0x1EC963..0x1EC9EA
    const q = m.g.x215c1c + 2 * k;
    const count = m.u8(q);
    if (count === 0) continue; // [WF] MAIN 0x1EC986
    m.setU8(q, count - 1); // [WF] MAIN 0x1EC98A..0x1EC98F
    if (32 * k + 0x20 > sounds.length) unported(0x1ec995, `SOUND-0.TAB record ${k} outside the file`);
    const pri = sounds[32 * k + 0x1e]; // [WF] MAIN 0x1EC995
    const cur = m.u8(m.g.x20fc18);
    let take;
    if (pri > cur) take = true; // [WF] MAIN 0x1EC99E (JA)
    else if (pri === cur && sounds[32 * k + 0x1f] === 0) take = true; // [WF] MAIN 0x1EC9A0..0x1EC9A5
    else take = pri === cur && m.u8(q + 1) > m.u8(m.g.x20fc19); // [WF] MAIN 0x1EC9A7..0x1EC9C1
    if (take) {
      m.setU8(m.g.x20fc18, pri); // [WF] MAIN 0x1EC9C3..0x1EC9C9
      m.setU8(m.g.x20fc19, m.u8(q + 1)); // [WF] MAIN 0x1EC9CF..0x1EC9D7
      best = k; // [WF] MAIN 0x1EC9D5
    }
  }
  // [WF] MAIN 0x1EC9EC: [0x209380] rewritten with the value it was loaded from (no change).
  if (best) {
    const view = new DataView(sounds.buffer, sounds.byteOffset, sounds.byteLength);
    const len = view.getUint32(32 * best + 0xe, true); // [WF] MAIN 0x1ECA01
    const ptr = view.getUint32(32 * best + 0x12, true); // [WF] MAIN 0x1ECA0E (file value; runtime +16..+20 may differ)
    if (!noDriver && ctx.ail) {
      ctx.ail.setSampleAddress(handle, best, ptr, len, -1); // [WF] MAIN 0x1ECA19 (record index k is the key; ptr/len are FILE values, the original passes runtime +0x12/+0x0E, which differ from the file)
      ctx.ail.startSample(handle); // [WF] MAIN 0x1ECA28
    }
    m.setU8(m.g.x215c1c + 2 * best, 0); // [WF] MAIN 0x1ECA38
  }
}
