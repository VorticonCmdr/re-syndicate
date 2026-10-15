// Ports of the two mission-loop calls that run before the world update.
// Drafted by a subagent from disassembly ([WF] tags), integrated by the main
// session; exercised paths are [PROVEN] by tools/replay-segment.js (ledger).
//   run1D9590(machine, ctx): MAIN 0x1D9590, called at 0x1C426A when [0x214B75] == 0.
//     Executes the pending order of each of the 8 player slots (records at
//     0x214604, stride 14) on that player's agents, then clears the order code.
//   run1C9B40(machine, ctx): MAIN 0x1C9B40, called at 0x1C426F.
//     Frame counter 0x207EE8 / 0x207EEC, then a per-player loop calling 0x1C9C90.
// All state is read from and written to MAIN's data region at original
// addresses (machine). Heap input: the HSTA-0.ANI copy behind [0x209378]
// (ctx.peds.starts, [PROVEN] heap copy). Code-object constant: the isqrt seed
// table at 0x203CB1 (ctx.exe, via dist1CB540). Unported branches throw.
import { dist1CB540, atan203B09, anim1D0D40 as anim1D0D40Full, Mem as PedMem } from "./peds.js";
import { run1C9C90 } from "./ai.js";
import { random } from "./rng.js";
import { allocEffect, spawnEffect } from "./objects.js";
import { leave1DE370 } from "./net.js";

// THING = g.x22013e // link words are (record - 0x22013E)
// PEDS = g.x220140 // pedestrian records, stride 0x5C
const PED_SIZE = 0x5c;
// WEAPON_BASE = g.x2296a0
const s16 = (v) => (v << 16) >> 16;
const s8 = (v) => (v << 24) >> 24;

class Unported extends Error {
  constructor(address, what = "") {
    super(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
    this.address = address;
  }
}
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
// Data-object tables (0x20E98E atan table, ...) are read from the machine.
const tables = (m) => ({ g: m.g, u16: (a) => m.u16(a), i16: (a) => m.i16(a) });

// ============================================================ 0x1C9B40
export function run1C9B40(machine, ctx) {
  const m = machine;
  const edx = (u32(m, m.g.x207ee8) + 1) >>> 0; // [WF] MAIN 0x1C9B4B / 0x1C9B59 INC EDX
  let flag = 0; // [WF] MAIN 0x1C9B57..0x1C9B5A byte [ESP+8] = 0
  setU32(m, m.g.x207ee8, edx); // [WF] MAIN 0x1C9B5E
  // [WF] MAIN 0x1C9B64..0x1C9B77: (ee8 - ee4c) unsigned vs byte [0x207EE6]; JC skips
  if (((edx - u32(m, m.g.x207eec)) >>> 0) >= m.u8(m.g.x207ee6)) {
    setU32(m, m.g.x207eec, u32(m, m.g.x207ee8)); // [WF] MAIN 0x1C9B79..0x1C9B80
    flag = 1; // [WF] MAIN 0x1C9B7E / 0x1C9B85
  }
  // [WF] MAIN 0x1C9B89..0x1C9C2C: for p < [0x207EE4] (byte), EDI = 0x2124CC + 0x417p
  for (let p = 0; p < m.u8(m.g.x207ee4); p = (p + 1) & 0xff) {
    const edi = m.g.x2124cc + m.build.player.stride * p; // DD stride 0x42D ([WF] DD 0x1CB43C)
    if (m.u16(edi + m.build.player.active) === 0) continue; // [WF] MAIN 0x1C9B9C..0x1C9BA4; DD 0x1CB3BC (+0x421)
    // [WF] MAIN 0x1C9BA6..0x1C9C11: for j < [0x207EE5], rec = 0x210398 + 20*(8p + j)
    for (let j = 0; j < m.u8(m.g.x207ee5); j = (j + 1) & 0xff) {
      const rec = m.g.x210398 + 20 * (8 * p + j);
      const cl = m.u8(rec + 3); // [WF] MAIN 0x1C9BDF
      if (cl === 0x0d || cl === 0x05) continue; // [WF] MAIN 0x1C9BE2..0x1C9BEA
      run1C9C90(m, ctx, rec, j, p, m.g.x214604 + m.build.order.stride * p, flag); // DD stride 25 ([WF] DD 0x1CB444) // [WF] MAIN 0x1C9BEC..0x1C9BF7 (rec, j, p, order record, flag)
    }
  }
}

// ============================================================ 0x1D9590
export function run1D9590(machine, ctx) {
  for (let i = 0; i < 8; i++) order1D9A40(machine, ctx, i); // [WF] MAIN 0x1D9591..0x1D95A6 (BX 0..7, cdecl push)
}

// 0x1D9A40(i): ESI = order record 0x214604 + 14i, [ESP+8] = player record 0x2124CC + 0x417i.
// Order record: +0 x, +2 y, +4 z (u16; MOVSX where pushed), +0xD order code.
// Player record: +0xB5 first ped index (u8), +0xB6 selected agent offset (s8).
export function order1D9A40(m, ctx, i) {
  // DD (0x1DBD50): stride 25 with x/y/z at +9/+0xB/+0xD and the code at +8, player stride 0x42D,
  // 60 codes ([WF] DD 0x1DBD57..0x1DBD97). Its jump table 0x1DBC60 reads through the exe overlay
  // as the base case labels (tools/data/dd-code-map.json); every case reached below was compared
  // with the DD body: they differ only in these offsets, except code 8 (DD branch).
  const O = m.build.order, dd = m.build.id === "dd";
  const esi = m.g.x214604 + O.stride * i; // [WF] MAIN 0x1D9A50..0x1D9A60
  const X = esi + O.x, Y = esi + O.y, Z = esi + O.z; // base +0/+2/+4
  const player = m.g.x2124cc + m.build.player.stride * i; // [WF] MAIN 0x1D9A62..0x1D9A85
  const code = m.u8(esi + O.code); // [WF] MAIN 0x1D9A82
  const done = () => m.setU8(esi + O.code, 0); // [WF] MAIN 0x1DAED4 (and per-case copies); DD 0x1DD6CC
  if (code > (dd ? 0x3b : 0x3a)) return done(); // [WF] MAIN 0x1D9A89..0x1D9A8C JA 0x1DAED4; DD 0x1DBD88 (cmp 0x3B)
  const target = ctx.exe.u16(0x1d9950 + 4 * code) + ctx.exe.u16(0x1d9952 + 4 * code) * 0x10000; // [WF] MAIN 0x1D9A97
  const selected = () => m.g.x220140 + PED_SIZE * ((m.u8(player + 0xb5) + s8(m.u8(player + 0xb6))) | 0);
  switch (target) {
    case 0x1daed4: // code 0 and unused codes
      return done();
    case 0x1d9c30: { // code 3: walk the selected agent to (x, y, z)
      const ped = selected(); // [WF] MAIN 0x1D9C30..0x1D9C4D
      if (can1D9920(m, ctx, ped)) m.setU8(ped + 0x19, 2); // [WF] MAIN 0x1D9C4F..0x1D9C5D
      m.setU8(ped + 0x58, 2); // [WF] MAIN 0x1D9C61
      m.setU16(ped + 0x2e, m.u16(X)); // [WF] MAIN 0x1D9C65..0x1D9C68
      m.setU16(ped + 0x30, m.u16(Y)); // [WF] MAIN 0x1D9C6C..0x1D9C70
      m.setU16(ped + 0x32, m.u16(Z)); // [WF] MAIN 0x1D9C74..0x1D9C78
      return done(); // [WF] MAIN 0x1D9C7C
    }
    case 0x1d9beb: { // code 24: stop the selected agent
      const idx = (m.u8(player + 0xb5) + s8(m.u8(player + 0xb6))) | 0; // [STATIC] MAIN 0x1D9BEB..0x1D9C02 (MOVSX [+0xB6] + MOVZX [+0xB5])
      const eax = Math.imul(idx, 0x5c) >>> 0; // [STATIC] MAIN 0x1D9C04 IMUL EAX,EAX,0x5C (EAX at the call)
      const ped = (m.g.x220140 + eax) >>> 0; // [STATIC] MAIN 0x1D9C07..0x1D9C0C
      if (can1D9920(m, ctx, ped, eax) & 0xffff) m.setU8(ped + 0x19, 0); // [STATIC] MAIN 0x1D9C0F..0x1D9C1C (TEST AX,AX)
      m.setU8(ped + 0x58, 0); // [STATIC] MAIN 0x1D9C20
      return done(); // [STATIC] MAIN 0x1D9C24
    }
    case 0x1d9da4: { // code 4: selected agent follows/attacks thing [ESI] (drafts/ai2)
      const idx = (m.u8(player + 0xb5) + s8(m.u8(player + 0xb6))) | 0; // [WF] MAIN 0x1D9DA4..0x1D9DB7
      const eax = Math.imul(idx, 0x5c) >>> 0; // [WF] MAIN 0x1D9DB9 (EAX at the 0x1D9920 call)
      const ped = (m.g.x220140 + eax) >>> 0; // [WF] MAIN 0x1D9DBC..0x1D9DC1
      if (can1D9920(m, ctx, ped, eax) & 0xffff) m.setU8(ped + 0x19, 4); // [WF] MAIN 0x1D9DC3..0x1D9DD1 (TEST AX,AX)
      m.setU8(ped + 0x58, 4); // [WF] MAIN 0x1D9DD5
      m.setU16(ped + 0x2c, m.u16(X)); // [WF] MAIN 0x1D9DD9..0x1D9DDC
      return done(); // [WF] MAIN 0x1D9DE0
    }
    case 0x1da1f0: { // code 9: selected agent follows thing [ESI] (state 5) (drafts/ai2)
      const idx = (m.u8(player + 0xb5) + s8(m.u8(player + 0xb6))) | 0; // [WF] MAIN 0x1DA1F0..0x1DA203
      const eax = Math.imul(idx, 0x5c) >>> 0; // [WF] MAIN 0x1DA205 (EAX at the 0x1D9920 call)
      const ped = (m.g.x220140 + eax) >>> 0; // [WF] MAIN 0x1DA208..0x1DA20D
      if (can1D9920(m, ctx, ped, eax) & 0xffff) m.setU8(ped + 0x19, 5); // [WF] MAIN 0x1DA20F..0x1DA21D
      m.setU8(ped + 0x58, 6); // [WF] MAIN 0x1DA221
      const w = m.u16(X); // [WF] MAIN 0x1DA225
      m.setU16(ped + 0x2c, w); // [WF] MAIN 0x1DA229
      anim1D0D40Full(new PedMem(m.level), ctx.peds, ped, w); // [WF] MAIN 0x1DA228..0x1DA22D (AX = word [ESI] at the call)
      return done(); // [WF] MAIN 0x1DA235
    }
    case 0x1da5c2: { // code 12: agent [ESI] (index from the player's first agent) gets byte [ESI+2] at +0x49 (drafts/ai2)
      const ped = (m.g.x220140 + Math.imul((m.u8(player + 0xb5) + m.u16(X)) | 0, 0x5c)) >>> 0; // [WF] MAIN 0x1DA5C2..0x1DA5D9 (MOVZX b5 + MOVZX word [ESI])
      if (m.u8(ped + 0x0b) & 1) return done(); // [WF] MAIN 0x1DA5DB..0x1DA5DF
      m.setU8(ped + 0x49, m.u8(Y)); // [WF] MAIN 0x1DA5E5..0x1DA5E8
      return done(); // [WF] MAIN 0x1DA5EB
    }
    case 0x1da7ee: { // code 16: the selected agent's chest bomb (self-destruct by its chest mod level) (drafts/ai4)
      const ped = selected(); // [WF] MAIN 0x1DA7EE..0x1DA80B
      if (m.u8(ped + 0x0b) & 1) return done(); // [WF] MAIN 0x1DA80D..0x1DA811
      const lvl = (m.u8(ped + 0x3c) & 0x60) >> 5; // [WF] MAIN 0x1DA817..0x1DA827 [ESP+4]
      if (lvl === 0) return done(); // [WF] MAIN 0x1DA82B..0x1DA82D
      if (m.i16(ped + 0x14) < 0) return done(); // [WF] MAIN 0x1DA833..0x1DA838 (JL)
      for (let ax = m.u16(ped + 0x24); ax !== 0;) { // [WF] MAIN 0x1DA83E..0x1DA866: the vehicle it rides in dies too
        const t = m.g.x22013e + ax; // [WF] MAIN 0x1DA847..0x1DA84C
        if (m.u8(t + 0x18) === 2) { m.setU16(t + 0x14, 0xfff6); break; } // [WF] MAIN 0x1DA851..0x1DA857
        ax = m.u16(t + 0x1e); // [WF] MAIN 0x1DA85F
      }
      const link = (ped - m.g.x22013e) & 0xffff; // [WF] MAIN 0x1DA868..0x1DA86F [ESP+0x10]
      const radius = lvl << 8; // [WF] MAIN 0x1DA873..0x1DA87A [ESP+0x24]
      m.setU16(ped + 0x14, 0xfff6); // [WF] MAIN 0x1DA882
      const count = 2 * lvl; // [WF] MAIN 0x1DA888..0x1DA88C [ESP+0x14]
      const L = m.level, lin = (o) => (o ? o + L.address : 0);
      const scatter = () => { // [WF] MAIN 0x1DA8FE..0x1DA987 / 0x1DA99A..0x1DAA23: random point within radius, 0x1D9420
        const z = m.i16(ped + 8); // MOVSX, pushed first
        const sn = m.i16(m.g.x20ed90 + 2 * random(L, 0xff)); // sine table
        const y = s16(m.i16(ped + 6) + ((Math.imul(sn, random(L, radius)) >> 8) | 0)); // IMUL; SAR 8; ADD; CWDE
        const cs = m.i16(m.g.x20eb90 + 2 * random(L, 0xff)); // cosine table
        const x = s16(m.i16(ped + 4) + ((Math.imul(random(L, radius), cs) >> 8) | 0));
        return lin(allocEffect(L, x, y, z));
      };
      for (let i = 0; i < count; i++) { // [WF] MAIN 0x1DA88A..0x1DA892 / 0x1DAA36..0x1DAA43
        sound(m, ctx, 0x16, 0x7f); // [WF] MAIN 0x1DA898..0x1DA89C 0x1EC810(0x16, 0x7F)
        const r0 = random(L, 0xff) & 0xff; // [WF] MAIN 0x1DA8A4..0x1DA8AE word [ESP+0x2C] (low byte pushed)
        const r9 = (random(L, 9) + 1) & 0xffff; // [WF] MAIN 0x1DA8C8..0x1DA8D7
        spawnEffect(L, m.i16(ped + 4), m.i16(ped + 6), (m.i16(ped + 8) + 0x80) | 0, r0, 0, r9, link, 0x2c); // [WF] MAIN 0x1DA8C0..0x1DA8F6 0x1EE8E0
        let e = scatter(); // [WF] MAIN 0x1DA8FE..0x1DA987
        if (e) { m.setU8(e + 0x19, 0xa); m.setU16(e + 0x1c, link); } // [WF] MAIN 0x1DA98A..0x1DA996
        e = scatter(); // [WF] MAIN 0x1DA99A..0x1DAA23
        if (e) { m.setU8(e + 0x19, 7); m.setU16(e + 0x1c, link); } // [WF] MAIN 0x1DAA26..0x1DAA32
      }
      return done(); // [WF] MAIN 0x1DAA3D -> 0x1DAED4
    }
    case 0x1da310: { // code 11: selected agent holsters (drafts/ai2)
      const ped = selected(); // [WF] MAIN 0x1DA310..0x1DA328
      m.setU16(ped + 0x44, 0); // [WF] MAIN 0x1DA32D
      m.setU8(ped + 0x46, 0); // [WF] MAIN 0x1DA334
      return done(); // [WF] MAIN 0x1DA339
    }
    case 0x1da4f8: { // code 20: selected agent's IPA levels from bytes [ESI], [ESI+2], [ESI+4] (word -1 = keep) (drafts/ai2)
      const ped = selected(); // [WF] MAIN 0x1DA4F8..0x1DA510
      if (m.u8(ped + 0x0b) & 1) return done(); // [WF] MAIN 0x1DA515..0x1DA519
      if (m.u16(X) !== 0xffff) m.setU8(ped + 0x49, m.u8(X)); // [WF] MAIN 0x1DA51F..0x1DA527
      if (m.u16(Y) !== 0xffff) m.setU8(ped + 0x4d, m.u8(Y)); // [WF] MAIN 0x1DA52A..0x1DA534
      if (m.u16(Z) !== 0xffff) m.setU8(ped + 0x51, m.u8(Z)); // [WF] MAIN 0x1DA537..0x1DA545
      return done(); // [WF] MAIN 0x1DA53C / 0x1DA548
    }
    case 0x1d9f25: // code 6: select agent: player+0xB6 (selected agent offset) = byte [ESI]
      m.setU8(player + 0xb6, m.u8(X)); // [WF] MAIN 0x1D9F25..0x1D9F2B (EDX = [ESP+8] = player record)
      return done(); // [WF] MAIN 0x1D9F31
    case 0x1d9f3d: { // code 7: selected agent takes weapon handle [ESI]
      const ped = selected(); // [WF] MAIN 0x1D9F3D..0x1D9F5A
      m.setU8(ped + 0x46, 0); // [WF] MAIN 0x1D9F6D
      m.setU16(ped + 0x44, m.u16(X)); // [WF] MAIN 0x1D9F5C..0x1D9F73 ((0x22013E + h) - 0x22013E)
      return done(); // [WF] MAIN 0x1D9F77
    }
    case 0x1da04f: { // code 8: selected agent fires at (x, y, z)
      const ped = selected(); // [WF] MAIN 0x1DA04F..0x1DA06C
      if (dd) return code8dd(m, ctx, i, player, ped, X, Y, Z, done);
      const h = m.u16(ped + 0x44); // [WF] MAIN 0x1DA06E
      if (h !== 0) { // [WF] MAIN 0x1DA072..0x1DA075
        const weapon = m.g.x22013e + h; // [WF] MAIN 0x1DA077..0x1DA082
        if (can1D9920(m, ctx, ped) && m.i16(weapon + 0x14) >= 0) // [WF] MAIN 0x1DA081..0x1DA096 (JL signed)
          aim1E5EF0(m, ctx, ped, s16(m.u16(X)), s16(m.u16(Y)), s16(m.u16(Z))); // [WF] MAIN 0x1DA098..0x1DA0A7
      }
      if ((m.u16(ped + 0x1c) & 0x1002) === 2) { // [WF] MAIN 0x1DA0AF..0x1DA0BC
        const link = (ped - m.g.x22013e) & 0xffff; // [WF] MAIN 0x1DA0CD SUB EBX,0x22013E (BX compared)
        // [WF] MAIN 0x1DA0C2..0x1DA109: every ped below [0x214B10] (unsigned) led by this ped
        for (let p = m.g.x220140; p >>> 0 < u32(m, m.g.x214b10); p += PED_SIZE) {
          if (m.u16(p + 0x20) === link) // [WF] MAIN 0x1DA0DB
            aim1E5EF0(m, ctx, p, s16(m.u16(X)), s16(m.u16(Y)), s16(m.u16(Z))); // [WF] MAIN 0x1DA0E1..0x1DA0F0
        }
      }
      return done(); // [WF] MAIN 0x1DA0BC/0x1DA0D5/0x1DA103 -> 0x1DAED4
    }
    case 0x1dad67: { // code 22: selected agent switches to its best carried weapon of type [ESI] (byte)
      const ped = selected(); // [WF] MAIN 0x1DAD67..0x1DAD84 (EDX = EBX = player record)
      if (m.u8(ped + 0x0a) & 8) return done(); // [WF] MAIN 0x1DAD86..0x1DAD8A JNZ 0x1DAED4
      m.setU16(ped + 0x44, pick1EE5F0(m, ped, 0, m.u8(X)) & 0xffff); // [WF] MAIN 0x1DAD90..0x1DADA0 (AX stored)
      return done(); // [WF] MAIN 0x1DADA4
    }
    case 0x1d9b75: { // code 2: leave the mission. Only the network branch is transcribed ([WF], no live oracle).
      if (dd || m.u8(m.g.x214b75) === 0 || !ctx.net) throw new Unported(target, `order code ${code} (slot ${i}), jump table 0x1D9950`);
      if (i === m.i16(m.g.x214b46)) { // [WF] MAIN 0x1D9B75..0x1D9B83
        const v = m.u8(m.g.x214b2c) | 8; // [WF] MAIN 0x1D9B85..0x1D9B90
        m.setU8(m.g.x214b2c, v & 0xfe); // [WF] MAIN 0x1D9B96..0x1D9B99
      }
      leave1DE370(m, ctx, i); // [WF] MAIN 0x1D9B9F..0x1D9BB2 ([0x214B75] != 0)
      return done(); // [WF] MAIN 0x1D9BB7..0x1D9BE9: busy delay (stack only), then 0x1DAED4
    }
    default:
      throw new Unported(target, `order code ${code} (slot ${i}), jump table 0x1D9950`);
  }
}

// DD 0x1DC497..0x1DC60D, code 8 of the DD order handler: weapon type 2 is not fired here; it
// costs 50000 from the player's money (dword player +0) and calls DD 0x1D4250(x, y, z), or, short
// of funds, shows panel message 2 for the local player. Followers fire only when ped +0x24 == 0.
function code8dd(m, ctx, i, player, ped, X, Y, Z, done) {
  // [WF] DD 0x1DC4BA..0x1DC4C6: 0x1DBC30 (= 0x1D9920) first; EAX at the call = 0x2299C0 (ped base)
  if ((can1D9920(m, ctx, ped, m.g.x220140) & 0xffff) && m.u16(ped + 0x44) !== 0) { // [WF] DD 0x1DC4CC..0x1DC4D1
    const w = m.g.x22013e + m.u16(ped + 0x44); // [WF] DD 0x1DC4D7..0x1DC4E2
    if (m.u8(w + 0x19) === 2) { // [WF] DD 0x1DC4E4..0x1DC4E8
      const money = u32(m, player); // [WF] DD 0x1DC4EE..0x1DC4F8 (JB unsigned)
      const local = i === m.i16(m.g.x214b46); // [WF] DD 0x1DC4FE..0x1DC518 / 0x1DC560..0x1DC56E
      if (money >= 50000) {
        setU32(m, player, money - 50000); // [WF] DD 0x1DC505..0x1DC514
        if (local) m.setU16(m.dg.d20cbaa, 1); // [WF] DD 0x1DC528..0x1DC52E
        const r = unportedDD(0x1d4250, "DD-only call 0x1D4250(x, y, z) (weapon type 2, 50000)"); // [WF] DD 0x1DC51A..0x1DC559
        if (local) m.setU16(m.dg.d20cba8, r); // [WF] DD 0x1DC53D
      } else if (local) {
        m.setU16(m.dg.d20cbaa, 2); // [WF] DD 0x1DC570..0x1DC57A
        m.setU16(m.dg.d20cba8, 0x32); // [WF] DD 0x1DC575 / 0x1DC581
      }
    } else if (m.i16(w + 0x14) >= 0) { // [WF] DD 0x1DC589..0x1DC58E (JL signed)
      aim1E5EF0(m, ctx, ped, s16(m.u16(X)), s16(m.u16(Y)), s16(m.u16(Z))); // [WF] DD 0x1DC590..0x1DC5A5 (0x1E8D40)
    }
  }
  if ((m.u16(ped + 0x1c) & 0x1002) !== 2 || m.u16(ped + 0x24) !== 0) return done(); // [WF] DD 0x1DC5A8..0x1DC5C0
  const link = (ped - m.g.x22013e) & 0xffff; // [WF] DD 0x1DC5D0
  for (let p = m.g.x220140; p >>> 0 < u32(m, m.g.x214b10); p += PED_SIZE) { // [WF] DD 0x1DC5C6..0x1DC60D
    if (m.u16(p + 0x20) === link) // [WF] DD 0x1DC5DE
      aim1E5EF0(m, ctx, p, s16(m.u16(X)), s16(m.u16(Y)), s16(m.u16(Z))); // [WF] DD 0x1DC5E4..0x1DC5F9
  }
  return done(); // [WF] DD 0x1DD6CC
}
function unportedDD(address, what) {
  const e = new Unported(address, what);
  e.message = `unported path at DD 0x${address.toString(16).toUpperCase()} (${what})`;
  throw e;
}

// 0x1D9920(ped): 0 if ped+0x20 != 0, else per-state flag from table 0x1D9860.
// callerEax: EAX at the call (states 36, 40..42 and > 0x2C return it
// unchanged, 0x1D994D); undefined where a caller's EAX is not modelled.
function can1D9920(m, ctx, ped, callerEax) {
  if (m.u16(ped + 0x20) !== 0) return 0; // [WF] MAIN 0x1D9925..0x1D992E
  const st = m.u8(ped + 0x19); // [WF] MAIN 0x1D9930
  const stale = () => { if (callerEax === undefined) throw new Unported(0x1d994d, `0x1D9920 state ${st} returns stale EAX`); return callerEax; };
  if (st > 0x2c) return stale(); // [STATIC] MAIN 0x1D9933 JA 0x1D994D (EAX untouched)
  const t = ctx.exe.u16(0x1d9860 + 4 * st) + ctx.exe.u16(0x1d9862 + 4 * st) * 0x10000; // [WF] MAIN 0x1D9940
  if (t === 0x1d9948) return 1; // [WF] MAIN 0x1D9948 MOV EAX,1
  if (t === 0x1d992c) return 0; // [WF] MAIN 0x1D992C XOR EAX,EAX
  if (t === 0x1d994d) return stale(); // [STATIC] table 0x1D9860: states 36, 40, 41, 42
  throw new Unported(t, `0x1D9920 state ${st}: unexpected table target`);
}

// 0x1E5EF0(ped, x, y, z): turn to and enter the firing state 0x2B.
function aim1E5EF0(m, ctx, ped, x, y, z) {
  const h = m.u16(ped + 0x44); // [WF] MAIN 0x1E5EF7
  if (h === 0) return; // [WF] MAIN 0x1E5EFB..0x1E5EFE
  if (m.i16(m.g.x22013e + h + 0x14) < 0) return; // [WF] MAIN 0x1E5F04..0x1E5F14
  const dx = s16(x - m.u16(ped + 4)); // [WF] MAIN 0x1E5F22 / 0x1E5F28 / 0x1E5F2E MOVSX EDI,DI
  const dy = s16(y - m.u16(ped + 6)); // [WF] MAIN 0x1E5F1E / 0x1E5F26 / 0x1E5F2A MOVSX ESI,AX
  m.setU8(ped + 0x1a, atan203B09(tables(m), dx, dy) & 0xff); // [WF] MAIN 0x1E5F2D..0x1E5F3C (args dx, dy)
  const dist = s16(dist1CB540(ctx.exe, dx, dy)); // [WF] MAIN 0x1E5F3A..0x1E5F47 MOVSX ESI,AX
  const dz = s16(z - ((m.u16(ped + 8) + 0x80) & 0xffff)); // [WF] MAIN 0x1E5F4B..0x1E5F5A
  const b = atan203B09(tables(m), dz, dist); // [WF] MAIN 0x1E5F4A..0x1E5F5E (args dz, dist)
  m.setU8(ped + 0x19, 0x2b); // [WF] MAIN 0x1E5F63
  m.setU8(ped + 0x1b, b & 0xff); // [WF] MAIN 0x1E5F6D
  m.setU8(ped + 0x0a, m.u8(ped + 0x0a) | 8); // [WF] MAIN 0x1E5F6A..0x1E5F74
  if (m.build.id === "dd") {
    // [WF] DD 0x1E8DC1..0x1E8DE0 (0x1E8D40): word ped+0x40 = x SAR (((y SAR 8) SHL 7) + 8) & 31 (x86 count mask)
    const cl = ((((y << 16) >> 24) << 7) + 8) & 0x1f;
    m.setU16(ped + 0x40, (x >> cl) & 0xffff);
  }
  weapon1EE020(m, ped); // [WF] MAIN 0x1E5F77
  anim1D0D40(m, ctx, ped); // [WF] MAIN 0x1E5F80
}

// 0x1EE020(ped): ped+0x46 = byte [0x20E72E + weapon type].
function weapon1EE020(m, ped) {
  const h = m.u16(ped + 0x44); // [WF] MAIN 0x1EE025
  if (h === 0) return; // [WF] MAIN 0x1EE029..0x1EE02C
  const w = m.g.x22013e + h; // [WF] MAIN 0x1EE02E..0x1EE033
  if (m.i16(w + 0x14) < 0) return; // [WF] MAIN 0x1EE038..0x1EE03D
  m.setU8(ped + 0x46, m.u8(m.g.x20e72e + m.u8(w + 0x19))); // [WF] MAIN 0x1EE03F..0x1EE04D
}

// 0x1D0D40(ped): animation select; only the target reached from 0x1E5EF0
// (state 0x2B -> 0x1D0FD0, table 0x1D0C84) is ported here.
function anim1D0D40(m, ctx, ped) {
  const st = m.u8(ped + 0x19);
  if (st > 0x2c) throw new Unported(0x1d0d4b, "state > 0x2C compares stale AX"); // [WF] MAIN 0x1D0D47
  const t = ctx.exe.u16(0x1d0c84 + 4 * st) + ctx.exe.u16(0x1d0c86 + 4 * st) * 0x10000; // [WF] MAIN 0x1D0D56
  if (t !== 0x1d0fd0) throw new Unported(t, `0x1D0D40 state ${st}`);
  const e = m.u16(ped + 0xe); // [WF] MAIN 0x1D0FD0
  const w = m.g.x22013e + m.u16(ped + 0x44); // [WF] MAIN 0x1D0FDE..0x1D0FE2 / 0x1D101A..0x1D101E
  const type = w >>> 0 < m.g.x2296a0 ? 0 : m.u8(w + 0x19); // [WF] MAIN 0x1D0FE7..0x1D0FF1 (JC: EDX stays 0)
  const base = e === 1 ? m.u16(m.g.x20e666 + 2 * type) : m.u16(m.g.x20e5c6 + 2 * type); // [WF] MAIN 0x1D1002 / 0x1D1038
  const ecx = (e + base) | 0; // [WF] MAIN 0x1D1014 / 0x1D1048
  const d = m.u8(ped + 0x1a) + 0x10; // [WF] MAIN 0x1D1009..0x1D1011 / 0x1D104D..0x1D1050
  const ax = (((d >> 5) & 7) + ecx) & 0xffff; // [WF] MAIN 0x1D1053..0x1D1063 (d >= 0: SAR/SBB = >>5)
  if (ax !== m.u16(ped + 0x12)) { // [WF] MAIN 0x1D1065..0x1D1069
    const starts = ctx.peds?.starts;
    if (!starts) throw new Unported(0x1d1077, "[0x209378] HSTA-0.ANI not supplied");
    m.setU16(ped + 0x10, starts.getUint16(ax * 2, true)); // [WF] MAIN 0x1D106B..0x1D1081
    m.setU16(ped + 0x12, ax); // [WF] MAIN 0x1D1085
  }
}

// 0x1EE5F0(ped, range, type): weapon pick over the ped's carried list (head
// ped+0x3A, next weapon+0x1C). cdecl args: [ESP+0x18] ped, word [ESP+0x1C]
// range (unsigned compares), byte [ESP+0x20] wanted type. Returns a link
// word (record - 0x22013E) in EAX; callers store AX.
//   ECX: last carried weapon of the wanted type that passes its per-type test.
//   ESI/EDI: fallback "ranked" weapon (types 2..9) whose rank EDI (start 1) is
//            >= the current one (DI <= rank, last such wins), ammo +0x14 >= 0
//            and range <= the type's limit.
// Result: ECX if set, else ESI, else ped+0x44 if that weapon's +0x14 >= 0, else 0.
// Dispatch: type - 1 (byte) > 0x12 -> next; else table 0x1EE598 (read from
// the exe at runtime would be equivalent; the 19 targets are decoded below).
const RANKED = { // type -> [rank, range limit] ([WF] MAIN 0x1EE63F..0x1EE7F7)
  2: [4, 0x500], // 0x1EE63F
  3: [1, 0x1400], // 0x1EE7FC
  4: [5, 0x400], // 0x1EE67C
  5: [7, 0x700], // 0x1EE6BC
  6: [8, 0x900], // 0x1EE6FC
  7: [9, 0x1000], // 0x1EE73C
  8: [6, 0x200], // 0x1EE77C
  9: [5, 0x1800], // 0x1EE7BC
};
export function pick1EE5F0(m, ped, range, wanted) {
  // DD 0x1F15A0 changed (type 2 rank/limit 0, more typed cases, table 0x1F1550): not ported.
  if (m.build.id === "dd") unportedDD(0x1f15a0, "weapon pick 0x1EE5F0 (DD ranks differ)");
  let edi = 1, esi = 0, ecx = 0; // [WF] MAIN 0x1EE5FB..0x1EE606
  let ax = m.u16(ped + 0x3a); // [WF] MAIN 0x1EE600
  while (ax !== 0) { // [WF] MAIN 0x1EE608 / 0x1EE611 TEST AX,AX
    const ebx = m.g.x22013e + ax; // [WF] MAIN 0x1EE61A..0x1EE61F
    const type = m.u8(ebx + 0x19); // [WF] MAIN 0x1EE625
    const t = (type - 1) & 0xff; // [WF] MAIN 0x1EE628 DEC AL
    if (t <= 0x12) { // [WF] MAIN 0x1EE62A..0x1EE62C JA 0x1EE8A0
      const r = RANKED[type];
      if (r) {
        // [WF] MAIN e.g. 0x1EE63F..0x1EE65A: CMP DI,rank JA; CMP [EBX+0x14],0 JL; CMP word range,limit JA
        if (edi <= r[0] && m.i16(ebx + 0x14) >= 0 && (range & 0xffff) <= r[1]) {
          edi = r[0];
          esi = ebx;
        }
        // [WF] MAIN e.g. 0x1EE65C..0x1EE674: type == wanted and +0x14 > -1 -> ECX = EBX
        if ((wanted & 0xff) === type && m.i16(ebx + 0x14) > -1) ecx = ebx;
      } else if (type === 1 || type === 11 || type === 13 || type === 14 || type === 15) {
        if ((wanted & 0xff) === type) ecx = ebx; // [WF] MAIN 0x1EE83C..0x1EE845 / 0x1EE895..0x1EE89E
      } else if (type === 17 || type === 18 || type === 19) {
        // [WF] MAIN 0x1EE850..0x1EE891: needs +0x14 >= (u16 [0x20E76A + 2*type] * 10) / 100 (IDIV, signed)
        if ((wanted & 0xff) === type && m.i16(ebx + 0x14) > -1) {
          const need = ((m.u16(m.g.x20e76a + 2 * type) * 10) / 100) | 0; // non-negative: truncation == IDIV
          if (m.i16(ebx + 0x14) >= need) ecx = ebx;
        }
      } // types 10, 12, 16: 0x1EE8A0 (next)
    }
    ax = m.u16(ebx + 0x1c); // [WF] MAIN 0x1EE8A0 (and per-case copies)
  }
  if (ecx !== 0) return (ecx - m.g.x22013e) >>> 0; // [WF] MAIN 0x1EE8A9..0x1EE8AF, 0x1EE8D3
  if (esi !== 0) return (esi - m.g.x22013e) >>> 0; // [WF] MAIN 0x1EE8B1..0x1EE8B3, 0x1EE8D1..0x1EE8D3
  const own = m.g.x22013e + m.u16(ped + 0x44); // [WF] MAIN 0x1EE8B5..0x1EE8BB
  if (m.i16(own + 0x14) < 0) return 0; // [WF] MAIN 0x1EE8C0..0x1EE8C7
  return m.u16(ped + 0x44); // [WF] MAIN 0x1EE8CB (AX only; upper EAX = 0x0022, callers store AX)
}

// MAIN 0x1EC810(id, volume): sound queue 0x215C1C + 2*id (as panel.js) (drafts/ai4).
function sound(m, ctx, id, vol) {
  if (!ctx.sounds) throw new Unported(0x1ec826, "SOUND-0.TAB not supplied (ctx.sounds)");
  if (!ctx.sounds[id * 32 + 0x1e]) return; // [WF] MAIN 0x1EC826
  const a = m.g.x215c1c + id * 2;
  if (m.u8(a) && !(vol > m.u8(a + 1))) return; // [WF] MAIN 0x1EC82F..0x1EC83E (JBE)
  m.setU8(a + 1, vol & 0xff); // [WF] MAIN 0x1EC842 / 0x1EC852
  m.setU8(a, 1); // [WF] MAIN 0x1EC848 / 0x1EC858
}
