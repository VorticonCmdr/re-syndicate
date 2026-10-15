// Shared object helpers (cell grid, frames, effects, sound requests).
// Drafted by a subagent from disassembly; tags stay [WF] until a replay trace
// exercises the branch. advanceFrame on weapons is [PROVEN] by replay (ledger
// "Engine conformance"). Offsets are level offsets (linear - 0x218138).
//
// Object "handles" (the u16 link fields +0x00 next, +0x02 prev, weapon +0x20
// owner, effect +0x1c owner, ped +0x44 selected weapon) are byte offsets from
// linear 0x22013E: [WF] MAIN 0x1DD60F / 0x1DD640 / 0x1EE9E4 (ADD reg,0x22013e).
// handle h -> level offset h + 0x8006.
import { base } from "../builds.js";
export const LEVEL_ADDRESS = base.level; // base build; offsets below are the same in every build
export const HANDLE_BASE = base.g.x22013e - LEVEL_ADDRESS; // 0x8006 = 32774
export const GRID_BASE = base.g.x21813e - LEVEL_ADDRESS; // 6: 128x128 u16 cell heads [WF] MAIN 0x1DD5E7
export const PEDS = base.g.x220140 - LEVEL_ADDRESS; // 32776, stride 0x5C [WF] MAIN 0x1C43B3/0x1C43B9
export const PED_SIZE = 0x5c;
export const WEAPONS = base.g.x2296a0 - LEVEL_ADDRESS; // 71016 [WF] MAIN 0x1EE9A7
export const WEAPON_END = base.g.x22dea0 - LEVEL_ADDRESS; // [WF] MAIN 0x1EE9AC / 0x1EF4E0
export const WEAPON_SIZE = 0x24; // [WF] MAIN 0x1EF4DA
export const EFFECTS = base.g.x22dea0 - LEVEL_ADDRESS; // 89448 [WF] MAIN 0x1D9421
export const EFFECT_END = base.g.x22fca0 - LEVEL_ADDRESS; // [WF] MAIN 0x1D9426
export const EFFECT_SIZE = 0x1e; // [WF] MAIN 0x1D947E
export const WIND_DX = base.g.x233ca0 - LEVEL_ADDRESS; // [WF] MAIN 0x1DD361
export const WIND_DY = base.g.x233ca2 - LEVEL_ADDRESS; // [WF] MAIN 0x1DD377

export const toOffset = (handle) => (handle & 0xffff) + HANDLE_BASE;
export const toHandle = (offset) => (offset - HANDLE_BASE) & 0xffff;
const i16 = (v) => (v << 16) >> 16;
export const getI16 = (level, o) => level.view.getInt16(o, true);

// Grid cell of a position: ((y & 0x7F00) >> 1) | ((x >> 8) & 0x7F).
// [WF] MAIN 0x1DD5AE..0x1DD5C5 (new cell), 0x1DD5C7..0x1DD5E1 (old cell).
// y & 0x7F00 has bit 15 clear, so the MOVSX/SAR is a plain shift.
function cellOf(x, y) {
  return (((y & 0x7f00) >> 1) | ((i16(x) >> 8) & 0x7f)) >>> 0;
}
const headOf = (cell) => GRID_BASE + cell * 2;

// Unlink o from its cell list. Shared body of MAIN 0x1DD601..0x1DD634 and
// 0x1DD69B..0x1DD6F4. If prev == 0 the "prev.next" slot is the cell head.
function unlinkFrom(level, o, head) {
  const prev = level.u16(o + 2); // [WF] MAIN 0x1DD601 / 0x1DD6B9
  const slot = prev ? toOffset(prev) : head; // [WF] MAIN 0x1DD60F / 0x1DD6CD
  level.setU16(slot, level.u16(o)); // [WF] MAIN 0x1DD618 / 0x1DD6D6
  const next = level.u16(o); // [WF] MAIN 0x1DD61B / 0x1DD6D9
  if (next) level.setU16(toOffset(next) + 2, level.u16(o + 2)); // [WF] MAIN 0x1DD630 / 0x1DD6F0
  level.setU8(o + 0xa, level.u8(o + 0xa) & 0xfb); // [WF] MAIN 0x1DD634 / 0x1DD6F4
}

// Push o at the head of a cell list. [WF] MAIN 0x1DD63E..0x1DD66C / 0x1DD730..0x1DD764
function linkInto(level, o, head) {
  const self = toHandle(o); // [WF] MAIN 0x1DD640 SUB EBX,0x22013e
  level.setU16(o + 2, 0); // [WF] MAIN 0x1DD646
  const first = level.u16(head); // [WF] MAIN 0x1DD64E
  level.setU16(o, first); // [WF] MAIN 0x1DD651
  if (first) level.setU16(toOffset(first) + 2, self); // [WF] MAIN 0x1DD665
  level.setU16(head, self); // [WF] MAIN 0x1DD669
  level.setU8(o + 0xa, level.u8(o + 0xa) | 4); // [WF] MAIN 0x1DD66C (bit 2 = linked)
}

// MAIN 0x1DD560(obj, x, y, z): move + relink in the 128x128 cell grid.
// x, y, z are the 32-bit stack arguments (callers pass MOVSX'd words).
export function moveObject(level, o, x, y, z) {
  let cx = x & 0xffff;
  let di = y & 0xffff;
  const bx = i16(cx) >> 8; // [WF] MAIN 0x1DD56F..0x1DD575
  const dx = i16(di) >> 8; // [WF] MAIN 0x1DD577..0x1DD57A
  // Clamps test the ORIGINAL bx/dx (not re-derived after a clamp).
  if (bx < 1) cx = 0x7e00; // [WF] MAIN 0x1DD57D..0x1DD583
  if (dx < 1) di = 0x5e00; // [WF] MAIN 0x1DD588..0x1DD58E
  if (bx >= 0x7f) cx = 0x200; // [WF] MAIN 0x1DD593..0x1DD599
  if (dx >= 0x5f) di = 0x200; // [WF] MAIN 0x1DD59E..0x1DD5A4
  const zw = z & (level.build?.id === "dd" ? 0x1fff : 0x0fff); // [WF] MAIN 0x1DD5A9 AND byte [ESP+0x1d],0xf (high byte of the z word); [WF] DD 0x1DFE49: 0x1f
  const newHead = headOf(cellOf(cx, di));
  const oldHead = headOf(cellOf(level.u16(o + 4), level.u16(o + 6)));
  if (newHead !== oldHead) {
    // [WF] MAIN 0x1DD5F3 JZ 0x1DD670: same cell -> no relink (even if not linked)
    if (level.u8(o + 0xa) & 4) unlinkFrom(level, o, oldHead); // [WF] MAIN 0x1DD5FB
    if (!(level.u8(o + 0xa) & 4)) linkInto(level, o, newHead); // [WF] MAIN 0x1DD638
  }
  level.setU16(o + 4, cx); // [WF] MAIN 0x1DD670
  level.setU16(o + 6, di); // [WF] MAIN 0x1DD678
  level.setU16(o + 8, zw); // [WF] MAIN 0x1DD67C
}

// MAIN 0x1DD700(obj, x, y, z): link (if not linked) and set position, no clamp, no z mask.
export function placeObject(level, o, x, y, z) {
  if (level.build?.id === "dd") {
    // DD 0x1DFFA0 adds the map clamp of 0x1DD560 (on the zero-extended high bytes) and the
    // z high-byte mask; the link and stores then use the clamped values.
    const bx = (x & 0xffff) >> 8, dy = (y & 0xffff) >> 8; // [WF] DD 0x1DFFAF..0x1DFFBE (XOR EDX; MOV DX; SAR 8)
    if (bx < 1) x = 0x7e00; // [WF] DD 0x1DFFC1..0x1DFFC7
    if (dy < 1) y = 0x5e00; // [WF] DD 0x1DFFCC..0x1DFFD2
    if (bx >= 0x7f) x = 0x200; // [WF] DD 0x1DFFD7..0x1DFFDD
    if (dy >= 0x5f) y = 0x200; // [WF] DD 0x1DFFE2..0x1DFFE8
    z &= 0x0fff; // [WF] DD 0x1DFFED..0x1DFFF7 AND byte [ESP+0x1D],0xF
  }
  if (!(level.u8(o + 0xa) & 4)) {
    // [WF] MAIN 0x1DD705; x is zero-extended here (0x1DD717), same cell either way
    const cell = (((y & 0x7f00) >>> 1) | (((x & 0xffff) >> 8) & 0x7f)) >>> 0;
    linkInto(level, o, headOf(cell));
  }
  level.setU16(o + 4, x & 0xffff); // [WF] MAIN 0x1DD76C
  level.setU16(o + 6, y & 0xffff); // [WF] MAIN 0x1DD774
  level.setU16(o + 8, z & 0xffff); // [WF] MAIN 0x1DD77C
}

// MAIN 0x1DD690(obj): unlink if linked.
export function unlinkObject(level, o) {
  if (!(level.u8(o + 0xa) & 4)) return; // [WF] MAIN 0x1DD695
  unlinkFrom(level, o, headOf(cellOf(level.u16(o + 4), level.u16(o + 6))));
}

// MAIN 0x1DD2A0(obj): unlink, then kind byte +0x18 = 0 (free slot).
export function freeObject(level, o) {
  unlinkObject(level, o); // [WF] MAIN 0x1DD2A5
  level.setU8(o + 0x18, 0); // [WF] MAIN 0x1DD2B1
}

// MAIN 0x1DD2C0(obj): frame = FRA[frame].next; return FRA[frame].flags.hi & 1.
// FRA base is the dword at 0x209368 (outside the block), records of 8 bytes;
// [PROVEN] it points at an exact copy of the decoded HFRA-0.ANI (ledger).
export function advanceFrame(level, ctx, o) {
  const next = ctx.anim.frameNext(level.u16(o + 0x10)); // [WF] MAIN 0x1DD2C7..0x1DD2DA (+6)
  level.setU16(o + 0x10, next); // [WF] MAIN 0x1DD2DE
  return ctx.anim.frameLast(next) ? 1 : 0; // [WF] MAIN 0x1DD2F1..0x1DD2F4 (+5 & 1)
}

// MAIN 0x1D9420(x, y, z): first free effect slot (+0x18 == 0), init, link.
// Returns a level offset, or 0 (the original returns NULL) when all 256 are used.
export function allocEffect(level, x, y, z) {
  for (let e = EFFECTS; e < EFFECT_END; e += EFFECT_SIZE) {
    if (level.u8(e + 0x18) !== 0) continue; // [WF] MAIN 0x1D942E
    level.setU16(e + 4, x & 0xffff); // [WF] MAIN 0x1D9438
    level.setU16(e + 6, y & 0xffff); // [WF] MAIN 0x1D9440
    level.setU16(e + 8, z & 0xffff); // [WF] MAIN 0x1D9448
    level.setU8(e + 0x18, 3); // [WF] MAIN 0x1D9455
    level.setU16(e + 0xa, 0); // [WF] MAIN 0x1D945E (word: clears +0xa and +0xb)
    level.setU16(e + 0x10, 0); // [WF] MAIN 0x1D9465
    level.setU16(e + 0x12, 0xffff); // [WF] MAIN 0x1D946C
    // [WF] MAIN 0x1D944C..0x1D9472: placeObject with MOVSX of the stored words
    placeObject(level, e, getI16(level, e + 4), getI16(level, e + 6), getI16(level, e + 8));
    return e;
  }
  return 0; // [WF] MAIN 0x1D9489
}

// MAIN 0x1EE8E0(x, y, z, a4, a5, a6, a7, a8): spawn a projectile/effect.
export function spawnEffect(level, x, y, z, a4, a5, a6, a7, a8) {
  const e = allocEffect(level, i16(x), i16(y), i16(z)); // [WF] MAIN 0x1EE8E0..0x1EE8F2 (MOVSX words)
  if (!e) return 0; // [WF] MAIN 0x1EE8FE
  level.setU8(e + 0x1a, a4 & 0xff); // [WF] MAIN 0x1EE904
  level.setU8(e + 0x1b, a5 & 0xff); // [WF] MAIN 0x1EE90B
  level.setU16(e + 0x14, a6 & 0xff); // [WF] MAIN 0x1EE90E..0x1EE914 (byte zero-extended)
  level.setU8(e + 0x19, a8 & 0xff); // [WF] MAIN 0x1EE91C
  level.setU16(e + 0x1c, a7 & 0xffff); // [WF] MAIN 0x1EE923
  return e;
}

// DD 0x1F18F0: the same spawn, plus +0x16 = the DD-only word [0x21EE20] when the alloc succeeded
// ([WF] DD 0x1F1937..0x1F193D). tag() reads that word.
export function spawnEffectTagged(level, tag, x, y, z, a4, a5, a6, a7, a8) {
  const e = spawnEffect(level, x, y, z, a4, a5, a6, a7, a8);
  if (e) level.setU16(e + 0x16, tag() & 0xffff); // [WF] DD 0x1F1937..0x1F193D
  return e;
}

// MAIN 0x1E4090(ped, n): aim error from ped bytes +0x50/+0x51 (signed IDIV, truncates).
export function aimError(level, ped, n) {
  const lo = level.u8(ped + 0x50); // [WF] MAIN 0x1E40A0
  const d = i16(level.u8(ped + 0x51) - lo); // [WF] MAIN 0x1E409D..0x1E40A3 (16-bit SUB)
  if (d === 0) return 0; // [WF] MAIN 0x1E40A6
  const num = Math.imul(n & 0xffff, d); // [WF] MAIN 0x1E40B9 / 0x1E40D9
  const den = d < 0 ? lo : 0xff - lo; // [WF] MAIN 0x1E40BE / 0x1E40C3..0x1E40CF
  if (den === 0) throw new RangeError("0x1E4090 divide by zero (would fault)");
  return Math.trunc(num / den) | 0; // [WF] MAIN 0x1E40E1 IDIV
}

// MAIN 0x1EE930(obj): consume impact flags +0x0C; any of 0xD9 in the low byte zeroes the timer.
export function consumeHits(level, o) {
  const hits = level.u16(o + 0xc); // [WF] MAIN 0x1EE934
  if (!hits) return;
  level.setU16(o + 0xc, 0); // [WF] MAIN 0x1EE93D
  if (hits & 0xd9) level.setU16(o + 0x14, 0xffff); // [WF] MAIN 0x1EE943..0x1EE948
}

// MAIN 0x1C4390(id, obj): positional sound request. Writes nothing in the level
// block; it may write the sound queue at 0x215C1C (outside) via 0x1EC810.
export function playSound(level, ctx, id, o) {
  const player = ctx.outside.player(); // [WF] MAIN 0x1C43D2 etc: i16 [0x214B46]
  const groupOf = (pedLinear) => Math.trunc(Math.trunc(pedLinear / PED_SIZE) / 8); // [WF] MAIN 0x1C43C3..0x1C43CF
  let own = false;
  const kind = level.u8(o + 0x18); // [WF] MAIN 0x1C4396; jump table 0x1C4374 (kinds 0..5)
  if (kind === 1) own = groupOf(o - PEDS) === player; // [WF] MAIN 0x1C43B1
  else if (kind === 3 || kind === 4) {
    const h = level.u16(o + (kind === 3 ? 0x1c : 0x20)); // [WF] MAIN 0x1C43E6 / 0x1C442C
    if (h) own = groupOf(toOffset(h) - PEDS) === player;
  }
  const vx = ctx.outside.viewX(); // [WF] MAIN 0x1C4471 u16 [0x218030]
  const vy = ctx.outside.viewY(); // [WF] MAIN 0x1C4480 u16 [0x218032]
  const sx = i16(level.u16(o + 4) - (vx << 7)); // [WF] MAIN 0x1C4477..0x1C448F
  const sy = i16(level.u16(o + 6) - (vy << 7)); // [WF] MAIN 0x1C4486..0x1C4492
  const across = (sx - sy) >> 3; // [WF] MAIN 0x1C4495..0x1C4497, 0x1C44B0
  const down = ((Math.trunc((sx + sy) / 2) - getI16(level, o + 8)) >> 3) + 0x10; // [WF] MAIN 0x1C4499..0x1C44AD
  const visible = i16(across) >= -0x200 && i16(across) < 0x400 && i16(down) >= -0x190 && i16(down) < 0x320; // [WF] MAIN 0x1C44B8..0x1C44D5
  if (!visible && !own) return; // [WF] MAIN 0x1C44D7
  queueSound(ctx, id & 0xff, 0x7f); // [WF] MAIN 0x1C44DE..0x1C44E5
}

// MAIN 0x1EC810(id, volume): queue bytes at 0x215C1C + 2*id (flag, volume), outside the block.
function queueSound(ctx, id, vol) {
  if (!ctx.outside.soundEnabled(id)) return; // [WF] MAIN 0x1EC81D..0x1EC82B byte [[0x209380]+id*32+0x1E]
  const q = ctx.outside.soundQueue; // Uint8Array view of 0x215C1C.. (2 bytes per id)
  if (q[id * 2] && !(vol > q[id * 2 + 1])) return; // [WF] MAIN 0x1EC82F..0x1EC83E
  q[id * 2 + 1] = vol; // [WF] MAIN 0x1EC842 / 0x1EC852
  q[id * 2] = 1; // [WF] MAIN 0x1EC848 / 0x1EC858
}
