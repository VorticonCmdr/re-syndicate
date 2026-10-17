import { run1E0310, run1E30E0net } from "./passhead.js";
// MAIN 0x1C4610: mission objective check, called at 0x1C4296 right after
// the pacer returns at the sync point. Drafted by a subagent from disassembly
// ([WF]). Objective records: 8 x 14 bytes at 0x233E6A (level block):
//   +0 dword done flag, +4 word kind (switch 0x1C4580, 17 entries),
//   +6 word thing link (record - 0x22013E), +8/+0xA words x/y (kind 16).
// Unported branches throw: the network paths, and the pause / won-lost key
// spins when no key input is supplied (environment input, ctx.isrWait).
import { dist1CB540 } from "./peds.js";

// THING = g.x22013e
// PEDS = g.x220140
const PED_SIZE = 0x5c;
// REC = g.x233e6a

class Unported extends Error {
  constructor(address, what = "") {
    super(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
    this.address = address;
  }
}
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const s16 = (v) => (v << 16) >> 16;
const s8 = (v) => (v << 24) >> 24;
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);

// First agent / end of the agent range of player [0x214B46]
// (byte [0x2124CC + 0x417p + 0xB5] = [0x212581 + 0x417p]), e.g. 0x1C4823..0x1C486C.
function agentRange(m) {
  const p = m.i16(m.g.x214b46); // MOVSX EDX, word [0x214B46]
  // BUILD: stride
  const first = m.u8(((m.g.x2124cc + 0xb5) + m.build.player.stride * p) >>> 0);
  return [m.g.x220140 + PED_SIZE * first, m.g.x220140 + PED_SIZE * (first + 4)];
}
const inAgents = (m, a) => {
  const [lo, hi] = agentRange(m);
  return a >>> 0 >= lo && a >>> 0 < hi; // JC / JNC unsigned
};

export function run1C4610(m, ctx) {
  // [WF] MAIN 0x1C461B..0x1C4675 / DD 0x1C5EA7..0x1C5F0E: pause on the P key ([0x2122CD], scancode 0x19).
  // DD skips it while the network flag [0x214B75] is set (DD 0x1C5EB4..0x1C5EBB).
  if (m.u8(m.g.x2122cd) !== 0 && !(m.build.id === "dd" && m.u8(m.g.x214b75) !== 0)) pause1C4624(m, ctx);
  // DD 0x1C5EA0: the single-player path (0x1C6078..) matches this one but for strides and register
  // allocation ([WF] static diff); the [0x214B75] path 0x1C5F2E..0x1C6077 is new and not ported.
  if (m.build.id === "dd" && m.u8(m.g.x214b75) !== 0) return netCheckDD(m, ctx);
  if (m.u8(m.g.x214b75) !== 0) { // [WF] MAIN 0x1C467A
    if (m.i16(m.g.x214b3c) <= 1) // [WF] MAIN 0x1C4683..0x1C468B (JG signed -> exit)
      // BUILD: stride
      m.setU8((m.g.x214604 + 0xd) + 14 * m.i16(m.g.x214b46), 2); // [WF] MAIN 0x1C4691..0x1C46A1
    return; // [WF] MAIN 0x1C46A9 -> 0x1C4E3F
  }
  if (m.u8(m.g.x214b2c) & 6) return end1C4DCE(m, ctx); // [WF] MAIN 0x1C46AE..0x1C46B5 (drafts/ai2)
  if (m.u8(m.g.x2122b5) !== 0) { // [WF] MAIN 0x1C46BB
    const v = m.u8(m.g.x214b2c) | 8; // [WF] MAIN 0x1C46C4..0x1C46CF
    m.setU8(m.g.x214b2c, v & 0xfe); // [WF] MAIN 0x1C46D5..0x1C46D8
    return;
  }
  // [WF] MAIN 0x1C46E6..0x1C4770: over the player's 4 agents, SI counts +0x1D & 4, DI counts +0xB & 1
  let si = 0, di = 0;
  {
    const [lo, hi] = agentRange(m);
    for (let p = lo; p >>> 0 < hi; p += PED_SIZE) {
      if (m.u8(p + 0x1d) & 4) si++; // [WF] MAIN 0x1C4729..0x1C472F
      if (m.u8(p + 0x0b) & 1) di++; // [WF] MAIN 0x1C4730..0x1C4736
    }
  }
  if ((di & 0xffff) === (si & 0xffff)) return lose1C44F0(m, ctx); // [WF] MAIN 0x1C476D..0x1C477E (drafts/ai2: every local agent dead)
  let ebp = 0; // [WF] MAIN 0x1C4781
  for (let k = 0; k < 8; k++) { // [WF] MAIN 0x1C4783..0x1C4D82 ([ESP] = k, [ESP+4] = 14k)
    const r = m.g.x233e6a + 14 * k;
    const kind = m.u16(r + 4); // [WF] MAIN 0x1C478E / 0x1C47A2
    if (kind > 0x10) continue; // [WF] MAIN 0x1C4796 JA 0x1C4D6D
    const thing = () => m.g.x22013e + m.u16(r + 6); // [WF] e.g. 0x1C4894..0x1C489B
    let toD68 = false;
    switch (kind) {
      case 0: // [WF] MAIN 0x1C47B1
        setU32(m, r, 1);
        break;
      case 1: { // [WF] MAIN 0x1C47C0..0x1C4880
        const t = thing();
        setU32(m, r, 0); // [WF] MAIN 0x1C47D3
        m.setU8(t + 0x1c, m.u8(t + 0x1c) | 0x20); // [WF] MAIN 0x1C47D9..0x1C47E2
        if (m.u8(t + 0x0b) & 1) lose1C44F0(m, ctx); // [WF] MAIN 0x1C47E5..0x1C47EA (drafts/ai2)
        const ax = m.u16(t + 0x20); // [WF] MAIN 0x1C47EF
        if (ax === 0) break;
        let b = m.g.x22013e + ax; // [WF] MAIN 0x1C47FC..0x1C4805
        const dx = m.u16(b + 0x20); // [WF] MAIN 0x1C480B
        if (dx !== 0) b = m.g.x22013e + dx; // [WF] MAIN 0x1C4814..0x1C481D
        if (inAgents(m, b)) setU32(m, r, 1); // [WF] MAIN 0x1C4823..0x1C4876
        break;
      }
      case 2: case 14: // [WF] MAIN 0x1C4885..0x1C48B4 / 0x1C4AC0..0x1C4AF3
        if (u32(m, r) !== 0) break;
        if (m.u8(thing() + 0x0b) & 1) setU32(m, r, 1);
        toD68 = true;
        break;
      case 3: // [WF] MAIN 0x1C48B9..0x1C48E3
        if (u32(m, r) !== 0) break;
        if (m.u8(thing() + 0x0b) & 1) lose1C44F0(m, ctx); // [WF] MAIN 0x1C48D8..0x1C48DE (drafts/ai2)
        toD68 = true;
        break;
      case 5: { // [WF] MAIN 0x1C48E8..0x1C4991
        setU32(m, r, 0); // [WF] MAIN 0x1C48EC
        const s = m.u16(thing() + 0x20); // [WF] MAIN 0x1C4904
        if (s === 0) break;
        let d = m.g.x22013e + s; // [WF] MAIN 0x1C4911..0x1C4916
        const v = m.u16(d + 0x20); // [WF] MAIN 0x1C491C
        if (v !== 0) d = m.g.x22013e + v; // [WF] MAIN 0x1C4925..0x1C492E
        if (inAgents(m, d)) setU32(m, r, 1); // [WF] MAIN 0x1C4934..0x1C4987
        break;
      }
      case 10: { // [WF] MAIN 0x1C4996..0x1C49EA: done when no ped from 0x220420 on is (+0x18 == 1, +0x1C & 4, !(+0xB & 1))
        if (u32(m, r) !== 0) break;
        let a = m.g.x220420;
        const end = u32(m, m.g.x214b10);
        if (a >>> 0 < end) {
          for (; a >>> 0 < end; a += PED_SIZE) {
            if (m.u8(a + 0x18) === 1 && (m.u8(a + 0x1c) & 4) && !(m.u8(a + 0x0b) & 1)) break; // [WF] MAIN 0x1C49B6..0x1C49C7
          }
        }
        if (a >>> 0 === u32(m, m.g.x214b10)) setU32(m, r, 1); // [WF] MAIN 0x1C49D0..0x1C49E0
        toD68 = true;
        break;
      }
      case 11: { // [WF] MAIN 0x1C49EF..0x1C4ABB
        if (u32(m, r) !== 0) break;
        let count = 0;
        for (let b = m.g.x220420; b >>> 0 < u32(m, m.g.x214b10); b += PED_SIZE) { // [WF] MAIN 0x1C4A09 JNA / 0x1C4A9D JC
          if (m.u8(b + 0x18) !== 1 || !(m.u8(b + 0x1d) & 0x10)) continue; // [WF] MAIN 0x1C4A11..0x1C4A23
          let led = 0;
          const e = m.g.x22013e + m.u16(b + 0x20); // [WF] MAIN 0x1C4A2B..0x1C4A2F
          if (e >>> 0 >= m.g.x220140 && inAgents(m, e)) led = 1; // [WF] MAIN 0x1C4A35..0x1C4A84
          if (!(m.u8(b + 0x0b) & 1) && !led) count++; // [WF] MAIN 0x1C4A89..0x1C4A93
        }
        if (count === 0) setU32(m, r, 1); // [WF] MAIN 0x1C4AA5..0x1C4AB1
        toD68 = true;
        break;
      }
      case 15: { // [WF] MAIN 0x1C4AF8..0x1C4B90
        if (u32(m, r) !== 0) break;
        const t = thing();
        const cx = m.u16(t + 0x1c); // [WF] MAIN 0x1C4B18
        if (cx !== 0 && inAgents(m, m.g.x22013e + cx)) setU32(m, r, 1); // [WF] MAIN 0x1C4B21..0x1C4B77
        if (m.u8(t + 0x0b) & 1) lose1C44F0(m, ctx); // [WF] MAIN 0x1C4B81..0x1C4B8B (drafts/ai2)
        toD68 = true;
        break;
      }
      case 16: { // [WF] MAIN 0x1C4B95..0x1C4D68 (drafts/missions): every live agent and every earlier kind-1/5 target within 0x300 of (+8, +0xA)
        toD68 = true; // [WF] MAIN 0x1C4D68 (all paths)
        if (ebp !== 0) break; // [WF] MAIN 0x1C4B95..0x1C4B97
        if (!ctx?.exe) throw new Unported(0x1c4c05, "0x1C4610 kind 16 needs ctx.exe (0x1CB540 seed table)");
        const near = (t) => (dist1CB540(ctx.exe, s16(m.u16(t + 4) - m.u16(r + 8)), s16(m.u16(t + 6) - m.u16(r + 0xa))) & 0xffff) <= 0x300; // [WF] MAIN 0x1C4BE9..0x1C4C11 (CMP AX,0x300 JA)
        let e = 0, ebx = agentRange(m)[0]; // [WF] MAIN 0x1C4B9D..0x1C4BD4
        for (; ebx >>> 0 < agentRange(m)[1]; ebx += PED_SIZE) { // [WF] MAIN 0x1C4C13..0x1C4C4E (JC, end re-read)
          if (!(m.u8(ebx + 0x1d) & 4) || m.u8(ebx + 0x0b) & 1) continue; // [WF] MAIN 0x1C4BDD..0x1C4BE7
          if (!near(ebx)) break; // [WF] MAIN 0x1C4C11
        }
        if (ebx >>> 0 === agentRange(m)[1]) e = 1; // [WF] MAIN 0x1C4C50..0x1C4C8A
        for (let j = 0; j < k; j++) { // [WF] MAIN 0x1C4C8F..0x1C4D4E
          const q = m.g.x233e6a + 14 * j, kj = m.u16(q + 4); // [WF] MAIN 0x1C4CAB
          if (kj > 0x10) continue; // [WF] MAIN 0x1C4CB2..0x1C4CB6
          const tgt = ctx.exe.u16(0x1c45c4 + 4 * kj) + ctx.exe.u16(0x1c45c6 + 4 * kj) * 0x10000; // [WF] MAIN 0x1C4CC1 table 0x1C45C4
          if (tgt === 0x1c4d45) continue;
          const t = m.g.x22013e + m.u16(q + 6); // [WF] MAIN 0x1C4CC9..0x1C4CD2 / 0x1C4D09..0x1C4D12
          if (tgt === 0x1c4cc9) { if (m.u8(t + 0x0b) & 1) continue; } // [WF] MAIN 0x1C4CD7..0x1C4CDB (kind 1 only)
          else if (tgt !== 0x1c4d09) throw new Unported(tgt, "0x1C45C4 jump target");
          if (!near(t)) e = 0; // [WF] MAIN 0x1C4CDD..0x1C4D43
        }
        e++; // [WF] MAIN 0x1C4D54
        if (e === 2) setU32(m, r, 1); // [WF] MAIN 0x1C4D55..0x1C4D5E
        break;
      }
      default: // kinds 4, 6, 7, 8, 9, 12, 13 -> 0x1C4D6D
        break;
    }
    if (toD68) ebp = 1; // [WF] MAIN 0x1C4D68 (read only by kind 16)
  }
  // [WF] MAIN 0x1C4D88..0x1C4DA1: any record whose done dword != 1
  let open = 0;
  for (let k = 0; k < 8; k++) if (u32(m, m.g.x233e6a + 14 * k) !== 1) open = 1;
  if (open && (m.u8(m.g.x2122e2) === 0 || m.u8(m.g.x214b78) === 0)) return; // [WF] MAIN 0x1C4DA3..0x1C4DBB -> 0x1C4E3F
  return win1C4540(m, ctx); // [STATIC] MAIN 0x1C4DC1 -> 0x1C4540 (objectives complete)
}

// 0x1C4624..0x1C4675: pause. 0x1EF9C0 / 0x1EC8C0 pause the music sequence and the digital
// samples through the AIL driver: no data-region writes ([WF] MAIN 0x1EF9C0..0x1EF9F8 and
// 0x1EC8C0..0x1EC8E3 test [0x214B79]/[0x214B7D]/[0x20FC1C] and [0x214B7A]/[0x2093AF], then call
// the driver thunks 0x1F04AB / 0x1F0401); 0x1EFA00 / 0x1EC8F0 resume them (0x1F04B5 / 0x1F040B).
// In between the loop spins on the ISR's key byte: P released (EBX 1 -> 2), pressed again
// (2 -> 3), released (3: leave). The ISR stores arriving during the spin come from
// ctx.isrWait() (one event per call, false when the host has none: the spin cannot end
// without input, as 0x1C4E28). DD 0x1C5EBD..0x1C5F0E: the same with 0x1F29A0 / 0x1EF870 /
// 0x1F29E0 / 0x1EF8A0 (same gates through g).
function pause1C4624(m, ctx) {
  const ail = ctx?.ail ?? {};
  const music = () => m.u8(m.g.x214b79) !== 0 && m.u8(m.g.x214b7d) !== 0 && s8(m.u8(m.g.x20fc1c)) >= 0; // [WF] MAIN 0x1EF9C1..0x1EF9DB
  const samples = () => m.u8(m.g.x214b7a) !== 0 && m.u8(m.g.x2093af) !== 0; // [WF] MAIN 0x1EC8C1..0x1EC8D1
  if (music()) ail.pauseSequence?.(s8(m.u8(m.g.x20fc1c))); // [WF] MAIN 0x1C4624 -> 0x1EF9C0
  if (samples()) ail.pauseSamples?.(); // [WF] MAIN 0x1C4629 -> 0x1EC8C0
  let ebx = 1; // [WF] MAIN 0x1C462E
  for (;;) { // [WF] MAIN 0x1C4645..0x1C466E (AL = 0)
    if (m.u8(m.g.x2122cd) === 0 && ebx === 1) ebx = 2; // [WF] MAIN 0x1C4645..0x1C4652
    if (m.u8(m.g.x2122cd) !== 0 && ebx === 2) ebx = 3; // [WF] MAIN 0x1C4654..0x1C4661
    if (m.u8(m.g.x2122cd) === 0 && ebx === 3) break; // [WF] MAIN 0x1C4663..0x1C466E
    if (!ctx?.isrWait?.()) throw new Unported(0x1c4624, "0x1C4610 pause: spins until P is released, pressed and released; no key event supplied");
  }
  if (music()) ail.resumeSequence?.(s8(m.u8(m.g.x20fc1c))); // [WF] MAIN 0x1C4670 -> 0x1EFA00
  if (samples()) ail.resumeSamples?.(); // [WF] MAIN 0x1C4675 -> 0x1EC8F0
}

// ---------------------------------------------------------------- drafts/ai2
// 0x1EC810(id, volume): sound queue 0x215C1C + 2*id (as panel.js).
function sound1EC810(m, ctx, id, vol) {
  if (!ctx?.sounds) throw new Unported(0x1ec826, "SOUND-0.TAB not supplied (ctx.sounds)");
  if (!ctx.sounds[id * 32 + 0x1e]) return; // [WF] MAIN 0x1EC826
  const a = m.g.x215c1c + id * 2;
  if (m.u8(a) && !(vol > m.u8(a + 1))) return; // [WF] MAIN 0x1EC82F..0x1EC83E (JBE)
  m.setU8(a + 1, vol & 0xff); // [WF] MAIN 0x1EC842 / 0x1EC852
  m.setU8(a, 1); // [WF] MAIN 0x1EC848 / 0x1EC858
}
// 0x1C44F0: mission lost (once): [0x214B2C] |= 4, end timer/music gate, sound 0x18.
function lose1C44F0(m, ctx) {
  const ah = m.u8(m.g.x214b2c); // [WF] MAIN 0x1C44F0
  if (ah & 6) return; // [WF] MAIN 0x1C44F6..0x1C44F9
  m.setU16(m.g.x20935c, 0x10); // [WF] MAIN 0x1C44FB
  m.setU8(m.g.x214b2c, ah | 4); // [WF] MAIN 0x1C4504..0x1C450B
  // The ISR can advance [0x214B08] during the pass, so the value read here is an environment
  // input (ctx.tickAt); [PROVEN] c18 pass 133: read 169 while the next sync point held 170.
  setU32(m, m.g.x21037c, ctx?.tickAt?.(0x1c4513) ?? u32(m, m.g.x214b08)); // [WF] MAIN 0x1C4513..0x1C451D
  setU32(m, m.g.x210384, 1); // [WF] MAIN 0x1C4518 / 0x1C4522
  sound1EC810(m, ctx, 0x18, 0x7f); // [WF] MAIN 0x1C4509..0x1C4528
}
// 0x1C4540: mission won (once): panel lines (0x1E0310), [0x214B2C] |= 2, end timer/music gate, sound 0x17.
// The counterpart of 0x1C44F0 ([STATIC] MAIN 0x1C4540..0x1C457F).
// DD: the single-player objective check calls 0x1C5DA0 (DD 0x1C66CA, the counterpart of base
// 0x1C4DC1), which makes base's writes: 0x1E30E0, [0x20CBAC] = 0x10, [0x21B494] |= 2, the tick copy,
// sound 0x17 (0x1EF7A0 = base 0x1EC810), [0x218BF0] = 1 ([WF] DD 0x1C5DA0..0x1C5DDF). 0x1E30E0 with
// the network flag clear (DD 0x1E3118..0x1E3148) is base 0x1E0310 (tables 0x20BCD4/0x20BCE0 =
// g.x208498/x2084a4); its network branch uses other tables. (DD 0x1C5DE0, the silent variant without
// the sound and the [0x20CBAC] store, is called only from the network block at 0x1C5FD7.)
// DD 0x1C5F2E..0x1C6077: the objective check of a network game ([0x214B75] set). Instead of ending
// the loop it sets the local player's order code to 2 (leave, executed through the exchange) when
// ESC is down, or once the lost mission's song/timer ran out, or after SPACE/ESC at the end; it
// does not run the objective table. [STATIC] DD addresses; live: game/traces/mp2-* (ledger).
function netCheckDD(m, ctx) {
  const O = m.build.order, me = m.i16(m.g.x214b46);
  const myCode = (m.g.x214604 + O.code + O.stride * me) >>> 0; // [STATIC] DD 0x1C5F46..0x1C5F56 (0x21DA6C + 25 me)
  const elapsed = (u32(m, m.g.x214b08) - u32(m, m.g.x21037c)) >>> 0; // [STATIC] DD 0x1C5F13..0x1C5F24
  const bl = m.u8(m.g.x214b2c); // [STATIC] DD 0x1C5F2E
  if (!(bl & 6)) { // [STATIC] DD 0x1C5F34..0x1C5F37
    if (m.u8(m.g.x2122b5) !== 0) { m.setU8(myCode, 2); return; } // [STATIC] DD 0x1C5F3D..0x1C5F5E (ESC)
    const pr = m.g.x2124cc + m.build.player.stride * me; // [STATIC] DD 0x1C5F63..0x1C5F70 (+0xB5 first agent)
    const first = m.g.x220140 + PED_SIZE * m.u8(pr + 0xb5);
    let dead = 0;
    for (let p = first; p >>> 0 < (m.g.x220140 + PED_SIZE * (m.u8(pr + 0xb5) + 4)) >>> 0; p += PED_SIZE) // [STATIC] DD 0x1C5F8C..0x1C5FBD
      if (m.u8(p + 0xb) & 1) dead++;
    if ((dead & 0xffff) === 4) lose1C44F0(m, ctx); // [STATIC] DD 0x1C5FBF..0x1C5FC5 (0x1C5D50 = base 0x1C44F0)
    if (m.u8(m.g.x214b28) !== 0) won1C5DE0(m, ctx); // [STATIC] DD 0x1C5FCA..0x1C5FD7
    return;
  }
  if (bl & 4) { // [STATIC] DD 0x1C5FE4..0x1C6014: lost: leave after the song (or 0x240 ticks without music)
    const over = m.u8(m.g.x214b79) === 0 ? elapsed > 0x240 : u32(m, m.g.x210384) === 0;
    if (over) m.setU8(myCode, 2);
  }
  const bh = m.u8(m.g.x214b2c); // [STATIC] DD 0x1C601C
  if (!(bh & 2) && !(bh & 4)) return; // [STATIC] DD 0x1C6022..0x1C602A
  if (m.u8(m.g.x2122ed) === 0 && m.u8(m.g.x2122b5) === 0) return; // [STATIC] DD 0x1C6030..0x1C6040
  while (m.u8(m.g.x2122ed) === 1 || m.u8(m.g.x2122b5) === 1) // [STATIC] DD 0x1C6046..0x1C6056 (spin until released)
    if (!ctx?.isrWait?.()) throw new Unported(0x1c6048, "network objective check spins until SPACE/ESC are released; no key event supplied");
  m.setU8(myCode, 2); // [STATIC] DD 0x1C6058..0x1C6068
}
// DD 0x1C5DE0: network mission won (called only from the network check). Once ([0x214B2C] & 6
// clear): the network panel lines (0x1E30E0 with [0x214B75] set), [0x214B2C] |= 2, the tick copy
// [0x21037C] = [0x214B08] (in-pass read, as 0x1C4560) and [0x210384] = 1; no sound and no
// [0x20935C] store, unlike 0x1C5DA0. [STATIC] DD 0x1C5DE0..0x1C5E0A
function won1C5DE0(m, ctx) {
  if (m.u8(m.g.x214b2c) & 6) return; // [STATIC] DD 0x1C5DE0..0x1C5DE7
  run1E30E0net(m); // [STATIC] DD 0x1C5DE9
  m.setU8(m.g.x214b2c, m.u8(m.g.x214b2c) | 2); // [STATIC] DD 0x1C5DEE
  setU32(m, m.g.x21037c, ctx?.tickAt?.(0x1c4560) ?? u32(m, m.g.x214b08)); // [STATIC] DD 0x1C5DF5..0x1C5DFF
  setU32(m, m.g.x210384, 1); // [STATIC] DD 0x1C5DFA / 0x1C5E04
}
function win1C4540(m, ctx) {
  if (m.u8(m.g.x214b2c) & 6) return; // [STATIC] MAIN 0x1C4540..0x1C4547; [WF] DD 0x1C5DA0..0x1C5DA7
  if (m.build.id === "dd" && m.u8(m.g.x214b75) !== 0) throw new Unported(0x1e30eb, "DD mission won with the network flag (0x1E30E0 network texts)"); // [WF] DD 0x1E30E2..0x1E30E9
  run1E0310(m); // [STATIC] MAIN 0x1C4549
  m.setU16(m.g.x20935c, 0x10); // [STATIC] MAIN 0x1C454E
  m.setU8(m.g.x214b2c, m.u8(m.g.x214b2c) | 2); // [STATIC] MAIN 0x1C4557
  setU32(m, m.g.x21037c, ctx?.tickAt?.(0x1c4560) ?? u32(m, m.g.x214b08)); // [STATIC] MAIN 0x1C4560..0x1C4567 (in-pass tick read, as 0x1C4513)
  sound1EC810(m, ctx, 0x17, 0x7f); // [STATIC] MAIN 0x1C455E..0x1C456C
  setU32(m, m.g.x210384, 1); // [STATIC] MAIN 0x1C4571..0x1C4579
}
// 0x1C4DCE: [0x214B2C] & 6 (mission over). Lost (& 4): clear bit 0 (leave the loop) once the
// song has ended ([0x210384] == 0, written by 0x1C4040) or, with music off ([0x214B79] == 0),
// 0x240 ticks after 0x1C44F0. Won or lost (bits 2/4) with SPACE [0x2122ED] or ESC [0x2122B5]
// down: spin until the keyboard ISR clears both, then clear bit 0 (leave the loop). The ISR
// stores arriving during the spin come from ctx.isrWait() (one event per call, false when the
// host has none: the spin cannot end without input).
function end1C4DCE(m, ctx) {
  const al = m.u8(m.g.x214b2c); // [WF] MAIN 0x1C46AE
  if (al & 4) { // [WF] MAIN 0x1C4DCE..0x1C4DD0
    const dl = al & 0xfe; // [WF] MAIN 0x1C4DD2..0x1C4DDA
    if (m.u8(m.g.x214b79) === 0) { // [WF] MAIN 0x1C4DD4..0x1C4DDF
      if (((u32(m, m.g.x214b08) - u32(m, m.g.x21037c)) >>> 0) > 0x240) m.setU8(m.g.x214b2c, dl); // [WF] MAIN 0x1C4DE1..0x1C4DFE (JBE unsigned)
    } else if (u32(m, m.g.x210384) === 0) m.setU8(m.g.x214b2c, dl); // [WF] MAIN 0x1C4DF5..0x1C4DFE
  }
  const bl = m.u8(m.g.x214b2c); // [WF] MAIN 0x1C4E04
  if (!(bl & 2) && !(bl & 4)) return; // [WF] MAIN 0x1C4E0A..0x1C4E12
  if (m.u8(m.g.x2122ed) === 0 && m.u8(m.g.x2122b5) === 0) return; // [WF] MAIN 0x1C4E14..0x1C4E24
  while (m.u8(m.g.x2122ed) === 1 || m.u8(m.g.x2122b5) === 1) // [WF] MAIN 0x1C4E26..0x1C4E36 (AL = 1, CMP / JE spin)
    if (!ctx?.isrWait?.()) throw new Unported(0x1c4e28, "0x1C4610 spins until SPACE/ESC are released; no key event supplied");
  m.setU8(m.g.x214b2c, m.u8(m.g.x214b2c) & 0xfe); // [WF] MAIN 0x1C4E38
}
