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
import { dist1CB540, atan203B09, anim1D0D40 as anim1D0D40Full, pickWeapon1EE3C0, Mem as PedMem } from "./peds.js";
import { run1C9C90 } from "./ai.js";
import { random } from "./rng.js";
import { allocEffect, spawnEffect } from "./objects.js";
import { leave1DE370 } from "./net.js";
import { run1D8CB0, run1E0670 } from "./missionstart.js";
import { placeRecord } from "./tail/anim.js";
import { Mem as TailMem } from "./tail/mem.js";
import { leave1E64B0 } from "./peds.js";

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
  const selIdx = () => (m.u8(player + 0xb5) + s8(m.u8(player + 0xb6))) | 0; // MOVZX [+0xB5] + MOVSX [+0xB6]
  const selected = () => m.g.x220140 + PED_SIZE * selIdx();
  // Team loops: p from ped (b5) while p < ped (b5 + 4), b5 re-read at every loop test (e.g. [WF] MAIN 0x1D9E2E..0x1D9E47).
  const teamFirst = () => (m.g.x220140 + Math.imul(m.u8(player + 0xb5), PED_SIZE)) >>> 0;
  const teamEnd = () => (m.g.x220140 + Math.imul(m.u8(player + 0xb5) + 4, PED_SIZE)) >>> 0;
  const team = (fn) => { for (let p = teamFirst(); p >>> 0 < teamEnd(); p += PED_SIZE) fn(p); };
  const isAgent = (p) => (m.u8(p + 0x1d) & 4) !== 0; // TEST byte [p+0x1D],4
  const w = (a) => m.u16(a); // order-record words (MOV AX,[ESI+..])
  switch (target) {
    case 0x1daed4: // code 0 and unused codes
      return done();
    case 0x1d9c30: { // code 3: walk the selected agent to (x, y, z)
      const ped = selected(); // [WF] MAIN 0x1D9C30..0x1D9C4D
      const eax = Math.imul(selIdx(), PED_SIZE) >>> 0; // [WF] MAIN 0x1D9C45 IMUL EAX,EAX,0x5C (EAX at the call); DD 0x1DC07B
      if (can1D9920(m, ctx, ped, eax) & 0xffff) m.setU8(ped + 0x19, 2); // [WF] MAIN 0x1D9C4F..0x1D9C5D (TEST AX,AX)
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
      // DD 0x1DC1F4..0x1DC1FC: IMUL EBX,EAX,0x5C; MOV EAX,0x2299C0 -> EAX at the call is the ped base
      if (can1D9920(m, ctx, ped, dd ? m.g.x220140 : eax) & 0xffff) m.setU8(ped + 0x19, 4); // [WF] MAIN 0x1D9DC3..0x1D9DD1 (TEST AX,AX)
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
      bomb(m, ctx, ped, lvl, false); // [WF] MAIN 0x1DA868..0x1DAA43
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
        if ((can1D9920(m, ctx, ped, h) & 0xffff) && m.i16(weapon + 0x14) >= 0) // [WF] MAIN 0x1DA081..0x1DA096 (JL signed); EAX at the call = h (0x1DA07E MOV AX,DX)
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
    case 0x1d9b75: { // codes 2, 34: leave the mission ([WF], no live oracle)
      const local = i === m.i16(m.g.x214b46);
      if (dd) {
        // [WF] DD 0x1DBECA..0x1DC01C: the local player sets bit 3 (only without network) and clears bit 0 of
        // [0x214B2C]; other slots' agents are taken out through DD-only 0x1E9380 / 0x1DFE00 (network only).
        if (!local) {
          // Another player left: its 4 agents become corpses at its first agent's tile corner plus a
          // 2x2 spread from its team records. [STATIC] DD 0x1DBEF8..0x1DBFEE (live: mpleave-8386).
          const tm = new TailMem(m.level), pm = new PedMem(m.level);
          const first = (m.g.x220140 + PED_SIZE * m.u8(player + 0xb5)) >>> 0; // [STATIC] DD 0x1DBEF8..0x1DBF13 (EBP)
          let k = 0;
          for (let p = first; p >>> 0 < teamEnd(); p += PED_SIZE, k++) { // [STATIC] DD 0x1DBFC4..0x1DBFEE (end re-read)
            leave1E64B0(pm, p); // [STATIC] DD 0x1DBF21 (0x1E9380 = base 0x1E64B0)
            m.setU16(p + 0xc, 0); // [STATIC] DD 0x1DBF26
            m.setU8(p + 0x19, 0x1a); // [STATIC] DD 0x1DBF2C
            m.setU16(p + 0x20, 0); // [STATIC] DD 0x1DBF30
            m.setU16(p + 0x44, 0); // [STATIC] DD 0x1DBF36
            m.setU8(p + 0x46, 0); // [STATIC] DD 0x1DBF3C
            m.setU16(p + 0xa, m.u16(p + 0xa) | 0x101); // [STATIC] DD 0x1DBF40..0x1DBF4F
            m.setU8(p + 0x1d, m.u8(p + 0x1d) & 0xfb); // [STATIC] DD 0x1DBF44..0x1DBF53
            const b = m.u8(player + 0x124 + 0x28 * k); // [STATIC] DD 0x1DBF6A / 0x1DBF87 (team record k)
            const y = s16((m.u16(first + 6) & 0xff00) + (((b - 1) & 1) << 7) + 0x40); // [STATIC] DD 0x1DBF70..0x1DBF84
            const x = s16((m.u16(first + 4) & 0xff00) + (((b - 1) >> 1) << 7) + 0x40); // [STATIC] DD 0x1DBF8E..0x1DBFAA
            placeRecord(tm, p, x, y, m.i16(first + 8)); // [STATIC] DD 0x1DBF59..0x1DBFAD (0x1DFE00)
          }
        } else {
          if (m.u8(m.g.x214b75) === 0) m.setU8(m.g.x214b2c, m.u8(m.g.x214b2c) | 8); // [WF] DD 0x1DBEDC..0x1DBEE5
          m.setU8(m.g.x214b2c, m.u8(m.g.x214b2c) & 0xfe); // [WF] DD 0x1DBEEC
        }
        if (m.u8(m.g.x214b75) === 0) return done(); // [WF] DD 0x1DBFF4..0x1DBFFB -> 0x1DD6CC
        // 0x1E1030(slot): the network leave ([STATIC] DD 0x1E1030..0x1E1163). Data-region writes only;
        // the NCB operations (cancel, hang up, re-listen, delete name) are the transport's.
        if (m.u8(m.dg.d20c8be) !== 0) { // [STATIC] DD 0x1E103B..0x1E1043
          if (i === m.i16(m.dg.d20c8c0)) { // [STATIC] DD 0x1E1049: the own slot (net-layer me)
            m.setU8(m.dg.d20c8cc, 0); // [STATIC] DD 0x1E105A
            ctx.netDD?.leaveSelf?.();
          } else {
            setU32(m, m.g.x214604 + O.stride * i, 0); // [STATIC] DD 0x1E10FC (first dword of the slot record)
            ctx.netDD?.dropPeer?.(i);
          }
        }
        return done(); // [STATIC] DD 0x1DC011
      }
      // Network game without a network context: stop before any write (the leave needs 0x1DE370).
      if (m.u8(m.g.x214b75) !== 0 && !ctx.net) throw new Unported(target, `order code ${code} (slot ${i}): network leave 0x1DE370 needs ctx.net`);
      if (local) { // [WF] MAIN 0x1D9B75..0x1D9B83
        const v = m.u8(m.g.x214b2c) | 8; // [WF] MAIN 0x1D9B85..0x1D9B90
        m.setU8(m.g.x214b2c, v & 0xfe); // [WF] MAIN 0x1D9B96..0x1D9B99
      }
      if (m.u8(m.g.x214b75) === 0) return done(); // [WF] MAIN 0x1D9B9F..0x1D9BA6 JE 0x1DAED4
      leave1DE370(m, ctx, i); // [WF] MAIN 0x1D9BAC..0x1D9BB2 ([0x214B75] != 0)
      return done(); // [WF] MAIN 0x1D9BB7..0x1D9BE9: busy delay (stack only), then 0x1DAED4
    }
    case 0x1d9c88: { // code 35: group walk, agent k of 4 to the tile corner (x, y) + ((k >> 1) * 0x80 + 0x40, (k & 1) * 0x80 + 0x40)
      for (let k = 0; k < 4; k++) { // [WF] MAIN 0x1D9C8D..0x1D9D04 (EDI 0..3); DD 0x1DC0BF..0x1DC13D
        const idx = (m.u8(player + 0xb5) + k) | 0; // [WF] MAIN 0x1D9C8F..0x1D9C9B
        const ped = (m.g.x220140 + Math.imul(idx, PED_SIZE)) >>> 0; // [WF] MAIN 0x1D9C9D IMUL EBX,EAX,0x5C
        if (!isAgent(ped)) continue; // [WF] MAIN 0x1D9CA2..0x1D9CA6
        // EAX at the call: base b5 + k (the IMUL writes EBX); DD 0x1DC0D4 IMUL EAX,EAX,0x5C
        if (can1D9920(m, ctx, ped, dd ? Math.imul(idx, PED_SIZE) >>> 0 : idx) & 0xffff) m.setU8(ped + 0x19, 2); // [WF] MAIN 0x1D9CA8..0x1D9CB6
        m.setU8(ped + 0x58, 2); // [WF] MAIN 0x1D9CBA
        m.setU16(ped + 0x2e, ((w(X) & 0xff00) + ((k >> 1) << 7) + 0x40) & 0xffff); // [WF] MAIN 0x1D9CBE..0x1D9CD4
        m.setU16(ped + 0x30, ((w(Y) & 0xff00) + ((k & 1) << 7) + 0x40) & 0xffff); // [WF] MAIN 0x1D9CD8..0x1D9CEE
        m.setU16(ped + 0x32, w(Z)); // [WF] MAIN 0x1D9CF2..0x1D9CF6
      }
      return done(); // [WF] MAIN 0x1D9CFE JGE 0x1DAED4
    }
    case 0x1d9d06: { // code 58 (group 0x1A): walk to a 2x2 spread around (x, y): offsets ((k >> 1) * 0x80 + ((k >> 1) * 2 - 1) * 0x200 + 0x40, same with k & 1)
      for (let k = 0; k < 4; k++) { // [WF] MAIN 0x1D9D06..0x1D9D9F; DD 0x1DC13F..0x1DC1D6
        const idx = (m.u8(player + 0xb5) + k) | 0; // [WF] MAIN 0x1D9D08..0x1D9D14
        const eax = Math.imul(idx, PED_SIZE) >>> 0; // [WF] MAIN 0x1D9D16 IMUL EAX,EAX,0x5C (EAX at the call)
        const ped = (m.g.x220140 + eax) >>> 0; // [WF] MAIN 0x1D9D19..0x1D9D1E
        if (!isAgent(ped)) continue; // [WF] MAIN 0x1D9D20..0x1D9D24
        if (can1D9920(m, ctx, ped, eax) & 0xffff) m.setU8(ped + 0x19, 2); // [WF] MAIN 0x1D9D26..0x1D9D34
        m.setU8(ped + 0x58, 2); // [WF] MAIN 0x1D9D3A
        const hx = k >> 1, hy = k & 1;
        m.setU16(ped + 0x2e, ((hx << 7) + (((hx * 2 - 1) << 9) + (w(X) & 0xff00)) + 0x40) & 0xffff); // [WF] MAIN 0x1D9D38..0x1D9D5D
        m.setU16(ped + 0x30, ((hy << 7) + ((w(Y) & 0xff00) + ((hy * 2 - 1) << 9)) + 0x40) & 0xffff); // [WF] MAIN 0x1D9D61..0x1D9D89
        m.setU16(ped + 0x32, w(Z)); // [WF] MAIN 0x1D9D8D..0x1D9D91
      }
      return done(); // [WF] MAIN 0x1D9D99 JGE 0x1DAED4
    }
    case 0x1d9dec: { // code 36: group version of 4 (every agent: state 4, target thing [ESI])
      team((p) => { // [WF] MAIN 0x1D9DEC..0x1D9E4D; DD 0x1DC228..0x1DC28E
        if (!isAgent(p)) return; // [WF] MAIN 0x1D9E0A..0x1D9E0E
        if (can1D9920(m, ctx, p, teamEnd()) & 0xffff) m.setU8(p + 0x19, 4); // [WF] MAIN 0x1D9E10..0x1D9E1E (EAX = loop end pointer, 0x1D9E3D..0x1D9E40)
        m.setU8(p + 0x58, 4); // [WF] MAIN 0x1D9E21
        m.setU16(p + 0x2c, w(X)); // [WF] MAIN 0x1D9E24..0x1D9E27
      });
      return done(); // [WF] MAIN 0x1D9E47 JAE 0x1DAED4
    }
    case 0x1d9e4f: { // code 5: selected agent picks up thing [ESI] (state 5; +0x58 = 9 while it carries fewer than 8 things)
      const ped = selected(); // [WF] MAIN 0x1D9E4F..0x1D9E6C
      // EAX at the call: base the IMUL result (0x1D9E64); DD 0x1DC2AC MOV EAX,0x2299C0 (ped base)
      if (can1D9920(m, ctx, ped, dd ? m.g.x220140 : Math.imul(selIdx(), PED_SIZE) >>> 0) & 0xffff) m.setU8(ped + 0x19, 5); // [WF] MAIN 0x1D9E6E..0x1D9E7C
      if (s16(count1EE0A0(m, ped)) < 8) m.setU8(ped + 0x58, 9); // [WF] MAIN 0x1D9E80..0x1D9E8F (CMP AX,8; JGE); DD 0x1F1060
      else m.setU8(ped + 0x58, m.u8(ped + 0x19)); // [WF] MAIN 0x1D9E95..0x1D9E98
      m.setU16(ped + 0x2c, w(X)); // [WF] MAIN 0x1D9E9B..0x1D9E9E
      return done(); // [WF] MAIN 0x1D9EA2
    }
    case 0x1d9eae: { // code 37: group version of 5
      team((p) => { // [WF] MAIN 0x1D9EAE..0x1D9F23; DD 0x1DC2F4..0x1DC367
        if (!isAgent(p)) return; // [WF] MAIN 0x1D9EF8..0x1D9EFC
        if (can1D9920(m, ctx, p, teamEnd()) & 0xffff) m.setU8(p + 0x19, 5); // [WF] MAIN 0x1D9EFE..0x1D9F0C (EAX = loop end pointer, 0x1D9EEB..0x1D9EEE)
        if (s16(count1EE0A0(m, p)) < 8) m.setU8(p + 0x58, 9); // [WF] MAIN 0x1D9F10..0x1D9F1F
        else m.setU8(p + 0x58, m.u8(p + 0x19)); // [WF] MAIN 0x1D9ECC..0x1D9ECF
        m.setU16(p + 0x2c, w(X)); // [WF] MAIN 0x1D9ED2..0x1D9ED5
      });
      return done(); // [WF] MAIN 0x1D9EF2 JAE 0x1DAED4
    }
    case 0x1d9f83: { // code 39: group version of 7: the selected agent takes weapon [ESI]; every other agent switches to its best weapon of that type
      const sel = selected(); // [WF] MAIN 0x1D9F83..0x1D9FAB
      const thing = (m.g.x22013e + w(X)) >>> 0; // [WF] MAIN 0x1D9F9B..0x1D9FA5 (EBX)
      m.setU8(sel + 0x46, 0); // [WF] MAIN 0x1D9FAF
      m.setU16(sel + 0x44, (thing - m.g.x22013e) & 0xffff); // [WF] MAIN 0x1D9FAD..0x1D9FBC
      team((p) => { // [WF] MAIN 0x1D9FC0..0x1DA04D; DD 0x1DC406..0x1DC495
        if (!isAgent(p)) return; // [WF] MAIN 0x1D9FD9..0x1D9FDD
        if (p === selected()) return; // [WF] MAIN 0x1D9FDF..0x1D9FF6 (EAX = b5 from the loop test, + s8 b6)
        const r = pick1EE5F0(m, p, 0, m.u8(thing + 0x19)) & 0xffff; // [WF] MAIN 0x1D9FF8..0x1DA006 (AND EAX,0xFFFF)
        const t = m.g.x22013e + r; // [WF] MAIN 0x1DA00B (r == 0 still reads byte [0x22013E + 0x19])
        if (m.u8(t + 0x19) === m.u8(thing + 0x19)) m.setU16(p + 0x44, r); // [WF] MAIN 0x1DA010..0x1DA022
        m.setU8(p + 0x46, 0); // [WF] MAIN 0x1DA026
      });
      return done(); // [WF] MAIN 0x1DA047 JAE 0x1DAED4
    }
    case 0x1da10b: { // code 40: group fire at (x, y, z)
      if (dd) return code40dd(m, ctx, i, player, esi, X, Y, Z, done, teamFirst, teamEnd);
      let link = (teamFirst() - m.g.x22013e) | 0; // [WF] MAIN 0x1DA10B..0x1DA124 [ESP+0x18]
      for (let p = teamFirst(); p >>> 0 < teamEnd(); p += PED_SIZE, link += PED_SIZE) { // [WF] MAIN 0x1DA1BE..0x1DA1EB
        if (m.u16(p + 0x44) !== 0) { // [WF] MAIN 0x1DA12D..0x1DA132
          const wp = (m.g.x22013e + m.u16(p + 0x44)) >>> 0; // [WF] MAIN 0x1DA134..0x1DA13D
          if (isAgent(p) && m.i16(wp + 0x14) >= 0 && (can1D9920(m, ctx, p, wp) & 0xffff)) // [WF] MAIN 0x1DA13A..0x1DA15A (EAX at the call = weapon record)
            aim1E5EF0(m, ctx, p, s16(w(X)), s16(w(Y)), s16(w(Z))); // [WF] MAIN 0x1DA15C..0x1DA16B
        }
        if ((m.u16(p + 0x1c) & 0x1002) === 2) { // [WF] MAIN 0x1DA173..0x1DA180
          for (let f = m.g.x220140; f >>> 0 < u32(m, m.g.x214b10); f += PED_SIZE) { // [WF] MAIN 0x1DA182..0x1DA1BC
            if ((link & 0xffff) === m.u16(f + 0x20)) aim1E5EF0(m, ctx, f, s16(w(X)), s16(w(Y)), s16(w(Z))); // [WF] MAIN 0x1DA194..0x1DA1A9 (CMP DI,[EBX+0x20])
          }
        }
      }
      return done(); // [WF] MAIN 0x1DA1E5 JAE 0x1DAED4
    }
    case 0x1da241: { // code 41: group version of 9
      team((p) => { // [WF] MAIN 0x1DA241..0x1DA2AA; DD 0x1DC83D..0x1DC8A6
        if (!isAgent(p)) return; // [WF] MAIN 0x1DA25F..0x1DA263
        if (can1D9920(m, ctx, p, teamEnd()) & 0xffff) m.setU8(p + 0x19, 5); // [WF] MAIN 0x1DA265..0x1DA273 (EAX = loop end pointer, 0x1DA29D..0x1DA2A0)
        m.setU8(p + 0x58, 6); // [WF] MAIN 0x1DA277
        const ax = w(X); // [WF] MAIN 0x1DA27B
        m.setU16(p + 0x2c, ax); // [WF] MAIN 0x1DA27F
        anim1D0D40Full(new PedMem(m.level), ctx.peds, p, ax); // [WF] MAIN 0x1DA283 (AX = word [ESI] at the call); DD 0x1DC87F (0x1D25F0)
      });
      return done(); // [WF] MAIN 0x1DA2A4 JAE 0x1DAED4
    }
    case 0x1da2ac: { // codes 10, 42: selected agent drops weapon [ESI] (state 0xA)
      const ped = selected(); // [WF] MAIN 0x1DA2AC..0x1DA2CD
      if (!(can1D9920(m, ctx, ped, Math.imul(selIdx(), PED_SIZE) >>> 0) & 0xffff)) return done(); // [WF] MAIN 0x1DA2CF..0x1DA2DB (EAX = IMUL result 0x1DA2C5); DD 0x1DC8C1
      m.setU8(ped + 0x19, 0xa); // [WF] MAIN 0x1DA2E4
      m.setU8(ped + 0x58, 0xa); // [WF] MAIN 0x1DA2E8
      m.setU16(ped + 0x44, w(X)); // [WF] MAIN 0x1DA2E1 / 0x1DA2EC
      m.setU8(ped + 0x46, 0); // [WF] MAIN 0x1DA2F3
      const ax = w(X); // [WF] MAIN 0x1DA2F0
      m.setU16(ped + 0x2c, ax); // [WF] MAIN 0x1DA2F8
      anim1D0D40Full(new PedMem(m.level), ctx.peds, ped, ax); // [WF] MAIN 0x1DA2FC (AX = word [ESI]); DD 0x1DC8FA (0x1D25F0)
      return done(); // [WF] MAIN 0x1DA304
    }
    case 0x1da345: // code 43: group holster
      team((p) => { // [WF] MAIN 0x1DA345..0x1DA390; DD 0x1DC947..0x1DC991
        if (!isAgent(p)) return; // [WF] MAIN 0x1DA361..0x1DA365
        m.setU16(p + 0x44, 0); // [WF] MAIN 0x1DA367
        m.setU8(p + 0x46, 0); // [WF] MAIN 0x1DA36D
      });
      return done(); // [WF] MAIN 0x1DA38A JAE 0x1DAED4
    case 0x1da392: { // code 25: the selected agent gets out of its vehicle unless it is over tile type 2
      const ped = selected(); // [WF] MAIN 0x1DA392..0x1DA3AF
      if (m.u16(ped + 0x24) === 0) return done(); // [WF] MAIN 0x1DA3B1..0x1DA3B6
      if (tile1DA3BC(m, ctx, ped, 0x1da418) === 2) return done(); // [WF] MAIN 0x1DA3BC..0x1DA41B
      leaveVehicle(m, ped); // [WF] MAIN 0x1DA421..0x1DA42F
      return done(); // [WF] MAIN 0x1DA432
    }
    case 0x1da43e: // code 57: group version of 25
      team((p) => { // [WF] MAIN 0x1DA43E..0x1DA4F3; DD 0x1DCA44..0x1DCB0A
        if (!isAgent(p)) return; // [WF] MAIN 0x1DA45F..0x1DA463
        if (m.u16(p + 0x24) === 0) return; // [WF] MAIN 0x1DA465..0x1DA46A
        if (tile1DA3BC(m, ctx, p, 0x1da4be) === 2) return; // [WF] MAIN 0x1DA46C..0x1DA4C1 (same tile address as 0x1DA3BC, IDIV by 0x100)
        leaveVehicle(m, p); // [WF] MAIN 0x1DA4C3..0x1DA4D1
      });
      return done(); // [WF] MAIN 0x1DA4ED JAE 0x1DAED4
    case 0x1da554: // code 52: group version of 20 (IPA levels, word -1 = keep)
      team((p) => { // [WF] MAIN 0x1DA554..0x1DA5C0; DD 0x1DCB71..0x1DCBE0 (CMP DI(0xFFFF),[ESI+..])
        if (!isAgent(p) || (m.u8(p + 0x0b) & 1)) return; // [WF] MAIN 0x1DA570..0x1DA57A
        if (w(X) !== 0xffff) m.setU8(p + 0x49, m.u8(X)); // [WF] MAIN 0x1DA57C..0x1DA584
        if (w(Y) !== 0xffff) m.setU8(p + 0x4d, m.u8(Y)); // [WF] MAIN 0x1DA587..0x1DA591
        if (w(Z) !== 0xffff) m.setU8(p + 0x51, m.u8(Z)); // [WF] MAIN 0x1DA594..0x1DA59E
      });
      return done(); // [WF] MAIN 0x1DA5BA JAE 0x1DAED4
    case 0x1da646: // code 13: agent [ESI] (from the player's first agent) gets level byte [ESI+2] at +0x4D
    case 0x1da6ca: { // code 14: same at +0x51
      const ped = (m.g.x220140 + Math.imul((m.u8(player + 0xb5) + w(X)) | 0, PED_SIZE)) >>> 0; // [WF] MAIN 0x1DA646..0x1DA65D / 0x1DA6CA..0x1DA6E1
      if (m.u8(ped + 0x0b) & 1) return done(); // [WF] MAIN 0x1DA65F..0x1DA663 / 0x1DA6E3..0x1DA6E7
      m.setU8(ped + (target === 0x1da646 ? 0x4d : 0x51), m.u8(Y)); // [WF] MAIN 0x1DA669..0x1DA66C / 0x1DA6ED..0x1DA6F0
      return done(); // [WF] MAIN 0x1DA66F / 0x1DA6F3
    }
    case 0x1da5f7: // code 44: group version of 12 (+0x49)
    case 0x1da67b: // code 45: group version of 13 (+0x4D)
    case 0x1da6ff: { // code 46: group version of 14 (+0x51)
      const field = { 0x1da5f7: 0x49, 0x1da67b: 0x4d, 0x1da6ff: 0x51 }[target]; // [WF] MAIN 0x1DA626 / 0x1DA6AA / 0x1DA72A
      team((p) => { // [WF] MAIN 0x1DA617..0x1DA644 / 0x1DA69B..0x1DA6C8 / 0x1DA71B..0x1DA74C; DD 0x1DCC1C / 0x1DCCA4 / 0x1DCD31
        if (!isAgent(p) || (m.u8(p + 0x0b) & 1)) return;
        m.setU8(p + field, m.u8(Y)); // byte [ESI+2]
      });
      return done();
    }
    case 0x1da74e: { // code 15: the selected agent, unless firing (+0xA bit 3), enters state 0x1C
      const ped = selected(); // [WF] MAIN 0x1DA74E..0x1DA76B
      if (m.u8(ped + 0x0a) & 8) return done(); // [WF] MAIN 0x1DA76D..0x1DA771
      enter1C(m, ped); // [WF] MAIN 0x1DA777..0x1DA77F
      return done(); // [WF] MAIN 0x1DA785
    }
    case 0x1da791: // code 47: group version of 15, idle agents only
      team((p) => { // [WF] MAIN 0x1DA791..0x1DA7EC; DD 0x1DCDCB..0x1DCE2A
        if (!isAgent(p) || (m.u8(p + 0x0a) & 8) || m.u8(p + 0x19) !== 0) return; // [WF] MAIN 0x1DA7B1..0x1DA7C1
        enter1C(m, p); // [WF] MAIN 0x1DA7C3..0x1DA7CB
      });
      return done(); // [WF] MAIN 0x1DA7E6 JAE 0x1DAED4
    case 0x1daa48: // code 48: group chest bombs
      team((p) => { // [WF] MAIN 0x1DAA48..0x1DACC3; DD 0x1DD08E..0x1DD31F
        if (!isAgent(p) || (m.u8(p + 0x0b) & 1)) return; // [WF] MAIN 0x1DAA5F..0x1DAA6D
        const lvl = (m.u16(p + 0x3c) & 0x60) >> 5; // [WF] MAIN 0x1DAA73..0x1DAA83
        if (lvl === 0) return; // [WF] MAIN 0x1DAA87..0x1DAA89
        if (m.i16(p + 0x14) < 0) return; // [WF] MAIN 0x1DAA8F..0x1DAA94
        bomb(m, ctx, p, lvl, true); // [WF] MAIN 0x1DAA9A..0x1DAC9B (no vehicle chain; offset spawn)
      });
      return done(); // [WF] MAIN 0x1DACBD JAE 0x1DAED4
    case 0x1dacc8: { // code 17: the selected agent takes its best weapon (0x1EE3C0, range 0) and all IPA levels 0xFF
      const ped = selected(); // [WF] MAIN 0x1DACC8..0x1DACDE (EDX = player record)
      const ax = pickWeapon1EE3C0(new PedMem(m.level), pickCtx(m, ctx), ped, 0); // [WF] MAIN 0x1DACDC..0x1DACE5; DD 0x1DD34B (0x1F1380)
      m.setU8(ped + 0x49, 0xff); // [WF] MAIN 0x1DACEA
      m.setU8(ped + 0x4d, 0xff); // [WF] MAIN 0x1DACEE
      m.setU8(ped + 0x51, 0xff); // [WF] MAIN 0x1DACF2
      m.setU16(ped + 0x44, ax); // [WF] MAIN 0x1DACF9
      return done(); // [WF] MAIN 0x1DACFD
    }
    case 0x1dad09: // code 49: group version of 17
      team((p) => { // [WF] MAIN 0x1DAD09..0x1DAD65; DD 0x1DD36F..0x1DD3D1
        if (!isAgent(p)) return; // [WF] MAIN 0x1DAD25..0x1DAD29
        const ax = pickWeapon1EE3C0(new PedMem(m.level), pickCtx(m, ctx), p, 0); // [WF] MAIN 0x1DAD2B..0x1DAD2E
        m.setU8(p + 0x49, 0xff); // [WF] MAIN 0x1DAD33
        m.setU8(p + 0x4d, 0xff); // [WF] MAIN 0x1DAD37
        m.setU8(p + 0x51, 0xff); // [WF] MAIN 0x1DAD3B
        m.setU16(p + 0x44, ax); // [WF] MAIN 0x1DAD42
      });
      return done(); // [WF] MAIN 0x1DAD5F JAE 0x1DAED4
    case 0x1dadb0: // code 54: group version of 22: agents holding an empty weapon (not dropping) switch to the best of that type
      team((p) => { // [WF] MAIN 0x1DADB0..0x1DAE2A; DD 0x1DD420..0x1DD497
        if (!isAgent(p)) return; // [WF] MAIN 0x1DADCE..0x1DADD2
        const wp = (m.g.x22013e + m.u16(p + 0x44)) >>> 0; // [WF] MAIN 0x1DADD4..0x1DADDA
        if (wp < m.g.x2296a0) return; // [WF] MAIN 0x1DADDC..0x1DADE1 (JB)
        if (m.i16(wp + 0x14) >= 0) return; // [WF] MAIN 0x1DADE3..0x1DADE8; DD 0x1DD452 CMP BX(0),[EAX+0x14]; JLE
        if (m.u8(p + 0x19) === 0xa) return; // [WF] MAIN 0x1DADEA..0x1DADEE
        m.setU16(p + 0x44, pick1EE5F0(m, p, 0, m.u8(wp + 0x19)) & 0xffff); // [WF] MAIN 0x1DADF0..0x1DAE04
      });
      return done(); // [WF] MAIN 0x1DAE24 JAE 0x1DAED4
    case 0x1dae2c: // codes 18, 50: the selected agent, unless firing, enters state 0x1F with +0x2A/+0x2C = words [ESI], [ESI+2]
    case 0x1dae7a: { // codes 19, 51: same with state 0x20
      const ped = selected(); // [WF] MAIN 0x1DAE2C..0x1DAE48 / 0x1DAE7A..0x1DAE96
      if (m.u8(ped + 0x0a) & 8) return done(); // [WF] MAIN 0x1DAE4D..0x1DAE51 / 0x1DAE9B..0x1DAE9F
      const st = target === 0x1dae2c ? 0x1f : 0x20;
      m.setU8(ped + 0x19, st); // [WF] MAIN 0x1DAE57 / 0x1DAEA1
      m.setU8(ped + 0x58, st); // [WF] MAIN 0x1DAE5B / 0x1DAEA5
      m.setU16(ped + 0x2a, w(X)); // [WF] MAIN 0x1DAE5F..0x1DAE62 / 0x1DAEA9..0x1DAEAC
      m.setU16(ped + 0x2c, w(Y)); // [WF] MAIN 0x1DAE66..0x1DAE6A / 0x1DAEB0..0x1DAEB4
      return done(); // [WF] MAIN 0x1DAE6E / 0x1DAEB8
    }
    case 0x1daec4: // codes 23, 55: rebuild this player's agents (issued by R+E+S held, 0x1E16D7; live: chord-c14)
      run1D8CB0(m, ctx, i, 2); // [WF] MAIN 0x1DAEC4..0x1DAED1: PUSH 2; PUSH slot (DI); CALL 0x1D8CB0; DD 0x1DD537..0x1DD541 (0x1DADC0)
      // DD (gated by JOLLY WOLLY [0x21DB59] at 0x1E4570): the local player's slot also gets 0x1E34D0 (= base 0x1E0670)
      if (dd && i === m.i16(m.g.x214b46)) run1E0670(m, ctx); // [WF] DD 0x1DD546..0x1DD558
      return done(); // [WF] MAIN 0x1DAED4; DD 0x1DD55D
    case 0x1d9a9f: // codes 1, 33: mission start/load (0x1D92E0, missionstart.js)
      throw new Unported(target, `order code ${code} (slot ${i}): mission load 0x1D92E0 runs through missionstart.js`);
    case 0xdd1dd569: // DD code 27 (0x1B: E+T held under JOLLY WOLLY, then a ground click; live: dd-jolly2-c14)
    case 0xdd1dd5e0: { // DD code 59 (group version)
      // The thing after the team (index b5 + 4) moves to (x, y, z): [WF] DD 0x1DD569..0x1DD591 / 0x1DD5E0..0x1DD608 (0x1DFE00)
      const after = (m.g.x220140 + PED_SIZE * (m.u8(player + 0xb5) + 4)) >>> 0;
      const tm = new TailMem(m.level); // placeRecord (0x1DFE00) works on the level block
      placeRecord(tm, after, m.i16(X), m.i16(Y), m.i16(Z));
      if (target === 0xdd1dd569) {
        // the selected agent follows it: [WF] DD 0x1DD599..0x1DD5CC
        placeRecord(tm, selected(), m.i16(after + 4), m.i16(after + 6), m.i16(after + 8));
      } else {
        // every team agent (+0x1D bit 2) to the tile corner of it plus a 2x2 spread; the spread index is
        // byte +0x124 of team record 0 for every agent (EDX stays 0): [WF] DD 0x1DD610..0x1DD6C6
        for (let p = teamFirst(); p >>> 0 < teamEnd(); p += PED_SIZE) {
          if (!isAgent(p)) continue; // [WF] DD 0x1DD62B
          const b = m.u8(player + 0x124); // [WF] DD 0x1DD657 / 0x1DD67C
          const y = s16((m.u16(after + 6) & 0xff00) + (((b - 1) & 1) << 7) + 0x40); // [WF] DD 0x1DD65D..0x1DD679
          const x = s16((m.u16(after + 4) & 0xff00) + (((b - 1) >> 1) << 7) + 0x40); // [WF] DD 0x1DD683..0x1DD69F
          placeRecord(tm, p, x, y, m.i16(after + 8)); // [WF] DD 0x1DD6A0..0x1DD6A2
        }
      }
      return done(); // [WF] DD 0x1DD5D4 / 0x1DD6CC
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
// Chest bomb body shared by codes 16 (0x1DA868..0x1DAA43) and 48 (0x1DAA9A..0x1DAC9B); DD 0x1DCEAA / 0x1DD0E4.
// Code 48 spawns the blast at an offset ((cos/sin [r0] * 160) >> 8, [WF] MAIN 0x1DAB1A..0x1DAB54, DD 0x1DD16A..0x1DD1A9);
// code 16 at the agent itself. DD's spawn 0x1F18F0 also stores word [0x21EE20] at +0x16 (DD 0x1F1937..0x1F193D).
function bomb(m, ctx, ped, lvl, offset) {
  const link = (ped - m.g.x22013e) & 0xffff; // [WF] MAIN 0x1DA868..0x1DA86F [ESP+0x10] / 0x1DAA9A..0x1DAAA1 [ESP]
  const radius = lvl << 8; // [WF] MAIN 0x1DA873..0x1DA87A [ESP+0x24] / 0x1DAAA4..0x1DAAAB [ESP+0x28]
  m.setU16(ped + 0x14, 0xfff6); // [WF] MAIN 0x1DA882 / 0x1DAAB3
  const count = 2 * lvl; // [WF] MAIN 0x1DA888..0x1DA88C [ESP+0x14] / 0x1DAAB9..0x1DAABD [ESP+0xC]
  const L = m.level, lin = (o) => (o ? o + L.address : 0);
  const scatter = () => { // [WF] MAIN 0x1DA8FE..0x1DA987 / 0x1DA99A..0x1DAA23 (0x1DAB5F..0x1DABE1 / 0x1DABF9..0x1DAC7D): random point within radius, 0x1D9420
    const z = m.i16(ped + 8); // MOVSX, pushed first
    const sn = m.i16(m.g.x20ed90 + 2 * random(L, 0xff)); // sine table
    const y = s16(m.i16(ped + 6) + ((Math.imul(sn, random(L, radius)) >> 8) | 0)); // IMUL; SAR 8; ADD; CWDE
    const cs = m.i16(m.g.x20eb90 + 2 * random(L, 0xff)); // cosine table
    const x = s16(m.i16(ped + 4) + ((Math.imul(random(L, radius), cs) >> 8) | 0));
    return lin(allocEffect(L, x, y, z));
  };
  for (let i = 0; i < count; i++) { // [WF] MAIN 0x1DA88A..0x1DA892 / 0x1DAA36..0x1DAA43 (0x1DAABB..0x1DAAC3 / 0x1DAC94..0x1DAC9B)
    sound(m, ctx, 0x16, 0x7f); // [WF] MAIN 0x1DA898..0x1DA89C 0x1EC810(0x16, 0x7F)
    const r0 = random(L, 0xff) & 0xff; // [WF] MAIN 0x1DA8A4..0x1DA8AE word [ESP+0x2C] (low byte pushed)
    const r9 = (random(L, 9) + 1) & 0xffff; // [WF] MAIN 0x1DA8C8..0x1DA8D7
    let x = m.i16(ped + 4), y = m.i16(ped + 6);
    if (offset) { // [WF] MAIN 0x1DAB1A..0x1DAB54: LEA*4; ADD; SHL 5; SAR 8 (no CWDE; spawn MOVSXes the words)
      y = (y + ((m.i16(m.g.x20ed90 + 2 * r0) * 160) >> 8)) | 0;
      x = (x + ((m.i16(m.g.x20eb90 + 2 * r0) * 160) >> 8)) | 0;
    }
    const s = spawnEffect(L, x, y, (m.i16(ped + 8) + 0x80) | 0, r0, 0, r9, link, 0x2c); // [WF] MAIN 0x1DA8C0..0x1DA8F6 / 0x1DAB57 0x1EE8E0
    if (m.build.id === "dd" && s) m.setU16(lin(s) + 0x16, m.u16(m.dg.d21ee20)); // [WF] DD 0x1F1937..0x1F193D
    let e = scatter(); // [WF] MAIN 0x1DA8FE..0x1DA987
    if (e) { m.setU8(e + 0x19, 0xa); m.setU16(e + 0x1c, link); } // [WF] MAIN 0x1DA98A..0x1DA996
    e = scatter(); // [WF] MAIN 0x1DA99A..0x1DAA23
    if (e) { m.setU8(e + 0x19, 7); m.setU16(e + 0x1c, link); } // [WF] MAIN 0x1DAA26..0x1DAA32
  }
}

// 0x1EE0A0(ped): number of things in the ped's carried list (+0x3A, next +0x1C); DD 0x1F1060 (same code).
function count1EE0A0(m, ped) {
  let n = 0; // [WF] MAIN 0x1EE0A8 XOR EDX,EDX
  for (let ax = m.u16(ped + 0x3a); ax !== 0; ax = m.u16(m.g.x22013e + ax + 0x1c)) { // [WF] MAIN 0x1EE0A4..0x1EE0C3
    if (++n > 0x10000) throw new Unported(0x1ee0af, "carried list does not terminate");
  }
  return n; // [WF] MAIN 0x1EE0C5 (EAX = count)
}

// Tile type under ped for codes 25/57: column ((y mod 0x6000) / 256) * 128 + (x & 0xFF00) / 256 of
// [0x209388] (MAPnn.DAT columns), byte z / 128 of that column ([WF] MAIN 0x1DA3BC..0x1DA418, 0x1DA46C..0x1DA4BE;
// DD 0x1DC9C1..0x1DCA1E with [0x20CBD8]). Divisions are signed and truncate (IDIV / SAR-SBB).
function tile1DA3BC(m, ctx, ped, at) {
  if (!ctx.mapFor) throw new Unported(at, "[0x209388] map columns not supplied (ctx.mapFor)");
  const map = ctx.mapFor(m.u16(m.g.x233e60)); // MAP id word of the level (as step.js runPeds)
  const row = Math.trunc((m.i16(ped + 6) % 0x6000) / 256); // [WF] MAIN 0x1DA3BC..0x1DA3D6 (IDIV 0x6000 remainder; SAR/SBB/SAR 8)
  const col = Math.trunc((m.i16(ped + 4) & 0xff00) / 256); // [WF] MAIN 0x1DA3D9..0x1DA3EF
  const layer = Math.trunc(m.i16(ped + 8) / 128); // [WF] MAIN 0x1DA403..0x1DA413 (SAR/SBB/SAR 7)
  return map.byte(map.columnPointer(((row << 7) + col) | 0, at) + layer, at); // [WF] MAIN 0x1DA3F2..0x1DA418 (dword [[0x209388] + 4*idx] + layer)
}
// Codes 25/57: state 7 (leave the vehicle), +0xA bit 3 cleared ([WF] MAIN 0x1DA421..0x1DA42F / 0x1DA4C3..0x1DA4D1).
function leaveVehicle(m, ped) {
  m.setU8(ped + 0x19, 7);
  m.setU8(ped + 0x58, 7);
  m.setU8(ped + 0x0a, m.u8(ped + 0x0a) & 0xf7);
}
// Codes 15/47: state 0x1C, +0x42 = -1 ([WF] MAIN 0x1DA777..0x1DA77F / 0x1DA7C3..0x1DA7CB).
function enter1C(m, ped) {
  m.setU8(ped + 0x19, 0x1c);
  m.setU8(ped + 0x58, 0x1c);
  m.setU16(ped + 0x42, 0xffff);
}
// 0x1EE3C0 reads only its jump table and the build (peds.js); ctx.peds.data is set by the ped update, which runs later.
const pickCtx = (m, ctx) => ({ tables: ctx.peds.tables, data: { build: m.build } });

// DD 0x1DC60F..0x1DC7E2, code 40 of the DD order handler (group fire): as code 8 per agent. The first agent
// holding weapon type 2 (EDI once-flag) sets the player's money to the order record's dword +0x15, then pays
// 50000 and calls DD 0x1D4250(x, y, z) (not ported), or shows panel message 2 (local player) when short.
// Followers fire only when the leader's +0x24 == 0.
function code40dd(m, ctx, i, player, esi, X, Y, Z, done, teamFirst, teamEnd) {
  const local = () => i === m.i16(m.g.x214b46); // [WF] DD 0x1DC657..0x1DC667 / 0x1DC794..0x1DC7AE
  let once = 0; // [WF] DD 0x1DC62E EDI
  let link = (teamFirst() - m.g.x22013e) | 0; // [WF] DD 0x1DC625..0x1DC630 [ESP+0x1C]
  const aimAt = (p) => aim1E5EF0(m, ctx, p, s16(m.u16(X)), s16(m.u16(Y)), s16(m.u16(Z)));
  for (let p = teamFirst(); p >>> 0 < teamEnd(); p += PED_SIZE, link += PED_SIZE) { // [WF] DD 0x1DC715..0x1DC73C
    if ((can1D9920(m, ctx, p, teamEnd()) & 0xffff) && m.u16(p + 0x44) !== 0) { // [WF] DD 0x1DC742..0x1DC759 (EAX = loop end pointer)
      const wp = (m.g.x22013e + m.u16(p + 0x44)) >>> 0; // [WF] DD 0x1DC75F..0x1DC765
      if (m.u8(wp + 0x19) === 2 && once === 0) { // [WF] DD 0x1DC764..0x1DC776
        const money = u32(m, esi + 0x15); // [WF] DD 0x1DC77C..0x1DC783: player dword = order record dword +0x15
        setU32(m, player, money);
        if (money < 50000) { // [WF] DD 0x1DC785..0x1DC78A (JB)
          if (local()) { once = 1; m.setU16(m.dg.d20cbaa, 2); m.setU16(m.dg.d20cba8, 0x32); } // [WF] DD 0x1DC669..0x1DC67F
        } else {
          setU32(m, player, money - 50000); // [WF] DD 0x1DC790..0x1DC7AA
          if (local()) m.setU16(m.dg.d20cbaa, 1); // [WF] DD 0x1DC7C8
          unportedDD(0x1d4250, "DD-only call 0x1D4250(x, y, z) (weapon type 2, 50000), group fire"); // [WF] DD 0x1DC7CF / 0x1DC648
        }
      } else if (isAgentDD(m, p) && m.i16(wp + 0x14) >= 0 && (can1D9920(m, ctx, p, wp) & 0xffff)) { // [WF] DD 0x1DC688..0x1DC6A1 (EAX = weapon record)
        aimAt(p); // [WF] DD 0x1DC6A3..0x1DC6B3 (0x1E8D40)
      }
    }
    if ((m.u16(p + 0x1c) & 0x1002) === 2 && m.u16(p + 0x24) === 0) { // [WF] DD 0x1DC6BB..0x1DC6CF
      for (let f = m.g.x220140; f >>> 0 < u32(m, m.g.x214b10); f += PED_SIZE) { // [WF] DD 0x1DC6D1..0x1DC713
        if ((link & 0xffff) === m.u16(f + 0x20)) aimAt(f); // [WF] DD 0x1DC6E6..0x1DC700
      }
    }
  }
  return done(); // [WF] DD 0x1DC73C JAE 0x1DD6CC
}
const isAgentDD = (m, p) => (m.u8(p + 0x1d) & 4) !== 0; // [WF] DD 0x1DC688 TEST byte [EBP+0x1D],4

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
  // DD 0x1F15A0 (table 0x1F1550): type 2 ranks 0 with range limit 0 (TEST DI,DI; CMP range,0; hit sets EDI = 0,
  // DD 0x1F15EF..0x1F1605), and types 13..15 need the same ammo threshold as 17..19 (DD 0x1F184C..0x1F1892).
  const dd = m.build.id === "dd";
  let edi = 1, esi = 0, ecx = 0; // [WF] MAIN 0x1EE5FB..0x1EE606
  let ax = m.u16(ped + 0x3a); // [WF] MAIN 0x1EE600
  while (ax !== 0) { // [WF] MAIN 0x1EE608 / 0x1EE611 TEST AX,AX
    const ebx = m.g.x22013e + ax; // [WF] MAIN 0x1EE61A..0x1EE61F
    const type = m.u8(ebx + 0x19); // [WF] MAIN 0x1EE625
    const t = (type - 1) & 0xff; // [WF] MAIN 0x1EE628 DEC AL
    if (t <= 0x12) { // [WF] MAIN 0x1EE62A..0x1EE62C JA 0x1EE8A0
      const r = dd && type === 2 ? [0, 0] : RANKED[type]; // [WF] DD 0x1F15EF..0x1F1605
      if (r) {
        // [WF] MAIN e.g. 0x1EE63F..0x1EE65A: CMP DI,rank JA; CMP [EBX+0x14],0 JL; CMP word range,limit JA
        if (edi <= r[0] && m.i16(ebx + 0x14) >= 0 && (range & 0xffff) <= r[1]) {
          edi = r[0];
          esi = ebx;
        }
        // [WF] MAIN e.g. 0x1EE65C..0x1EE674: type == wanted and +0x14 > -1 -> ECX = EBX
        if ((wanted & 0xff) === type && m.i16(ebx + 0x14) > -1) ecx = ebx;
      } else if (type === 1 || type === 11 || (!dd && (type === 13 || type === 14 || type === 15))) {
        if ((wanted & 0xff) === type) ecx = ebx; // [WF] MAIN 0x1EE83C..0x1EE845 / 0x1EE895..0x1EE89E
      } else if (type === 17 || type === 18 || type === 19 || (dd && (type === 13 || type === 14 || type === 15))) { // DD 0x1F17FF / 0x1F184C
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
