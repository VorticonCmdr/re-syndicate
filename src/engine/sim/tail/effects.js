// Drafted by a subagent from disassembly ([WF] tags); integrated by the main
// session and checked by tools/replay-world.js (whole-region conformance). Skeleton of MAIN 0x1D2BB0, the effects update
// (3rd call of the world update 0x1DD280).
// Iterates the 256 effect records 0x22DEA0..0x22FCA0 (level offset 89,448,
// stride 0x1E, fixed end), skips +0x18 == 0, copies +4/+6/+8 to the scratch
// words [0x214B58]/[0x214B5A]/[0x214B5C], then dispatches on +0x19 (0..0x34,
// table 0x1D2AD8). The handlers write +0x0A, +0x10, +0x12, +0x14, +0x18, +0x19,
// and call 0x1DD2C0, 0x1DD2A0, 0x1C68B0, 0x1EC810, 0x1D2A60, 0x1DD410, 0x1C6180,
// 0x1C78A0. 23 direct RNG call sites (0x1D2CA6 random(7) and 0x1D2CCD
// random(10) in handler 0x1D2C20; others at 0x1D2E03, 0x1D2E1D, 0x1D2F25,
// 0x1D2F3F, 0x1D31A2, 0x1D31BE, 0x1D3220, 0x1D32A1, 0x1D3590, 0x1D36D1,
// 0x1D36EB, 0x1D370F, 0x1D3729, 0x1D37A6, 0x1D394B, 0x1D397C, 0x1D39F8,
// 0x1D3A29, 0x1D3A82, 0x1D3ABB, 0x1D3AEC), all inside state handlers, i.e.
// guarded by "some effect record has +0x18 != 0". Tail (anim set) uses the
// local [ESP+4] as si: [WF] MAIN 0x1d3b40..0x1d3b61.
// Ported: 32 of the 53 dispatch entries (those that need only advanceFrame,
// removeRecord and the anim tail). The other 21 (7, 8, 10, 11, 13, 14, 16, 29,
// 30, 33, 38, 39, 41, 42, 44..48, 50, 52) need map tiles ([0x209388],
// [0x214AF0]), 0x1C68B0, 0x1EC810, 0x1D2A60, 0x1DD410, 0x1DD360, 0x1DD3C0,
// 0x1C6180, 0x1C78A0, 0x1D9420 or the RNG, and raise Unported. States 29, 38,
// 41, 44 and 47 set a few fields and then FALL THROUGH into the next handler
// (0x1d305c->0x1d3064, 0x1d336b->0x1d3371, 0x1d34cd->0x1d34d0,
// 0x1d3566->0x1d3569, 0x1d3790->0x1d3793), so they are Unported as a whole.
// No effect is active in any idle mission-1 trace: none of this has run.
import { Unported } from "./mem.js";
import { advanceFrame, setAnim, removeRecord, placeRecord, isqrt } from "./anim.js";
import { atan203B09 } from "../peds.js";
import { s16 } from "./mem.js";
import { step1DD410, solid1C6180, hit1C78A0, random } from "./shot.js";
import { area1C68B0 } from "./area.js";
import { placeObject, allocEffect } from "../objects.js";

const T = 0x1d3b40, ADV = 0x1d2c15, REMOVE = 0x1d3b37;
// [WF] MAIN 0x1D2AD8 dispatch table (53 entries), decoded from the binary.
const TABLE = [T, ADV, ADV, ADV, ADV, ADV, ADV, 0x1d2c20, 0x1d2cec, REMOVE, 0x1d2d3d, 0x1d2de7, REMOVE,
  0x1d2e5f, 0x1d2efb, REMOVE, 0x1d2f81, 0x1d2fd9, REMOVE, T, T, T, T, T, T, T, T, T, T, 0x1d2ff3, 0x1d3064,
  0x1d34a3, 0x1d31f9, 0x1d320c, 0x1d32e8, T, T, T, 0x1d3308, 0x1d3371, 0x1d34a3, 0x1d34ba, 0x1d34d0, REMOVE,
  0x1d3559, 0x1d3569, 0x1d368e, 0x1d3784, 0x1d3793, REMOVE, 0x1d3809, REMOVE, 0x1d38bc];

export function updateEffects(m, ctx, stats = {}) {
  if (ctx.data.build.id === "dd") return updateEffectsDD(m, ctx, stats);
  for (let e = m.g.x22dea0; e < m.g.x22fca0; e += 0x1e) { // [WF] MAIN 0x1d2bb7..0x1d2bc2, 0x1d3b65..0x1d3b6e
    if (m.u8(e + 0x18) === 0) continue; // [WF] MAIN 0x1d2bc8
    ctx.globals.set("0x214B58", m.i16(e + 4)); // [WF] MAIN 0x1d2bd2..0x1d2bd8
    ctx.globals.set("0x214B5A", m.i16(e + 6)); // [WF] MAIN 0x1d2bde..0x1d2be6
    ctx.globals.set("0x214B5C", m.i16(e + 8)); // [WF] MAIN 0x1d2bec..0x1d2bf3
    let si = 0; // [WF] MAIN 0x1d2be2 [ESP+4] = 0
    const esiIn = (ctx.data.u32(ctx.data.g.x214b32) + 1) >>> 0; // [WF] MAIN 0x1D2C04..0x1D2C0C ESI = [0x214B32] + 1
    const state = m.u8(e + 0x19); // [WF] MAIN 0x1d2bf0
    stats[`fx.state${state}`] = (stats[`fx.state${state}`] ?? 0) + 1;
    const target = state > 0x34 ? T : TABLE[state]; // [WF] MAIN 0x1d2bf9 CMP DL,0x34; JA tail
    switch (target) {
      case T: break; // [WF] MAIN 0x1d3b40
      case ADV: advanceFrame(m, ctx, e); break; // [WF] MAIN 0x1d2c15
      case REMOVE: removeRecord(m, e); break; // [WF] MAIN 0x1d3b37
      case 0x1d2fd9: if (advanceFrame(m, ctx, e)) m.w8(e + 0x19, m.u8(e + 0x19) + 1); break; // [WF] MAIN 0x1d2fd9..0x1d2feb
      case 0x1d31f9: si = 0x17f; m.w8(e + 0x19, state + 1); break; // [WF] MAIN 0x1d31f9..0x1d3204
      case 0x1d32e8: if (advanceFrame(m, ctx, e)) removeRecord(m, e); break; // [WF] MAIN 0x1d32e8..0x1d32fb
      case 0x1d34a3: if (advanceFrame(m, ctx, e)) removeRecord(m, e); break; // [WF] MAIN 0x1d34a3..0x1d34b5 -> 0x1d3b37
      case 0x1d2ff3: si = bullet29(m, ctx, e, state, esiIn); break; // [WF] MAIN 0x1D2FF3..0x1D305C, falls into 0x1D3064
      case 0x1d3064: bullet30(m, ctx, e); break; // [WF] MAIN 0x1D3064..0x1D31F4
      case 0x1d2c20: fall7(m, ctx, e, false); si = 0xf3; burn8(m, ctx, e); break; // state 7: [WF] MAIN 0x1D2C20..0x1D2CE9, falls into 0x1D2CEC
      case 0x1d2cec: burn8(m, ctx, e); break; // state 8: [WF] MAIN 0x1D2CEC..0x1D2D38
      case 0x1d2d3d: // state 10: [WF] MAIN 0x1D2D3D..0x1D2DE4 (sound 9; 5x5 area hits), falls into 0x1D2DE7
        sound1EC810(ctx, 9, 0x7f); // [WF] MAIN 0x1D2D3D..0x1D2D49
        grid10(m, ctx, e, 0x200, true); // [WF] MAIN 0x1D2D4E..0x1D2DD4
        m.w8(e + 0x19, m.u8(e + 0x19) + 1); si = 0x186; // [WF] MAIN 0x1D2DD6..0x1D2DE4
        blast11(m, ctx, e); break;
      case 0x1d2de7: blast11(m, ctx, e); break; // state 11: [WF] MAIN 0x1D2DE7..0x1D2E5A
      case 0x1d2f81: // state 16: [WF] MAIN 0x1D2F81..0x1D2FD6 (sound 9; one area hit), falls into 0x1D2FD9
        sound1EC810(ctx, 9, 0x7f); // [WF] MAIN 0x1D2F81..0x1D2F85
        area1C68B0(m, ctx, e, ctx.globals.get("0x214B58"), ctx.globals.get("0x214B5A"), s16(ctx.globals.get("0x214B5C") - 0x100), 0x100, 0x100, 0x200, 0x80); // [WF] MAIN 0x1D2F8D..0x1D2FC5
        si = 0x186; m.w8(e + 0x19, state + 1); // [WF] MAIN 0x1D2FC0..0x1D2FD6
        if (advanceFrame(m, ctx, e)) m.w8(e + 0x19, m.u8(e + 0x19) + 1); break; // [WF] MAIN 0x1D2FD9..0x1D2FEB
      case 0x1d3559: m.w8(e + 0x19, state + 1); m.w8(e + 0xa, m.u8(e + 0xa) | 1); missile45(m, ctx, e); break; // state 44: [WF] MAIN 0x1D3559..0x1D3566, falls into 0x1D3569
      case 0x1d3569: missile45(m, ctx, e); break; // state 45: [WF] MAIN 0x1D3569..0x1D3689
      case 0x1d368e: burst46(m, ctx, e); break; // state 46: [WF] MAIN 0x1D368E..0x1D377F
      case 0x1d3784: si = 0xf4; m.w8(e + 0x19, state + 1); debris48(m, ctx, e); break; // state 47: [WF] MAIN 0x1D3784..0x1D3790, falls into 0x1D3793
      case 0x1d3793: debris48(m, ctx, e); break; // state 48: [WF] MAIN 0x1D3793..0x1D3804
      case 0x1d2e5f: si = blast13(m, ctx, e); break; // [WF] MAIN 0x1D2E5F..0x1D2EF8, falls into 0x1D2EFB (drafts/missions)
      case 0x1d2efb: si = blast14(m, ctx, e); break;
      case 0x1d34ba: // [WF] MAIN 0x1D34BA..0x1D34CD (drafts/missions): state 41 -> 42, anim 0x187, falls into 0x1D34D0
        si = 0x187; m.w16(e + 0x14, 0); m.w8(e + 0x19, state + 1); smoke42(m, ctx, e); break;
      case 0x1d320c: flame33(m, ctx, e); break; // [WF] MAIN 0x1D320C..0x1D32E3 (drafts/ai2)
      case 0x1d3308: // state 38: [WF] MAIN 0x1D3308..0x1D336B (+0xA |= 1; state 39; count the shot), falls into 0x1D3371
        m.w8(e + 0xa, m.u8(e + 0xa) | 1); // [WF] MAIN 0x1D3308..0x1D3312
        m.w8(e + 0x19, state + 1); // [WF] MAIN 0x1D330B..0x1D331C
        if (ownerIsPlayerAgent(m, ctx, e)) ctx.data.setU32(ctx.data.g.x214b32, esiIn); // [WF] MAIN 0x1D3346..0x1D336B [0x214B32] = ESI
        si = shot39(m, ctx, e); break;
      case 0x1d3371: si = shot39(m, ctx, e); break; // state 39: [WF] MAIN 0x1D3371..0x1D349E
      case 0x1d34d0: smoke42(m, ctx, e); break; // [WF] MAIN 0x1D34D0..0x1D3554 (drafts/missions) // [WF] MAIN 0x1D2EFB..0x1D2F7C (drafts/missions)
      default: throw new Unported(`0x1D2BB0 handler 0x${target.toString(16)}`, `effect ${(e - m.g.x22dea0) / 0x1e} state ${state}`);
    }
    setAnim(m, ctx, e, si); // [WF] MAIN 0x1d3b40..0x1d3b61
  }
}

// DD's effects routine 0x1D4610 (4th call of the DD world update 0x1DFB20) has its
// own 72-entry dispatch table (DD 0x1D44E4, states 0..0x47) and many new handlers.
// Ported: the loop, the prologue, the tail, and the handlers whose code matches a
// base handler instruction for instruction (addresses translated). Every other
// handler throws Unported with its DD address.
const DT = 0x1d60d9, DADV = 0x1d4684, DREMOVE = 0x1d60d0;
// [WF] DD 0x1D44E4 dispatch table (72 entries), decoded from the DD binary.
const DTABLE = [DT, DADV, DADV, DADV, DADV, DADV, DADV, 0x1d468f, 0x1d4763, DREMOVE, 0x1d47b4, 0x1d4869, DREMOVE,
  0x1d490e, 0x1d49b5, DREMOVE, 0x1d4a6e, 0x1d4ade, DREMOVE, DT, DT, DT, DT, DT, DT, DT, DT, DT, DT, 0x1d4b2b, 0x1d4ba5,
  0x1d4fb5, 0x1d4d21, 0x1d4d36, 0x1d4e11, DT, DT, DT, 0x1d4e31, 0x1d4ea1, 0x1d4fb5, 0x1d4fcc, 0x1d4fe0, DREMOVE,
  0x1d5069, 0x1d5077, 0x1d519b, 0x1d5289, 0x1d5298, DREMOVE, 0x1d530e, DREMOVE, 0x1d53b4, 0x1d5646, 0x1d5653, 0x1d5681,
  DREMOVE, 0x1d5741, 0x1d5751, DREMOVE, 0x1d5876, 0x1d5900, 0x1d5925, 0x1d599f, 0x1d5b89, 0x1d5bdd, 0x1d5bf0, 0x1d5c0c,
  DREMOVE, 0x1d5d79, 0x1d5d90, 0x1d5e04];
export function updateEffectsDD(m, ctx, stats = {}) {
  const d = ctx.data;
  const cd = d.u16(d.dg.d20b71c); // [WF] DD 0x1D4617 (DD-only word; also read by handlers 0x1D47B4 / 0x1D490E / 0x1D4A6E)
  if (cd !== 0) d.setU16(d.dg.d20b71c, cd - 1); // [WF] DD 0x1D461E..0x1D4626 (TEST; JBE: unsigned > 0)
  // EBX is never saved per record: it enters as the mission loop's EBX (the loop counter; DD
  // 0x1C5AA1 / 0x1C5AD7 use it around the CALL 0x1DFB20 at 0x1C5ACD, and the world update's
  // callees preserve it) and only handlers 7, 10, 13, 46 and 50 change it ([WF] scan of
  // 0x1D4610..0x1D6119); state 14 reads it. undefined = not supplied by the caller.
  let ebx = ctx.loop;
  for (let e = m.g.x22dea0; e < m.g.x22fca0; e += 0x1e) { // [WF] DD 0x1D462D..0x1D4638, 0x1D6103..0x1D610C
    if (m.u8(e + 0x18) === 0) continue; // [WF] DD 0x1D463E
    let si = 0; // [WF] DD 0x1D4648..0x1D464A [ESP+0x18] = 0
    ctx.globals.set("0x214B58", m.i16(e + 4)); // [WF] DD 0x1D464E..0x1D4652
    ctx.globals.set("0x214B5A", m.i16(e + 6)); // [WF] DD 0x1D4658..0x1D465C
    ctx.globals.set("0x214B5C", m.i16(e + 8)); // [WF] DD 0x1D4662..0x1D4669
    const state = m.u8(e + 0x19); // [WF] DD 0x1D4666
    stats[`fx.state${state}`] = (stats[`fx.state${state}`] ?? 0) + 1;
    const target = state > 0x47 ? DT : DTABLE[state]; // [WF] DD 0x1D466F..0x1D467C
    switch (target) {
      case DT: break; // [WF] DD 0x1D60D9
      case DADV: advanceFrame(m, ctx, e); break; // [WF] DD 0x1D4684..0x1D468A (CALL 0x1DFB60 = base 0x1DD2C0)
      case DREMOVE: removeRecord(m, e); break; // [WF] DD 0x1D60D0..0x1D60D6 (CALL 0x1DFB40 = base 0x1DD2A0)
      case 0x1d4fb5: // states 31, 40: [WF] DD 0x1D4FB5..0x1D4FC7 (= base 0x1D34A3)
      case 0x1d4e11: // state 34: [WF] DD 0x1D4E11..0x1D4E2C (= base 0x1D32E8)
        if (advanceFrame(m, ctx, e)) removeRecord(m, e); break;
      case 0x1d4d21: si = 0x17f; m.w8(e + 0x19, state + 1); break; // state 32: [WF] DD 0x1D4D21..0x1D4D31 (= base 0x1D31F9)
      case 0x1d4b2b: // state 29: [WF] DD 0x1D4B2B..0x1D4B9D (= base 0x1D2FF3..0x1D305C), falls into 0x1D4BA5
        m.w8(e + 0x19, state + 1); // [WF] DD 0x1D4B2B / 0x1D4B32
        m.w8(e + 0xa, m.u8(e + 0xa) | 1); // [WF] DD 0x1D4B2D..0x1D4B3C
        // base stores [0x214B32] + 1 read at dispatch; DD increments in place (same value: nothing between writes it)
        if (ownerIsPlayerAgent(m, ctx, e)) d.setU32(d.g.x214b32, d.u32(d.g.x214b32) + 1); // [WF] DD 0x1D4B3F..0x1D4B97 INC dword [0x21B49A]
        si = 0x17e; // [WF] DD 0x1D4B9D [ESP+0x18] = 0x17E
        bullet30(m, ctx, e); break; // [WF] DD 0x1D4BA5..0x1D4D1C (same code as base 0x1D3064..0x1D31F4; callees 0x1DFCB0 / 0x1C79F0 / 0x1C90E0 / 0x1C6750 / 0x1DFE00)
      case 0x1d4ba5: bullet30(m, ctx, e); break; // state 30: [WF] DD 0x1D4BA5
      case 0x1d4d36: flame33(m, ctx, e); break; // state 33: [WF] DD 0x1D4D36..0x1D4E0C (= base 0x1D320C..0x1D32E3; callees 0x1C80F0 = 0x1C68B0, 0x1DFC00 = 0x1DD360)
      case 0x1d4e31: // state 38: [WF] DD 0x1D4E31..0x1D4E9B (= base 0x1D3308; INC dword [0x21B49A] for base's store of [0x214B32] + 1), falls into 0x1D4EA1
        m.w8(e + 0xa, m.u8(e + 0xa) | 1); // [WF] DD 0x1D4E31..0x1D4E3D
        m.w8(e + 0x19, state + 1); // [WF] DD 0x1D4E54
        if (ownerIsPlayerAgent(m, ctx, e)) d.setU32(d.g.x214b32, d.u32(d.g.x214b32) + 1); // [WF] DD 0x1D4E40..0x1D4E9B
        si = shot39(m, ctx, e); break;
      case 0x1d4ea1: si = shot39(m, ctx, e); break; // state 39: [WF] DD 0x1D4EA1..0x1D4FB0 (= base 0x1D3371..0x1D349E)
      case 0x1d490e: { // state 13: [WF] DD 0x1D490E..0x1D49B2 (differs from base 0x1D2E5F), falls into 0x1D49B5
        if (d.u16(d.dg.d20b71c) === 0) { // [WF] DD 0x1D490E..0x1D4916
          sound1EC810(ctx, 9, 0x7f); // [WF] DD 0x1D4918..0x1D4929 (0x1EF7A0 = base 0x1EC810)
          d.setU16(d.dg.d20b71c, 8); // [WF] DD 0x1D4924 / 0x1D4931
        }
        const g = ctx.globals;
        // EDI = x - 0x80 .. < x + 0x180, EBX = y - 0x80 .. < y + 0x180 (32-bit compares of MOVSX'd words)
        for (let di = g.get("0x214B58") - 0x80; di < g.get("0x214B58") + 0x180; di += 0x100) { // [WF] DD 0x1D4938..0x1D494A / 0x1D499C..0x1D49B0
          for (ebx = g.get("0x214B5A") - 0x80; ebx < g.get("0x214B5A") + 0x180; ebx += 0x100) // [WF] DD 0x1D494C..0x1D4959 / 0x1D498C..0x1D499A
            area1C68B0(m, ctx, e, s16(di), s16(ebx), s16(g.get("0x214B5C") - 0x100), 0x100, 0x100, 0x400, 0x80); // [WF] DD 0x1D495B..0x1D4984
        }
        m.w8(e + 0x19, m.u8(e + 0x19) + 1); // [WF] DD 0x1D49B2
        si = blast14DD(m, ctx, e, ebx); break;
      }
      case 0x1d49b5: si = blast14DD(m, ctx, e, ebx); break; // state 14: [WF] DD 0x1D49B5
      case 0x1d468f: ebx = fall7(m, ctx, e, true); si = 0xf3; burn8(m, ctx, e); break; // state 7: [WF] DD 0x1D468F..0x1D4760 (EBX = random(7)), falls into 0x1D4763
      case 0x1d4763: burn8(m, ctx, e); break; // state 8: [WF] DD 0x1D4763..0x1D47AF (= base 0x1D2CEC)
      case 0x1d47b4: { // state 10: [WF] DD 0x1D47B4..0x1D4866 (differs from base 0x1D2D3D), falls into 0x1D4869
        if (d.u16(d.dg.d20b71c) === 0) { sound1EC810(ctx, 9, 0x7f); d.setU16(d.dg.d20b71c, 8); } // [WF] DD 0x1D47B4..0x1D47D7
        ebx = grid10(m, ctx, e, 0x400, false); // [WF] DD 0x1D47DE..0x1D4856 (32-bit loops; EBX = y loop end)
        m.w8(e + 0x19, m.u8(e + 0x19) + 1); si = 0x186; // [WF] DD 0x1D4858..0x1D4866
        blast11DD(m, ctx, e, ebx); break;
      }
      case 0x1d4869: blast11DD(m, ctx, e, ebx); break; // state 11: [WF] DD 0x1D4869..0x1D4909 (anim slot not set: si stays 0)
      case 0x1d5069: m.w8(e + 0x19, state + 1); m.w8(e + 0xa, m.u8(e + 0xa) | 1); missile45(m, ctx, e); break; // state 44: [WF] DD 0x1D5069..0x1D5074 (= base 0x1D3559)
      case 0x1d5077: missile45(m, ctx, e); break; // state 45: [WF] DD 0x1D5077..0x1D5196 (= base 0x1D3569)
      case 0x1d519b: burst46(m, ctx, e); ebx = 0x10; break; // state 46: [WF] DD 0x1D519B..0x1D5284 (= base 0x1D368E; DD counts in EBX: 0x1D51B4 / 0x1D527A)
      case 0x1d5289: si = 0xf4; m.w8(e + 0x19, state + 1); debris48(m, ctx, e); break; // state 47: [WF] DD 0x1D5289..0x1D5295 (= base 0x1D3784)
      case 0x1d5298: debris48(m, ctx, e); break; // state 48: [WF] DD 0x1D5298..0x1D5309 (= base 0x1D3793)
      case 0x1d5876: { // state 60 (DD only, air-raid record from DD 0x1D4250): [WF] DD 0x1D5876..0x1D58FB
        m.w16(e + 0x14, 0x80); // [WF] DD 0x1D5876
        m.w8(e + 0xa, m.u8(e + 0xa) | 1); // [WF] DD 0x1D587C..0x1D5888
        const dir = m.u8(e + 0x1a); // [WF] DD 0x1D587F..0x1D5885
        const ex = s16(ctx.exe.i16(ctx.exe.g.x20eb90 + 2 * dir) * 7); // [WF] DD 0x1D588B..0x1D58BD (*7; SHL 8; SAR 8; MOVSX CX)
        const ey = s16(ctx.exe.i16(ctx.exe.g.x20ed90 + 2 * dir) * 7); // [WF] DD 0x1D58A2..0x1D58BB (CWDE)
        m.w8(e + 0x1a, atan203B09(ctx.exe, ex, ey)); // [WF] DD 0x1D58BC..0x1D58D3 (0x206C04 = base 0x203B09; AL)
        const r = s16(isqrt(ctx, (Math.imul(ex, ex) + Math.imul(ey, ey)) >>> 0)); // [WF] DD 0x1D58CD..0x1D58DE (0x1CCD20 -> 0x206D76 = base 0x203C7B; CWDE)
        m.w8(e + 0x1b, atan203B09(ctx.exe, s16(-m.u16(e + 8)), r)); // [WF] DD 0x1D58DF..0x1D58F0 (NEG; CWDE)
        m.w8(e + 0x19, state + 1); // [WF] DD 0x1D58ED..0x1D58F8
        break;
      }
      case 0x1d5900: { // state 61 (DD only): [WF] DD 0x1D5900..0x1D5920 countdown, then state 62 with +0x14 = 0x40
        const ax = (m.u16(e + 0x14) - 1) & 0xffff; // [WF] DD 0x1D5900..0x1D5904
        m.w16(e + 0x14, ax); // [WF] DD 0x1D5905
        if (s16(ax) < 0) { m.w16(e + 0x14, 0x40); m.w8(e + 0x19, state + 1); } // [WF] DD 0x1D5909..0x1D591D (JGE skips)
        break;
      }
      case 0x1d5925: { // state 62 (DD only): [WF] DD 0x1D5925..0x1D599A countdown while moving 0x80 along +0x1A; sound 0x12 at +0x14 == 0x18
        const ax = (m.u16(e + 0x14) - 1) & 0xffff; // [WF] DD 0x1D5925..0x1D5929
        m.w16(e + 0x14, ax); // [WF] DD 0x1D592B
        if (s16(ax) < 0) { m.w16(e + 0x14, 0x20); m.w8(e + 0x19, state + 1); break; } // [WF] DD 0x1D592F..0x1D593F
        const g = ctx.globals, dir = m.u8(e + 0x1a); // [WF] DD 0x1D5947..0x1D5951
        g.set("0x214B58", s16(g.get("0x214B58") + ((ctx.exe.i16(ctx.exe.g.x20eb90 + 2 * dir) * 0x80) >> 8))); // [WF] DD 0x1D5957 -> 0x1DFC60 (= base 0x1DD3C0)
        g.set("0x214B5A", s16(g.get("0x214B5A") + ((ctx.exe.i16(ctx.exe.g.x20ed90 + 2 * dir) * 0x80) >> 8)));
        placeRecord(m, e, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C")); // [WF] DD 0x1D595F..0x1D5978 (0x1DFE00)
        if (m.u16(e + 0x14) === 0x18) sound1EC810(ctx, 0x12, 0x7f); // [WF] DD 0x1D597D..0x1D5992 (0x1EF7A0)
        break;
      }
      default: throw new Unported(`DD 0x1D4610 handler 0x${target.toString(16)}`, `effect ${(e - m.g.x22dea0) / 0x1e} state ${state}`);
    }
    setAnim(m, ctx, e, si); // [WF] DD 0x1D60D9..0x1D60FF (animStart table [0x20CBC8])
  }
}

// Is the thing at e.+0x1C one of the local player's 4 agents?
// [WF] MAIN 0x1D2FFA..0x1D3054 / 0x1D3132..0x1D3183: owner in
// [0x220140 + 0x5C*base, 0x220140 + 0x5C*(base + 4)), base = byte [0x212581 + 1047 * i16 [0x214B46]] (unsigned compares).
function ownerIsPlayerAgent(m, ctx, e) {
  const base = ctx.globals.get("agentBase");
  const owner = m.g.x22013e + m.u16(e + 0x1c);
  return owner >= m.g.x220140 + base * 0x5c && owner < m.g.x220140 + (base + 4) * 0x5c;
}

// Effect state 29 (bullet spawned): count the shot, then fall into state 30.
function bullet29(m, ctx, e, state, esiIn) {
  m.w8(e + 0x19, state + 1); // [WF] MAIN 0x1D2FF3..0x1D2FF7
  m.w8(e + 0xa, m.u8(e + 0xa) | 1); // [WF] MAIN 0x1D3011..0x1D3020
  if (ownerIsPlayerAgent(m, ctx, e)) ctx.data.setU32(ctx.data.g.x214b32, esiIn); // [WF] MAIN 0x1D3043..0x1D3056 [0x214B32] = ESI
  bullet30(m, ctx, e); // [WF] MAIN 0x1D305C falls through to 0x1D3064
  return 0x17e; // [WF] MAIN 0x1D305C [ESP+4] = 0x17E (written before the fall-through; state 30 does not touch it)
}

// Effect state 30 (bullet in flight): up to +0x14 steps of 0x80 along
// (+0x1A, +0x1B); stop at a solid tile or the first step that hits something.
function bullet30(m, ctx, e) {
  const g = ctx.globals;
  const steps = m.i16(e + 0x14); // [WF] MAIN 0x1D3064
  if (steps > 0) { // [WF] MAIN 0x1D306A..0x1D306D JLE
    let esi = 0; // [WF] MAIN 0x1D3068
    for (;;) {
      const sx = g.get("0x214B58"); // [WF] MAIN 0x1D3073..0x1D3079 [ESP+0xC]
      const sy = g.get("0x214B5A"); // [WF] MAIN 0x1D307D..0x1D3083 [ESP+8]
      const sz = g.get("0x214B5C"); // [WF] MAIN 0x1D30A2 DI
      step1DD410(ctx, 0x80, m.u8(e + 0x1a), m.u8(e + 0x1b)); // [WF] MAIN 0x1D3087..0x1D30A9
      if (solid1C6180(ctx, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C")) & 0xffff) { // [WF] MAIN 0x1D30B1..0x1D30D4
        g.set("0x214B58", sx); // [WF] MAIN 0x1D30D6..0x1D30DA
        g.set("0x214B5C", sz); // [WF] MAIN 0x1D30E4
        g.set("0x214B5A", sy); // [WF] MAIN 0x1D30E0..0x1D30EB
        break;
      }
      const hit = hit1C78A0(m, ctx, e, g.get("0x214B58"), g.get("0x214B5A"), s16(g.get("0x214B5C") - 0x80), 0x80, 0x80, 0x100, 0x40); // [WF] MAIN 0x1D30F6..0x1D312B
      if (hit !== 0) { // [WF] MAIN 0x1D312E
        if (ownerIsPlayerAgent(m, ctx, e)) ctx.data.setU32(ctx.data.g.x214b2e, ctx.data.u32(ctx.data.g.x214b2e) + 1); // [WF] MAIN 0x1D3132..0x1D3185 INC dword [0x214B2E]
        break;
      }
      esi++; // [WF] MAIN 0x1D318D
      if (s16(esi) >= m.i16(e + 0x14)) break; // [WF] MAIN 0x1D318E..0x1D3192 CMP SI,[EBX+0x14]; JL
    }
  }
  const z = g.get("0x214B5C"); // [WF] MAIN 0x1D3198..0x1D319F (pushed; stays as 0x1DD560's z argument)
  const r1 = random(m.level, 0x40); // [WF] MAIN 0x1D31A0..0x1D31A2
  const y = s16(0x20 - r1 + g.get("0x214B5A")); // [WF] MAIN 0x1D31A7..0x1D31BA
  const r2 = random(m.level, 0x40); // [WF] MAIN 0x1D31BC..0x1D31BE
  const x = s16(0x20 - r2 + g.get("0x214B58")); // [WF] MAIN 0x1D31C3..0x1D31D8
  placeRecord(m, e, x, y, z); // [WF] MAIN 0x1D31D9..0x1D31DB
  m.w8(e + 0x19, m.u8(e + 0x19) + 1); // [WF] MAIN 0x1D31E0..0x1D31EB
  m.w8(e + 0xa, m.u8(e + 0xa) & 0xfe); // [WF] MAIN 0x1D31E3..0x1D31F1
}

// [WF] MAIN 0x1EC810(id, volume) (drafts/missions): sound queue 0x215C1C + 2*id (flag, volume).
function sound1EC810(ctx, id, vol) {
  if (!ctx.sounds) throw new Unported("0x1EC826", "SOUND-0.TAB not supplied to the world tail");
  if (id * 32 + 0x1f > ctx.sounds.length) throw new Unported("0x1EC826", `sound ${id} outside SOUND-0.TAB`);
  if (!ctx.sounds[id * 32 + 0x1e]) return; // [WF] MAIN 0x1EC826
  const a = ctx.data.g.x215c1c + id * 2;
  if (ctx.data.u8(a) && !(vol > ctx.data.u8(a + 1))) return; // [WF] MAIN 0x1EC82F..0x1EC83E (JBE)
  ctx.data.setU8(a + 1, vol); // [WF] MAIN 0x1EC842 / 0x1EC852
  ctx.data.setU8(a, 1); // [WF] MAIN 0x1EC848 / 0x1EC858
}

// Effect state 13 (drafts/missions): explosion. Sound 9, then a 4x4 grid of area hits
// (0x100 x 0x100 x 0x200, bits 0x80) from (x-0x80, y-0x80) in steps of 0x100 while
// below x+0x180 / y+0x180; state 14 next, and FALL THROUGH into state 14.
function blast13(m, ctx, e) {
  const g = ctx.globals;
  sound1EC810(ctx, 9, 0x7f); // [WF] MAIN 0x1D2E5F..0x1D2E6B
  let di = (g.get("0x214B58") - 0x80) | 0; // [WF] MAIN 0x1D2E70..0x1D2E7A (only DI is used, MOVSX)
  for (; s16(di) < ((g.get("0x214B58") + 0x180) | 0); di = (di + 0x100) | 0) { // [WF] MAIN 0x1D2EDF..0x1D2EF6
    let si = (g.get("0x214B5A") - 0x80) | 0; // [WF] MAIN 0x1D2E87..0x1D2E8E
    for (; s16(si) < ((g.get("0x214B5A") + 0x180) | 0); si = (si + 0x100) | 0) { // [WF] MAIN 0x1D2EBD / 0x1D2ECB..0x1D2EDD
      area1C68B0(m, ctx, e, s16(di), s16(si), s16(g.get("0x214B5C") - 0x100), 0x100, 0x100, 0x200, 0x80); // [WF] MAIN 0x1D2E96..0x1D2EC3
    }
  }
  m.w8(e + 0x19, m.u8(e + 0x19) + 1); // [WF] MAIN 0x1D2EF8
  return blast14(m, ctx, e); // [WF] MAIN 0x1D2EFB (fall-through)
}
// Effect state 14 (drafts/missions): 10 x 0x1D2A60 at random offsets (+-0x80), then
// advance the frame; next state when the frame flag is set. Anim 0x186.
function blast14(m, ctx, e) {
  const g = ctx.globals;
  for (let n = 0; n < 0xa; n++) { // [WF] MAIN 0x1D2F00 / 0x1D2F58..0x1D2F65
    const owner = m.u16(e + 0x1c); // [WF] MAIN 0x1D2F10..0x1D2F16
    const z = s16(g.get("0x214B5C") + 0x80); // [WF] MAIN 0x1D2F17..0x1D2F23
    const y = s16(random(m.level, 0xff) - 0x80 + g.get("0x214B5A")); // [WF] MAIN 0x1D2F24..0x1D2F3D
    const x = s16(random(m.level, 0xff) - 0x80 + g.get("0x214B58")); // [WF] MAIN 0x1D2F3E..0x1D2F57
    spawn1D2A60(m, x, y, z, owner); // [WF] MAIN 0x1D2F59
  }
  if (advanceFrame(m, ctx, e)) m.w8(e + 0x19, m.u8(e + 0x19) + 1); // [WF] MAIN 0x1D2F67..0x1D2F79
  return 0x186; // [WF] MAIN 0x1D2EFB..0x1D2F02 [ESP+4] = 0x186
}
// [WF] MAIN 0x1D2A60(x, y, z, owner) (drafts/missions): EVERY free record among the first
// 128 effects (0x22DEA0..0x22EDA0) becomes a type-3 state-0x29 effect at (x, y, z) with
// +0x1C = owner. The loop has no break after a hit.
function spawn1D2A60(m, x, y, z, owner) {
  for (let e = m.g.x22dea0; e < m.g.x22eda0; e += 0x1e) { // [WF] MAIN 0x1D2A6B..0x1D2AD1
    if (m.u8(e + 0x18) !== 0) continue; // [WF] MAIN 0x1D2A78
    m.w16(e + 6, y); m.w16(e + 8, z); // [WF] MAIN 0x1D2A7E..0x1D2A8A
    m.w8(e + 0x18, 3); // [WF] MAIN 0x1D2A92
    m.w16(e + 4, x); // [WF] MAIN 0x1D2A9B
    m.w16(e + 0xa, 0); m.w16(e + 0x10, 0); m.w16(e + 0x12, 0xffff); // [WF] MAIN 0x1D2AA4..0x1D2AB2
    placeObject(m.level, e - m.base, m.i16(e + 4), m.i16(e + 6), m.i16(e + 8)); // [WF] MAIN 0x1D2A8E..0x1D2AB8 (0x1DD700)
    m.w8(e + 0x19, 0x29); // [WF] MAIN 0x1D2ABD
    m.w16(e + 0x1c, owner); // [WF] MAIN 0x1D2AC4
  }
}

// Effect state 42 (drafts/missions): drift with the wind (0x1DD360), small area hit
// (0x40 cube, bits 8), re-place 0x30 higher; every 2nd pass advance the frame and
// remove the effect when the frame flag is set.
function smoke42(m, ctx, e) {
  const g = ctx.globals;
  g.set("0x214B58", s16(g.get("0x214B58") + ctx.data.i16(ctx.data.g.x233ca0))); // [WF] MAIN 0x1DD361..0x1DD37E (0x1DD360)
  g.set("0x214B5A", s16(g.get("0x214B5A") + ctx.data.i16(ctx.data.g.x233ca2))); // [WF] MAIN 0x1DD36E..0x1DD385
  area1C68B0(m, ctx, e, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C"), 0x40, 0x40, 0x40, 8); // [WF] MAIN 0x1D34D5..0x1D34F6
  placeRecord(m, e, g.get("0x214B58"), g.get("0x214B5A"), s16(g.get("0x214B5C") + 0x30)); // [WF] MAIN 0x1D34FB..0x1D351C
  const dx = (m.u16(e + 0x14) + 1) & 0xffff; // [WF] MAIN 0x1D3521..0x1D3529
  m.w16(e + 0x14, dx);
  if (dx !== 2) return; // [WF] MAIN 0x1D352D..0x1D3531
  if (advanceFrame(m, ctx, e)) removeRecord(m, e); // [WF] MAIN 0x1D3537..0x1D3546
  m.w16(e + 0x14, 0); // [WF] MAIN 0x1D354E
}

// Effect state 39 (both builds; base 0x1D3371..0x1D349E, DD 0x1D4EA1..0x1D4FB0, same code up to
// the loop form): up to +0x14 steps of 0x80 along (+0x1A, +0x1B), each with a 0x80 area hit
// (bits 0x10, counted for the local player's agents in [0x214B2E]); a solid tile ends it.
// Then re-place, next state, +0xA bit 0 cleared, anim 0x185.
function shot39(m, ctx, e) {
  const g = ctx.globals;
  for (let i = 0; i < m.i16(e + 0x14); i++) { // [WF] MAIN 0x1D3371..0x1D337A / 0x1D3458..0x1D345D (DD 0x1D4EA1 / 0x1D4F69..0x1D4F70)
    step1DD410(ctx, 0x80, m.u8(e + 0x1a), m.u8(e + 0x1b)); // [WF] MAIN 0x1D3380..0x1D339B
    if (area1C68B0(m, ctx, e, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C"), 0x80, 0x80, 0x80, 0x10) & 0xffff) { // [WF] MAIN 0x1D33A3..0x1D33D8
      if (ownerIsPlayerAgent(m, ctx, e)) ctx.data.setU32(ctx.data.g.x214b2e, ctx.data.u32(ctx.data.g.x214b2e) + 1); // [WF] MAIN 0x1D33DA..0x1D342D
    }
    if (solid1C6180(ctx, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C")) & 0xffff) break; // [WF] MAIN 0x1D3433..0x1D3456
  }
  placeRecord(m, e, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C")); // [WF] MAIN 0x1D3463..0x1D3481 (0x1DD560)
  m.w8(e + 0x19, m.u8(e + 0x19) + 1); // [WF] MAIN 0x1D3489..0x1D3494
  m.w8(e + 0xa, m.u8(e + 0xa) & 0xfe); // [WF] MAIN 0x1D348C..0x1D349B
  return 0x185; // [WF] MAIN 0x1D347C / 0x1D3497
}

// State 7 (both builds; base 0x1D2C20, DD 0x1D468F): remove the record when the map tile
// under (x, y, z - 1) has tile class 0, then skip random(7) frames; +0x14 = random(0xA) + 0x28
// (DD: unless +0x14 == 0xC); next state. Returns the random(7) count (DD keeps it in EBX).
function fall7(m, ctx, e, dd) {
  const g = ctx.globals;
  const x = s16(g.get("0x214B58")), y = s16(g.get("0x214B5A")), z = s16(g.get("0x214B5C"));
  const row = Math.trunc(((y % 0x6000) | 0) / 256) << 7; // [WF] MAIN 0x1D2C20..0x1D2C5C (IDIV 0x6000; SAR 8 idiom)
  const col = Math.trunc((x & 0xff00) / 256); // [WF] MAIN 0x1D2C40..0x1D2C5F
  const layer = Math.trunc(((z - 1) | 0) / 128); // [WF] MAIN 0x1D2C71..0x1D2C83 (DEC; SAR 7 idiom)
  const tile = ctx.map.byte(ctx.map.columnPointer(row + col, 0x1d2c86) + layer, 0x1d2c88); // [WF] MAIN 0x1D2C61..0x1D2C88 ([0x209388] columns)
  if (ctx.col[tile] === 0) removeRecord(m, e); // [WF] MAIN 0x1D2C8A..0x1D2CA1 (COL [0x214AF0]; 0x1DD2A0)
  const r = random(m.level, 7) & 0xffff; // [WF] MAIN 0x1D2CA4..0x1D2CA6 (DD 0x1D4713)
  for (let i = 0; i < r; i++) advanceFrame(m, ctx, e); // [WF] MAIN 0x1D2CAB..0x1D2CC4
  if (!(dd && m.u16(e + 0x14) === 0xc)) m.w16(e + 0x14, (random(m.level, 0xa) + 0x28) & 0xffff); // [WF] MAIN 0x1D2CC6..0x1D2CE1; DD 0x1D4736..0x1D474E
  m.w8(e + 0x19, m.u8(e + 0x19) + 1); // [WF] MAIN 0x1D2CDA..0x1D2CE9
  return r;
}
// State 8 (both builds; base 0x1D2CEC, DD 0x1D4763): count down +0x14 (next state when it
// goes negative), advance the frame, area hit 0x100 x 0x100 x 0x200 with bits 8.
function burn8(m, ctx, e) {
  const g = ctx.globals;
  const v = (m.u16(e + 0x14) - 1) & 0xffff; // [WF] MAIN 0x1D2CEC..0x1D2CF1
  m.w16(e + 0x14, v);
  if (s16(v) < 0) m.w8(e + 0x19, m.u8(e + 0x19) + 1); // [WF] MAIN 0x1D2CF5..0x1D2CFA
  advanceFrame(m, ctx, e); // [WF] MAIN 0x1D2CFD..0x1D2D02
  area1C68B0(m, ctx, e, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C"), 0x100, 0x100, 0x200, 8); // [WF] MAIN 0x1D2D06..0x1D2D30
}
// State 10 grid: area hits on a 5x5 grid from (x - 0x180, y - 0x180), cells of 0x100, at
// z - 0x100 with box 0x100 x 0x100 x depth, bits 0x80. Base runs the loops on 16-bit words
// (MOVSX compares, [WF] MAIN 0x1D2D4E..0x1D2DD4); DD on 32-bit registers ([WF] DD 0x1D47DE..0x1D4856).
// Returns the final y counter (DD EBX).
function grid10(m, ctx, e, depth, words) {
  const g = ctx.globals;
  let ebx;
  for (let di = g.get("0x214B58") - 0x180; (words ? s16(di) : di) < g.get("0x214B58") + 0x280; di += 0x100) {
    for (ebx = g.get("0x214B5A") - 0x180; (words ? s16(ebx) : ebx) < g.get("0x214B5A") + 0x280; ebx += 0x100)
      area1C68B0(m, ctx, e, s16(di), s16(ebx), s16(g.get("0x214B5C") - 0x100), 0x100, 0x100, depth, 0x80);
  }
  return ebx;
}
// Base state 11 (0x1D2DE7..0x1D2E5A): 2 x 0x1D2A60 at random offsets (+-0x80), then advance;
// next state when the frame flag is set.
function blast11(m, ctx, e) {
  const g = ctx.globals;
  for (let n = 0; n < 2; n++) { // [WF] MAIN 0x1D2DE7 / 0x1D2E36..0x1D2E43
    const owner = m.u16(e + 0x1c); // [WF] MAIN 0x1D2DF0
    const z = s16(g.get("0x214B5C") + 0x80); // [WF] MAIN 0x1D2DF5..0x1D2E00
    const y = s16(random(m.level, 0xff) - 0x80 + g.get("0x214B5A")); // [WF] MAIN 0x1D2E02..0x1D2E1A
    const x = s16(random(m.level, 0xff) - 0x80 + g.get("0x214B58")); // [WF] MAIN 0x1D2E1C..0x1D2E34
    spawn1D2A60(m, x, y, z, owner); // [WF] MAIN 0x1D2E37
  }
  if (advanceFrame(m, ctx, e)) m.w8(e + 0x19, m.u8(e + 0x19) + 1); // [WF] MAIN 0x1D2E45..0x1D2E57
}
// DD state 11 (DD 0x1D4869..0x1D4909): as DD state 14 with 2 iterations: the RNG calls are
// kept, the spawn is not; one area hit at x = EDI (2) and y = BX (stale, see blast14DD).
function blast11DD(m, ctx, e, ebx) {
  const g = ctx.globals;
  let edi = 0; // [WF] DD 0x1D4869
  for (; edi < 2; edi++) { // [WF] DD 0x1D4870 / 0x1D48B8..0x1D48BF
    random(m.level, 0xff); // [WF] DD 0x1D4885
    random(m.level, 0xff); // [WF] DD 0x1D489F
  }
  if (ebx === undefined) throw new Unported("DD 0x1D48E3", "effect state 11 reads EBX, not supplied (mission-loop counter at the world update)");
  area1C68B0(m, ctx, e, s16(edi), s16(ebx), s16(g.get("0x214B5C") - 0x100), 0x100, 0x100, 0x400, 0x80); // [WF] DD 0x1D48C1..0x1D48EC
  if (advanceFrame(m, ctx, e)) m.w8(e + 0x19, m.u8(e + 0x19) + 1); // [WF] DD 0x1D48F4..0x1D4906
}
// State 45 (both builds; base 0x1D3569, DD 0x1D5077): while +0x14 >= 0, up to 6 steps of
// random(0x17) + 0x78 along (+0x1A, +0x1B); a solid tile or a hit (0x1C78A0, box 0x80, bits 0)
// ends it (+0x14 = -1); otherwise each step drops a state-0x2F effect (owner, heading).
// Next state once +0x14 < 0; then re-place.
function missile45(m, ctx, e) {
  const g = ctx.globals;
  let end = false;
  if (m.i16(e + 0x14) >= 0) { // [WF] MAIN 0x1D3569..0x1D3572
    for (let si = 0; ;) {
      const speed = (random(m.level, 0x17) + 0x78) & 0xffff; // [WF] MAIN 0x1D358E..0x1D359C
      step1DD410(ctx, speed, m.u8(e + 0x1a), m.u8(e + 0x1b)); // [WF] MAIN 0x1D3578..0x1D35A2
      if ((solid1C6180(ctx, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C")) & 0xffff) || // [WF] MAIN 0x1D35AA..0x1D35CD
        hit1C78A0(m, ctx, e, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C"), 0x80, 0x80, 0x80, 0) !== 0) { // [WF] MAIN 0x1D35CF..0x1D3603
        m.w16(e + 0x14, 0xffff); end = true; break; // [WF] MAIN 0x1D3605..0x1D360B -> 0x1D3665
      }
      const o = allocEffect(m.level, s16(g.get("0x214B58")), s16(g.get("0x214B5A")), s16(g.get("0x214B5C"))); // [WF] MAIN 0x1D360D..0x1D3625 (0x1D9420)
      if (o) {
        const a = m.base + o;
        m.w8(a + 0x19, 0x2f); // [WF] MAIN 0x1D3631
        m.w16(a + 0x1c, m.u16(e + 0x1c)); // [WF] MAIN 0x1D3635..0x1D3639
        m.w8(a + 0x1a, m.u8(e + 0x1a)); // [WF] MAIN 0x1D363D..0x1D3640
      }
      m.w16(e + 0x14, m.u16(e + 0x14) - 1); // [WF] MAIN 0x1D3643..0x1D3649
      si++; // [WF] MAIN 0x1D3648
      if (si >= 6 || m.i16(e + 0x14) < 0) break; // [WF] MAIN 0x1D364D..0x1D3658
    }
  }
  if (end || m.i16(e + 0x14) < 0) m.w8(e + 0x19, m.u8(e + 0x19) + 1); // [WF] MAIN 0x1D365E..0x1D3665
  placeRecord(m, e, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C")); // [WF] MAIN 0x1D3668..0x1D3681 (0x1DD560)
}
// State 46 (both builds; base 0x1D368E, DD 0x1D519B): re-place, become state 10 (+0xA bit 0
// cleared), and scatter 16 state-7 effects at random angle / radius < 0x1B8 around (x, y).
function burst46(m, ctx, e) {
  const g = ctx.globals;
  placeRecord(m, e, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C")); // [WF] MAIN 0x1D368E..0x1D36A9
  m.w8(e + 0x19, 0xa); // [WF] MAIN 0x1D36B1
  m.w8(e + 0xa, m.u8(e + 0xa) & 0xfe); // [WF] MAIN 0x1D36AE..0x1D36BB
  for (let si = 0; si < 0x10; si++) { // [WF] MAIN 0x1D36A7 / 0x1D3774..0x1D3779
    const cx = ctx.exe.i16(ctx.exe.g.x20eb90 + 2 * (random(m.level, 0xff) & 0xffff)); // [WF] MAIN 0x1D36D0..0x1D36E3
    const x = (g.get("0x214B58") + (Math.imul(random(m.level, 0x1b8) & 0xffff, cx) >> 8)) | 0; // [WF] MAIN 0x1D36DE..0x1D3708
    const sy = ctx.exe.i16(ctx.exe.g.x20ed90 + 2 * (random(m.level, 0xff) & 0xffff)); // [WF] MAIN 0x1D370A..0x1D3721
    const y = (g.get("0x214B5A") + (Math.imul(random(m.level, 0x1b8) & 0xffff, sy) >> 8)) | 0; // [WF] MAIN 0x1D371C..0x1D3743
    const o = allocEffect(m.level, s16(x), s16(y), s16(g.get("0x214B5C"))); // [WF] MAIN 0x1D3748..0x1D375C (0x1D9420)
    if (o) {
      m.w8(m.base + o + 0x19, 7); // [WF] MAIN 0x1D3768
      m.w16(m.base + o + 0x1c, m.u16(e + 0x1c)); // [WF] MAIN 0x1D376C..0x1D3770
    }
  }
}
// State 48 (both builds; base 0x1D3793, DD 0x1D5298): drift random(0x1E) + 0x64 backwards
// (+0x1A + 0x80) (0x1DD3C0), re-place, advance; at the end of the frames next state, +0xA |= 1.
function debris48(m, ctx, e) {
  const g = ctx.globals;
  const dir = (m.u8(e + 0x1a) + 0x80) & 0xff; // [WF] MAIN 0x1D3793..0x1D379E
  const speed = (random(m.level, 0x1e) + 0x64) & 0xffff; // [WF] MAIN 0x1D37A4..0x1D37B2
  g.set("0x214B58", s16(g.get("0x214B58") + (Math.imul(ctx.exe.i16(ctx.exe.g.x20eb90 + 2 * dir), speed) >> 8))); // [WF] MAIN 0x1D37B8 -> 0x1DD3C0
  g.set("0x214B5A", s16(g.get("0x214B5A") + (Math.imul(ctx.exe.i16(ctx.exe.g.x20ed90 + 2 * dir), speed) >> 8)));
  placeRecord(m, e, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C")); // [WF] MAIN 0x1D37C0..0x1D37D9 (0x1DD560)
  if (advanceFrame(m, ctx, e)) { // [WF] MAIN 0x1D37E1..0x1D37ED
    m.w8(e + 0x19, m.u8(e + 0x19) + 1); // [WF] MAIN 0x1D37F3..0x1D37FE
    m.w8(e + 0xa, m.u8(e + 0xa) | 1); // [WF] MAIN 0x1D37F6..0x1D3801
  }
}

// DD effect state 14 (DD 0x1D49B5..0x1D4A69; base 0x1D2EFB spawns 10 type-3 effects through
// 0x1D2A60): DD still evaluates the ten spawn argument lists (two RNG calls each) but makes no
// call (DD 0x1D4A18..0x1D4A19 drops the 4 pushed arguments), then does ONE area hit at
// x = EDI (the loop counter, 10) and y = BX, a register this handler never sets: the value
// left by state 13 (fall-through) or by earlier code in the same 0x1D4610 call.
function blast14DD(m, ctx, e, ebx) {
  const g = ctx.globals;
  let edi = 0; // [WF] DD 0x1D49BD
  for (; edi < 0xa; edi++) { // [WF] DD 0x1D49D0 / 0x1D4A18..0x1D4A1F
    random(m.level, 0xff); // [WF] DD 0x1D49E5 (y argument, discarded)
    random(m.level, 0xff); // [WF] DD 0x1D49FF (x argument, discarded)
  }
  if (ebx === undefined) throw new Unported("DD 0x1D4A43", "effect state 14 reads EBX, not supplied (mission-loop counter at the world update)");
  area1C68B0(m, ctx, e, s16(edi), s16(ebx), s16(g.get("0x214B5C") - 0x100), 0x100, 0x100, 0x400, 0x80); // [WF] DD 0x1D4A21..0x1D4A4C
  if (advanceFrame(m, ctx, e)) m.w8(e + 0x19, m.u8(e + 0x19) + 1); // [WF] DD 0x1D4A54..0x1D4A66
  return 0x186; // [WF] DD 0x1D49B5
}

// Effect state 33 (drafts/ai2): up to 4 steps of speed random(0xB)+0x26 along +0x1A plus
// the wind, each with a 0x40 area hit (bits 8); a solid tile or +0x14 running out ends it
// (state 34); otherwise 1 in 3 steps advance the frame. Then re-place at the scratch position.
function flame33(m, ctx, e) {
  const g = ctx.globals;
  for (let si = 0; si < 4; si++) { // [WF] MAIN 0x1D320C / 0x1D32B7..0x1D32BC
    const speed = (random(m.level, 0xb) + 0x26) & 0xffff; // [WF] MAIN 0x1D321E..0x1D322C
    const dir = m.u8(e + 0x1a); // [WF] MAIN 0x1D3213..0x1D321D
    g.set("0x214B58", s16(g.get("0x214B58") + ((ctx.exe.i16(ctx.exe.g.x20eb90 + 2 * dir) * speed) >> 8))); // [WF] MAIN 0x1DD3CF..0x1DD3E6 (0x1DD3C0)
    g.set("0x214B5A", s16(g.get("0x214B5A") + ((ctx.exe.i16(ctx.exe.g.x20ed90 + 2 * dir) * speed) >> 8))); // [WF] MAIN 0x1DD3EC..0x1DD403
    g.set("0x214B58", s16(g.get("0x214B58") + ctx.data.i16(ctx.data.g.x233ca0))); // [WF] MAIN 0x1DD361..0x1DD37E (0x1DD360)
    g.set("0x214B5A", s16(g.get("0x214B5A") + ctx.data.i16(ctx.data.g.x233ca2))); // [WF] MAIN 0x1DD36E..0x1DD385
    area1C68B0(m, ctx, e, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C"), 0x40, 0x40, 0x40, 8); // [WF] MAIN 0x1D323F..0x1D325D
    if (solid1C6180(ctx, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C")) & 0xffff) { m.w8(e + 0x19, m.u8(e + 0x19) + 1); break; } // [WF] MAIN 0x1D3265..0x1D329D
    const ax = m.u16(e + 0x14); // [WF] MAIN 0x1D328A
    m.w16(e + 0x14, ax - 1); // [WF] MAIN 0x1D328E..0x1D3291
    if (ax === 0) { m.w8(e + 0x19, m.u8(e + 0x19) + 1); break; } // [WF] MAIN 0x1D3295..0x1D329D
    if ((random(m.level, 3) & 0xffff) === 0) advanceFrame(m, ctx, e); // [WF] MAIN 0x1D329F..0x1D32AF
  }
  placeRecord(m, e, g.get("0x214B58"), g.get("0x214B5A"), g.get("0x214B5C")); // [WF] MAIN 0x1D32C2..0x1D32DB (0x1DD560)
}
