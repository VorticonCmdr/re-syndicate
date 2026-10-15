// Port of MAIN 0x1EE9A0, the third call of the world update 0x1DD280: the
// per-pass weapon update. Drafted by a subagent from disassembly ([WF] tags).
// The idle path (state 0 -> idle anim -> 0x1DD2C0 frame advance, owner follow
// with unchanged position) is [PROVEN] by replay; firing, selection, recharge,
// spawn and type-specific branches have no oracle trace yet and stay [WF].
//
// Weapon record (36 bytes, level offset 71,016 + 36*i), fields as used here:
//   +0x00 u16 next, +0x02 u16 prev (cell list), +0x04/+0x06/+0x08 i16 x/y/z,
//   +0x0A u8 flags (bit 2 = linked), +0x0C u16 hit flags (type 12 only),
//   +0x10 u16 FRA frame, +0x12 u16 anim id, +0x14 i16 ammo/timer,
//   +0x18 u8 kind (0 = free slot), +0x19 u8 weapon type (0..0x13 dispatched),
//   +0x1A/+0x1B u8 direction bytes copied from the owner, +0x1E u16 (type 12 guard),
//   +0x20 u16 owner ped handle, +0x22 u8 recharge phase (0..3).
// Ped fields read: +0x04/+0x06/+0x08 position, +0x0B bit 0, +0x14 health (type 11),
//   +0x1A/+0x1B, +0x44 u16 selected weapon handle, +0x46 u8 "firing", +0x50/+0x51 (aim).
import { random as levelRandom } from "./rng.js";
import {
  WEAPONS, WEAPON_END, WEAPON_SIZE, PED_SIZE, WIND_DX, WIND_DY,
  toOffset, toHandle, getI16, moveObject, advanceFrame, spawnEffect, spawnEffectTagged, allocEffect,
  freeObject, aimError, consumeHits, playSound,
} from "./objects.js";
import { Unported } from "./tail/mem.js";

// TABLE_POWER = g.x20e6f2 // u16 per type [WF] MAIN 0x1EEB15 (pushed as a6)
// TABLE_MAX_AMMO = g.x20e76a // u16 per type [WF] MAIN 0x1EF2CC / 0x1EF3AB / 0x1EF48A
// TABLE_SIN_X = g.x20eb90 // i16 x 256 [WF] MAIN 0x1EF03E, 0x1DD3CF
// TABLE_SIN_Y = g.x20ed90 // i16 x 256 [WF] MAIN 0x1EF020, 0x1DD3EC

const i16 = (v) => (v << 16) >> 16;
const dec16 = (level, o) => level.setU16(o + 0x14, (level.u16(o + 0x14) - 1) & 0xffff);

// Idle anim id stored for state 0, per type (jump table at 0x1EE950).
// [WF] MAIN 0x1EEAA2 (1), 0x1EEB81 (2), 0x1EEC1D (3), 0x1EED15 (4), 0x1EEDE9 (5),
// [WF] MAIN 0x1EEED2 (6), 0x1EEFA7 (7), 0x1EF13B (8), 0x1EF212 (9), 0x1EF232 (10),
// [WF] MAIN 0x1EF31A (11), 0x1EF338 (12), 0x1EF3CE (13), 0x1EF3F2 (14), 0x1EF415 (15),
// [WF] MAIN 0x1EF437 (16), 0x1EF46C (17..19).
export const IDLE_ANIM = [0, 0x16f, 0x170, 0x171, 0x172, 0x173, 0x174, 0x175, 0x176, 0x177,
  0x178, 0x179, 0x17a, 0x17b, 0x2ea, 0x2ea, 0x17c, 0x17d, 0x17d, 0x17d];

// Spread jitter: rng(u16 spread) - trunc(spread / 2) as a word, 0 when spread == 0.
// signedHalf: MOVSX of the spread before halving (types 2, 5) vs zero-extended
// (types 4, 6, 7, 9). Spread is always 0..30 so both agree; kept literal.
function jitter(level, ctx, spread, signedHalf) {
  const s = spread & 0xffff;
  if (s === 0) return 0; // [WF] MAIN 0x1EEADB / 0x1EEC63 / 0x1EED4D / 0x1EEE24 / 0x1EEF06 / 0x1EF170
  const r = ctx.random(level, s); // [WF] MAIN (RNG) 0x1EEAE5 / 0x1EEC6B / 0x1EED55 / 0x1EEE2E / 0x1EEF0E / 0x1EF17A
  const half = ((signedHalf ? i16(s) : s) / 2) | 0; // SAR 0x1F / SUB / SAR 1 idiom (truncates)
  return (r - half) & 0xffff;
}

// DD (American Revolt) runs 0x1F19E0 instead. Compared handler by handler with the base routine
// (labels to the jump into the tail): identical up to register/stack-slot allocation except
//   - head: DD 0x1F1A62..0x1F1A69 latches owner +0x40 into the DD-only word [0x21EE20]
//     for the selected, non-empty weapon (before the firing test, so states 1 and 2);
//   - spawn: DD 0x1F18F0 (= base 0x1EE8E0) also stores [0x21EE20] into the new effect's
//     +0x16 (DD 0x1F1937..0x1F193D, only when the alloc succeeded);
//   - type 2: DD 0x1F1B08 is idle only (no shot);
//   - types 13..15: DD 0x1F234A is a new shared handler (ported below).
// Jump table DD 0x1F1970 keeps 20 entries; types 1, 3..12, 16..19 and the tail 0x1F249A
// match base 0x1EEA65.., 0x1EEB98.., 0x1EF42B.., 0x1EF44B.., 0x1EF4A8 ([WF] instruction diff).
export function updateWeapons(level, ctx) {
  ctx.random ??= levelRandom;
  const dd = level.build?.id === "dd";
  const power = (type) => ctx.exe.u16(ctx.exe.g.x20e6f2 + type * 2);
  const maxAmmo = (type) => ctx.exe.u16(ctx.exe.g.x20e76a + type * 2);
  let ped = -1; // EBP: stale across iterations when the weapon has no owner
  let spread = 0; // [ESP+8]
  for (let w = WEAPONS; w < WEAPON_END; w += WEAPON_SIZE) {
    const self = toHandle(w); // [WF] MAIN 0x1EE9B8..0x1EE9C1 [ESP] = EDI - 0x22013E
    if (level.u8(w + 0x18) === 0) continue; // [WF] MAIN 0x1EE9C4
    let state = 0; // [ESP+0x14] [WF] MAIN 0x1EE9D4
    let anim = 0; // [ESP+0x10] [WF] MAIN 0x1EE9D8
    const owner = level.u16(w + 0x20); // [WF] MAIN 0x1EE9D0
    if (owner) {
      ped = toOffset(owner); // [WF] MAIN 0x1EE9E1..0x1EE9E4
      // [WF] MAIN 0x1EE9EA..0x1EE9FA: follow the owner (MOVSX words)
      moveObject(level, w, getI16(level, ped + 4), getI16(level, ped + 6), getI16(level, ped + 8));
      level.setU8(w + 0x1a, level.u8(ped + 0x1a)); // [WF] MAIN 0x1EE9FF..0x1EEA02
      level.setU8(w + 0x1b, level.u8(ped + 0x1b)); // [WF] MAIN 0x1EEA05..0x1EEA0B
      // selected by the owner and not empty [WF] MAIN 0x1EEA0E..0x1EEA1C
      if (level.u16(ped + 0x44) === self && getI16(level, w + 0x14) >= 0) {
        if (dd) ctx.outside.dd21ee20 = level.u16(ped + 0x40); // [WF] DD 0x1F1A62..0x1F1A69
        if (level.u8(ped + 0x46) !== 0) {
          // firing [WF] MAIN 0x1EEA1E..0x1EEA3F
          state = 2;
          spread = (15 - aimError(level, ped, 15)) | 0;
        } else state = 1; // [WF] MAIN 0x1EEA45
      }
    }
    const type = level.u8(w + 0x19); // [WF] MAIN 0x1EEA4D
    // 0x1EE8E0 (DD 0x1F18F0): DD also tags the new effect with [0x21EE20] at +0x16.
    const spawn = (...a) => dd
      ? spawnEffectTagged(level, () => ctx.outside.dd21ee20, ...a) // [WF] DD 0x1F18F0 (tag at 0x1F1937..0x1F193D)
      : spawnEffect(level, ...a);
    const x = getI16(level, w + 4), y = getI16(level, w + 6);
    const zUp = () => i16(level.u16(w + 8) + 0x80); // [WF] MAIN 0x1EEB4F..0x1EEB58 ADD 0x80, CWDE
    const idle = () => {
      anim = IDLE_ANIM[type];
      advanceFrame(level, ctx, w); // [WF] MAIN 0x1DD2C0, return value ignored by every caller here
    };
    // Single projectile shot: types 2, 3, 5, 7, 9. [WF] e.g. MAIN 0x1EEB0A..0x1EEB71
    const shot = (sound, dirOffset, shift, a8, signedHalf, useJitter) => {
      playSound(level, ctx, sound, w);
      const j = useJitter ? jitter(level, ctx, spread, signedHalf) : 0;
      const dir = useJitter ? (level.u8(w + 0x1a) + (j & 0xff)) & 0xff : level.u8(w + 0x1a);
      const a6 = Math.trunc(power(type) / (1 << shift)) & 0xff; // SAR/SHL/SBB idiom on a u16 = floor
      spawn(x, y, zUp(), dir, level.u8(w + 0x1b), a6, owner, a8);
      dec16(level, w);
    };
    if (type <= 0x13) {
      switch (type) {
        case 0: break; // [WF] jump table 0x1EE950[0] = 0x1EF4A8
        case 1: // [WF] MAIN 0x1EEA65
          if (state === 1) spawn(x, y, getI16(level, w + 8), 0, 0, 0, owner, 0x32); // [WF] MAIN 0x1EEA6D..0x1EEA8E
          if (state === 0) idle();
          break;
        case 2: // [WF] MAIN 0x1EEAB9; sound 2; RNG 0x1EEAE5
          if (dd) { if (state === 0) idle(); break; } // [WF] DD 0x1F1B08..0x1F1B26: idle only (anim 0x170)
          if (state === 2) shot(2, 0, 7, 0x1d, true, true);
          if (state === 0) idle();
          break;
        case 3: // [WF] MAIN 0x1EEB98; sound 0x16; no jitter, no RNG
          if (state === 2) shot(0x16, 0, 7, 0x2c, false, false);
          if (state === 0) idle();
          break;
        case 4: // [WF] MAIN 0x1EEC33; sound 1; 7 pellets; RNG 0x1EEC6B per pellet
          if (state === 2) {
            playSound(level, ctx, 1, w);
            dec16(level, w); // [WF] MAIN 0x1EEC4B..0x1EEC58 (once, before the loop)
            let si = -3; // [WF] MAIN 0x1EEC4F
            do {
              const j = jitter(level, ctx, spread, false); // [WF] MAIN 0x1EEC5C..0x1EEC85
              const dir = (Math.trunc(si / 2) + level.u8(w + 0x1a) + i16(j)) & 0xff; // [WF] MAIN 0x1EECBF..0x1EECDA
              si = i16(si + 1); // [WF] MAIN 0x1EECF5 (INC before the call)
              spawn(x, y, zUp(), dir, level.u8(w + 0x1b), (power(type) >> 7) & 0xff, owner, 0x1d);
            } while (si <= 3); // [WF] MAIN 0x1EECFE
          }
          if (state === 0) idle();
          break;
        case 5: // [WF] MAIN 0x1EED2B; sound 0xB; RNG 0x1EED55
          if (state === 2) shot(0xb, 0, 7, 0x1d, true, true);
          if (state === 0) idle();
          break;
        case 6: // [WF] MAIN 0x1EEE00; sound 0xD; 5 shots; RNG 0x1EEE2E per shot
          if (state === 2) {
            playSound(level, ctx, 0xd, w);
            for (let si = 0; si < 5; si++) { // [WF] MAIN 0x1EEE13 / 0x1EEEBB
              const j = jitter(level, ctx, spread, false);
              const dir = (level.u8(w + 0x1a) + (j & 0xff)) & 0xff; // [WF] MAIN 0x1EEE84..0x1EEE8E
              spawn(x, y, zUp(), dir, level.u8(w + 0x1b), (power(type) >> 7) & 0xff, owner, 0x1d);
              dec16(level, w); // [WF] MAIN 0x1EEEAE..0x1EEEB7
            }
          }
          if (state === 0) idle();
          break;
        case 7: // [WF] MAIN 0x1EEEE8; sound 4; a6 = power >> 6, a8 = 0x26; RNG 0x1EEF0E
          if (state === 2) shot(4, 0, 6, 0x26, false, true);
          if (state === 0) idle();
          break;
        case 8: // [WF] MAIN 0x1EEFBD; sound 5; 4 flame puffs; RNG 0x1EF0B1 / 0x1EF0D2
          if (state === 2) flame(level, ctx, w, owner, power(type), spawn);
          if (state === 0) idle();
          break;
        case 9: // [WF] MAIN 0x1EF152; sound 0xC; RNG 0x1EF17A
          if (state === 2) shot(0xc, 0, 7, 0x1d, false, true);
          if (state === 0) idle();
          break;
        case 10: // [WF] MAIN 0x1EF229
          if (state === 0) idle();
          if (ctx.outside.mode214B75() === 0) break; // [WF] MAIN 0x1EF243 byte [0x214B75]
          ped = toOffset(level.u16(w + 0x20)); // [WF] MAIN 0x1EF250..0x1EF254 (EBP reloaded, even for owner 0)
          {
            const group = Math.trunc(Math.trunc((ped - toOffset(2)) / PED_SIZE) / 8); // [WF] MAIN 0x1EF25A..0x1EF278
            if (state === 1) {
              if ((group & 0xffff) === ctx.outside.player()) { // [WF] MAIN 0x1EF283..0x1EF291
                const ammo = getI16(level, w + 0x14);
                ctx.outside.write214B60(ammo & 0xffff); // [WF] MAIN 0x1EF29A
                ctx.outside.write214B60((ammo + Math.trunc(ammo / 4)) & 0xffff); // [WF] MAIN 0x1EF2A0..0x1EF2B1
              }
              dec16(level, w); // [WF] MAIN 0x1EF2B7 DEC word [EDI+0x14]
            }
          }
          recharge(level, w, maxAmmo(type)); // [WF] MAIN 0x1EF2BB..0x1EF2E4, then 0x1EF49E
          break;
        case 11: // [WF] MAIN 0x1EF2ED (medikit-like: refill owner +0x14 to 16)
          if (state === 1 && getI16(level, ped + 0x14) < 0x10 && !(level.u8(ped + 0xb) & 1)) {
            level.setU16(ped + 0x14, 0x10); // [WF] MAIN 0x1EF304
            dec16(level, w); // [WF] MAIN 0x1EF30A SUB [EDI+0x14],DX (DX = 1)
          }
          if (state === 0) idle();
          break;
        case 12: // [WF] MAIN 0x1EF331 - no state test at all
          if (level.u16(w + 0x1e) === 0) {
            anim = IDLE_ANIM[12]; // [WF] MAIN 0x1EF338
            advanceFrame(level, ctx, w); // [WF] MAIN 0x1EF342
            consumeHits(level, w); // [WF] MAIN 0x1EF34B
            dec16(level, w); // [WF] MAIN 0x1EF350..0x1EF358
            if (getI16(level, w + 0x14) < 0) { // [WF] MAIN 0x1EF35C
              const e = allocEffect(level, x, y, getI16(level, w + 8)); // [WF] MAIN 0x1EF365..0x1EF374
              if (e) {
                level.setU8(e + 0x19, 0x34); // [WF] MAIN 0x1EF380
                level.setU8(e + 0x1a, 0); // [WF] MAIN 0x1EF384
                level.setU16(e + 0x1c, level.u16(w + 0x20)); // [WF] MAIN 0x1EF38B..0x1EF392
                level.setU8(e + 0xa, level.u8(e + 0xa) | 1); // [WF] MAIN 0x1EF388..0x1EF396
              }
              freeObject(level, w); // [WF] MAIN 0x1EF39A (tail at 0x1EF4A8 still runs)
            }
          } else {
            level.setU16(w + 0xc, 0); // [WF] MAIN 0x1EF3B3
            level.setU16(w + 0x14, maxAmmo(type)); // [WF] MAIN 0x1EF3A7..0x1EF3B9 (DH = type)
          }
          break;
        case 13: case 14: case 15: case 16: // [WF] MAIN 0x1EF3C2 / 0x1EF3E5 / 0x1EF408 / 0x1EF42B
          if (dd && type !== 16) { // DD types 13..15 share a new handler: [WF] DD 0x1F234A..0x1F2414
            if (state !== 0 && getI16(level, w + 0x14) >= 0) { // [WF] DD 0x1F234A..0x1F235D
              dec16(level, w); // [WF] DD 0x1F2363..0x1F2366
              level.setU8(ped + 0xb, level.u8(ped + 0xb) | 0x40); // [WF] DD 0x1F236A..0x1F2373 (owner +0xB bit 6)
              if ((level.u8(ped + 0x1c) & 2) && level.u16(ped + 0xe) === 1) { // [WF] DD 0x1F2370..0x1F2380 (agent, +0xE == 1)
                const r = ctx.random(level, 6) & 0xffff; // [WF] DD 0x1F2382..0x1F2384
                // table DD 0x1F19C0 (6 entries) -> DD 0x1F239F..0x1F23C7; r <= 5 always (JA 0x1F23CD otherwise)
                if (r <= 5) level.setU16(ped + 0xe, [0x272, 0x341, 0x6d0, 0x532, 0x601, 0x463][r]);
              }
            }
            if (state === 0) { anim = 0x17b; advanceFrame(level, ctx, w); } // [WF] DD 0x1F23CD..0x1F23DF (anim 0x17B for all three)
            recharge(level, w, maxAmmo(type)); // [WF] DD 0x1F23E7..0x1F2497 (= base 0x1EF47D..0x1EF4A5)
            break;
          }
          if (state === 0) idle();
          break;
        default: // 17..19 [WF] MAIN 0x1EF44B
          if (state !== 0 && getI16(level, w + 0x14) >= 0) dec16(level, w); // [WF] MAIN 0x1EF44B..0x1EF45F
          if (state === 0) idle(); // [WF] MAIN 0x1EF463
          recharge(level, w, maxAmmo(type)); // [WF] MAIN 0x1EF47D..0x1EF4A5
      }
    }
    // Tail [WF] MAIN 0x1EF4A8..0x1EF4D0: start a new anim from the STA table
    // (dword pointer at 0x209378 -> exact copy of HSTA-0.ANI, [PROVEN] ledger).
    if (anim !== level.u16(w + 0x12) && anim !== 0) {
      level.setU16(w + 0x10, ctx.anim.start(anim)); // [WF] MAIN 0x1EF4BC..0x1EF4CC
      level.setU16(w + 0x12, anim); // [WF] MAIN 0x1EF4D0
    }
  }
}

// +0x14 += 1 when phase +0x22 == 0 and ammo < max; then phase = (phase + 1) & 3.
// [WF] MAIN 0x1EF2BB..0x1EF2E4 / 0x1EF47D..0x1EF49A, 0x1EF49E..0x1EF4A5
function recharge(level, w, max) {
  if (level.u8(w + 0x22) === 0 && getI16(level, w + 0x14) < max)
    level.setU16(w + 0x14, (level.u16(w + 0x14) + 1) & 0xffff);
  level.setU8(w + 0x22, (level.u8(w + 0x22) + 1) & 3);
}

// Type 8 firing. [WF] MAIN 0x1EEFC9..0x1EF129
function flame(level, ctx, w, owner, power, spawn) {
  playSound(level, ctx, 5, w); // [WF] MAIN 0x1EEFC9..0x1EEFCC
  const s = ctx.outside.scratch; // words 0x214B58/0x214B5A/0x214B5C (outside the block)
  for (let i = 0; i < 4; i = i16(i + 1)) { // [ESP+0xC] 0x1EEFD6 / 0x1EF11B..0x1EF129
    const dir = level.u8(w + 0x1a);
    const idx = (dir + 0x10) & 0xe0; // [WF] MAIN 0x1EF017..0x1EF01A (bit 8 masked off: 0..0xE0)
    const oy = (Math.imul(ctx.exe.i16(ctx.exe.g.x20ed90 + idx * 2), 160) >> 8) + getI16(level, w + 6); // [WF] MAIN 0x1EF020..0x1EF03B
    const ox = (Math.imul(ctx.exe.i16(ctx.exe.g.x20eb90 + idx * 2), 160) >> 8) + getI16(level, w + 4); // [WF] MAIN 0x1EF03E..0x1EF05A
    const z = i16(level.u16(w + 8) + 0x6c); // [WF] MAIN 0x1EF004..0x1EF013
    const a6 = Math.trunc(power / 0x26) & 0xff; // [WF] MAIN 0x1EEFF2..0x1EEFFE IDIV 0x26
    const e = spawn(i16(ox), i16(oy), z, dir, 0, a6, owner, 0x20); // [WF] MAIN 0x1EF05E
    if (e) {
      s.x = level.u16(e + 4); s.y = level.u16(e + 6); s.z = level.u16(e + 8); // [WF] MAIN 0x1EF074..0x1EF090
      for (let j = 0; j < i; j++) { // [WF] MAIN 0x1EF096 / 0x1EF0EC..0x1EF0F0 (signed 16-bit compare)
        const edir = level.u8(e + 0x1a); // [WF] MAIN 0x1EF09B
        level.setU16(e + 0x14, (level.u16(e + 0x14) - 1) & 0xffff); // [WF] MAIN 0x1EF0A5..0x1EF0AD
        const mag = (ctx.random(level, 0xb) + 0x26) & 0xffff; // [WF] MAIN (RNG) 0x1EF0B1, 0x1EF0B6
        drift(ctx, mag, edir); // [WF] MAIN 0x1EF0C3 -> 0x1DD3C0
        // [WF] MAIN 0x1EF0CB -> 0x1DD360: add wind (level offsets 113,512 / 113,514)
        s.x = (s.x + level.u16(WIND_DX)) & 0xffff;
        s.y = (s.y + level.u16(WIND_DY)) & 0xffff;
        if (ctx.random(level, 3) === 0) advanceFrame(level, ctx, e); // [WF] MAIN (RNG) 0x1EF0D2, 0x1EF0E0
      }
      moveObject(level, e, i16(s.x), i16(s.y), i16(s.z)); // [WF] MAIN 0x1EF0F2..0x1EF10B
    }
    dec16(level, w); // [WF] MAIN 0x1EF117..0x1EF121
  }
}

// MAIN 0x1DD3C0(mag, dir): scratch.x += (sinX[dir]*mag) >> 8; scratch.y likewise.
function drift(ctx, mag, dir) {
  const s = ctx.outside.scratch;
  s.x = (i16(s.x) + (Math.imul(ctx.exe.i16(ctx.exe.g.x20eb90 + dir * 2), mag) >> 8)) & 0xffff; // [WF] MAIN 0x1DD3CF..0x1DD3E6
  s.y = (i16(s.y) + (Math.imul(ctx.exe.i16(ctx.exe.g.x20ed90 + dir * 2), mag) >> 8)) & 0xffff; // [WF] MAIN 0x1DD3EC..0x1DD403
}
