// [WF] DRAFT (subagent, static port): American Revolt (DATADISK MAIN.EXE) save
// files and the debrief's recovered-weapon submission, transcribed from the
// disassembly of game/flat/DD_MAIN.canon.bin (canonical-boot linear addresses).
// Every rule is [WF]; nothing here is replayed against a live dump yet.
//
// Save files (menus.js slotName1EC570 / load1EC380 / save1EC450 call these on DD):
//   0x1EF270(slot)              load  (base 0x1EC380)
//   0x1EF390(name, slot)        save  (base 0x1EC450)
//   0x1EF4E0(dst, flag, slot)   slot name for the list (base 0x1EC570)
// Path: sprintf(buf, "%s/%02.2d.gam" (DD 0x20B504), "c:/synd/save2" (DD 0x218208), slot)
// (DD 0x1F3DC2), opened through DD 0x1D06B0 (= base 0x1CF110: mode 0x202 read,
// 0x222 creat 0x1C0 + setmode + sopen). The open-failure errno path is the
// Watcom translator DD 0x1F5E33 (identical to base 0x1F2DA1, globals through g),
// so the caller's openFailed (menus.js) applies unchanged.
// DD file layout (DD 0x1EF2AC..0x1EF371 / 0x1EF401..0x1EF4C6), 39,412 bytes:
//   name 0x14, [0x20CB94] 4, player records 9 x 0x42D (0x2595), 0x20CC1C 0x1F4,
//   0x20F474 0x2724, 0x20D000 0x2286, 0x20CE14 0x1E9, and the DD-only backup
//   blocks 0x2143F0 0x2724, 0x211F7C 0x2286, 0x211D90 0x1E9, then 0x21B438 4.
// Integer-only and DOM-free.
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
const i32 = (m, a) => m.view.getInt32(m.offset(a, 4), true);

// [WF] DD 0x1EF2BC..0x1EF371 (load) / 0x1EF411..0x1EF4C6 (save): the ranges after the 0x14-byte name.
export const ddSaveRanges = (m) => [
  [m.dg.d20cb94, 4], // [WF] DD 0x1EF2BC / 0x1EF411
  [m.g.x2124cc, 0x2595], // [WF] DD 0x1EF2CC / 0x1EF421 (9 records x 0x42D)
  [m.g.x2093cc, 0x1f4], // [WF] DD 0x1EF2DF / 0x1EF434 (0x20CC1C)
  [m.g.x20bc24, 0x2724], // [WF] DD 0x1EF2F2 / 0x1EF447 (0x20F474)
  [m.g.x2097b0, 0x2286], // [WF] DD 0x1EF305 / 0x1EF45A (0x20D000)
  [m.g.x2095c4, 0x1e9], // [WF] DD 0x1EF318 / 0x1EF46D (0x20CE14)
  [m.dg.d2143f0, 0x2724], // [WF] DD 0x1EF32B / 0x1EF480 backup (swapped in by the DD map entry 0x1DE6ED)
  [m.dg.d211f7c, 0x2286], // [WF] DD 0x1EF33E / 0x1EF493 backup (swapped in by the DD map entry 0x1DE6ED)
  [m.dg.d211d90, 0x1e9], // [WF] DD 0x1EF351 / 0x1EF4A6 backup (swapped in by the DD map entry 0x1DE6ED)
  [m.g.x214ad4, 4], // [WF] DD 0x1EF364 / 0x1EF4B9 (0x21B438)
];
export const DD_SAVE_SIZE = 0x14 + 4 + 0x2595 + 0x1f4 + 0x2724 + 0x2286 + 0x1e9 + 0x2724 + 0x2286 + 0x1e9 + 4; // 39,412
export const ddSavePath = (slot) => `c:/synd/save2/${String(slot).padStart(2, "0")}.gam`; // [WF] DD 0x20B504 / 0x218208

// io: { read(slot, path) -> bytes | null, write(slot, bytes, path) -> bool, fail(slot) (errno path), reader(bytes) }
// 0x1EF270(slot): load. The name goes to the player records first and is overwritten by them.
export function load1EF270(m, io, slot) {
  const f = io.read(slot, ddSavePath(slot)); // [WF] DD 0x1EF274..0x1EF2A6 open 0x202
  if (!f) { io.fail(slot); return false; } // [WF] DD 0x1EF2A4 JLE (0x1D06B0 -> -1)
  const rd = io.reader(f);
  rd(m, m.g.x2124cc, 0x14); // [WF] DD 0x1EF2AC..0x1EF2B4
  for (const [a, n] of ddSaveRanges(m)) rd(m, a, n); // [WF] DD 0x1EF2BC..0x1EF371
  return true; // [WF] DD 0x1EF375 close
}
// 0x1EF390(name, slot): save. Unlike base 0x1EC47E (money > 30000 only), DD
// always takes 10 % off the money first (DD 0x1EF394..0x1EF3D7, no compare).
export function save1EF390(m, io, name, slot) {
  const r = m.g.x2124cc + Math.imul(m.i16(m.g.x214b46), m.build.player.stride); // [WF] DD 0x1EF394..0x1EF39B MOVSX, IMUL 0x42D
  const money = u32(m, r);
  setU32(m, r, money - Math.trunc((Math.imul(money, 10) >>> 0) / 100)); // [WF] DD 0x1EF3A1..0x1EF3D7 (32-bit wrap, unsigned DIV)
  const out = new Uint8Array(DD_SAVE_SIZE);
  let o = 0;
  const put = (a, n) => { for (let i = 0; i < n; i++) out[o++] = m.u8(a + i); };
  put(name, 0x14); // [WF] DD 0x1EF401..0x1EF409
  for (const [a, n] of ddSaveRanges(m)) put(a, n); // [WF] DD 0x1EF411..0x1EF4C6
  return io.write(slot, out, ddSavePath(slot)); // [WF] DD 0x1EF3E5..0x1EF3FB open 0x222 (creat failures not modelled, as base)
}
// 0x1EF4E0(dst, flag, slot): slot name. *flag is a stack local of the caller
// (dispatcher 0x1EE921 / load-save 0x1DD7B5: dead stack, outside the compared
// region); it is returned: the 4 bytes after the name ([0x20CB94] of the save)
// when the file opens, 2 when the name is empty, else undefined (unchanged).
export function slotName1EF4E0(m, io, dst, slot, emptyName) {
  let flag;
  m.setU8(dst, 0); // [WF] DD 0x1EF4FE
  const f = io.read(slot, ddSavePath(slot)); // [WF] DD 0x1EF501..0x1EF51F
  if (f) {
    const rd = io.reader(f);
    rd(m, dst, 0x14); // [WF] DD 0x1EF521..0x1EF52A
    // [WF] DD 0x1EF52D..0x1EF53A read(fd, flag, 4): the dword after the name (a short file leaves *flag partly old: undefined here)
    if (f.length >= 0x18) flag = (f[0x14] | (f[0x15] << 8) | (f[0x16] << 16) | (f[0x17] << 24)) >>> 0;
  } else io.fail(slot); // [WF] DD 0x1EF51F open -> -1
  if (m.u8(dst) === 0) { emptyName(dst); flag = 2; } // [WF] DD 0x1EF546..0x1EF568 strcpy "EMPTY", *flag := 2
  m.setU8(dst + 0x13, 0); // [WF] DD 0x1EF56B
  return flag;
}

// ------------------------------------------------------------ recovered weapons (debrief entry)
// Base 0x1CD06A..0x1CD733 = DD 0x1CE72D..0x1CED10: for each of the 4 team
// slots with a live agent, each of its 8 weapon slots holding a weapon type
// whose research progress word is -1 or 0 and whose cost dword is negative
// (not researched yet) is submitted to research and taken from the agent.
// The DD loop body (0x1CE848..0x1CECF4) makes the same writes as base
// 0x1CD1C9..0x1CD711 modulo addresses and the 0x42D stride (live graph
// 0x20CE1D = g.x2095cd, item graph 0x20F487 = g.x20bc37, commit DD 0x1ECFC0 =
// base 0x1EA1C0); it does not touch the DD-only backup blocks.
// commit(m): the research commit 0x1EA1C0 (research-commit.js).
// Returns true when a weapon was submitted ([EBP-4] := 1, base 0x1CD1EC / DD 0x1CE86A).
export function submitRecovered(m, commit) {
  let submitted = false;
  const P = m.g.x2124cc;
  const p = Math.imul(m.i16(m.g.x214b46), m.build.player.stride); // [WF] MAIN 0x1CD06D..; DD 0x1CE72D..0x1CE734 IMUL 0x42D
  for (let i = 0; i < 4; i++) { // [WF] MAIN 0x1CD06A / 0x1CD728..0x1CD733; DD 0x1CED05..0x1CED10
    const s = () => p + 40 * m.u8(m.g.x214ad4 + i);
    if (m.u8(P + 0x124 + s()) === 0 || m.i16(P + 0x11e + s()) <= 0) continue; // [WF] MAIN 0x1CD0B0..0x1CD0C5; DD 0x1CE75D..0x1CE772
    for (let k = 0; k < 8; k = (k + 1) & 0xff) { // [WF] MAIN 0x1CD0CB / 0x1CD717..0x1CD722; DD 0x1CE778 / 0x1CECF4..0x1CECFF (byte counter)
      const t = m.u16(P + 0x127 + s() + 4 * k); // [WF] MAIN 0x1CD11D; DD 0x1CE7BB
      if (t === 0) continue; // [WF] DD 0x1CE7C2
      const e = Math.imul(t - 1, 0x1f5); // [WF] MAIN 0x1CD12D..0x1CD136; DD 0x1CE7D3
      if (m.i16(m.g.x20bc35 + e) !== -1 && m.u16(m.g.x20bc35 + e) !== 0) continue; // [WF] MAIN 0x1CD13C..0x1CD150; DD 0x1CE7DA..0x1CE7EE
      if (i32(m, m.g.x20bc25 + e) >= 0) continue; // [WF] MAIN 0x1CD1BB..0x1CD1C3; DD 0x1CE83A..0x1CE842
      submit(m, e, t - 1, commit); // [WF] MAIN 0x1CD1C9..0x1CD620; DD 0x1CE848..0x1CEC26
      submitted = true; // [WF] MAIN 0x1CD1EC; DD 0x1CE86A
      const a = s() + 4 * k; // [WF] MAIN 0x1CD625..0x1CD681; DD 0x1CEC2C..0x1CEC75 remove, revisit this index
      m.setU16(P + 0x127 + a, 0); m.setU16(P + 0x125 + a, 0);
      k = (k - 1) & 0xff;
      for (let c = 0; c < 7; c++) { // [WF] MAIN 0x1CD686..0x1CD711; DD 0x1CEC7A..0x1CECF2 shift the empty slot towards the end
        const b = s() + 4 * c;
        const id = m.u16(P + 0x127 + b);
        if (id !== 0) continue;
        m.setU16(P + 0x127 + b, m.u16(P + 0x12b + b)); m.setU16(P + 0x12b + b, id);
        m.setU16(P + 0x125 + b, m.u16(P + 0x129 + b)); m.setU16(P + 0x129 + b, id);
      }
    }
  }
  return submitted;
}
// Weapon index idx (record offset e = idx * 0x1F5): cost made positive,
// progress and flag reset, then one 600 step on the first empty word of the
// research graph (the live one at g.x2095cd when idx is the item being
// researched, else the item's own at +0x13).
function submit(m, e, idx, commit) {
  setU32(m, m.g.x20bc25 + e, -i32(m, m.g.x20bc25 + e)); // [WF] MAIN 0x1CD1C9..0x1CD1CE; DD 0x1CE848..0x1CE84C
  m.setU16(m.g.x20bc35 + e, 0); // [WF] MAIN 0x1CD1D6; DD 0x1CE854
  m.setU8(m.g.x20be18 + e, 0); // [WF] MAIN 0x1CD1DD; DD 0x1CE85B
  const live = idx === m.u8(m.g.x2095c6); // [WF] MAIN 0x1CD1E7..0x1CD1F1; DD 0x1CE861..0x1CE86F
  const base = live ? m.g.x2095cd : m.g.x20bc37 + e;
  for (let j = 0; j < 10; j++) for (let b = 0; b < 0x18; b++) { // [WF] MAIN 0x1CD1FD.. / 0x1CD38E..; DD 0x1CE875..0x1CE9E4 / 0x1CE9EF..0x1CEC26
    const a = base + 48 * j + 2 * b;
    if (m.u16(a) !== 0) continue;
    if (j === 0 && b === 0) m.setU16(base, 0x258); // [WF] DD 0x1CE8A7 / 0x1CEA65
    else if (b !== 0) m.setU16(a, m.u16(a - 2) + 0x258); // [WF] DD 0x1CE8D0..0x1CE8DD / 0x1CEAD7..0x1CEAE5
    else m.setU16(a, m.u16(base + 48 * (j - 1) + 46) + 0x258); // [WF] DD 0x1CE8F9..0x1CE916 / 0x1CEB53..0x1CEB73
    if (m.i16(a) >= 0x960) { // [WF] DD 0x1CE934..0x1CE93E / 0x1CEBD3..0x1CEBDD (signed)
      m.setU16(m.g.x20bc35 + e, 0x960); // [WF] DD 0x1CE99D / 0x1CEBEA
      const d = m.u8(m.g.x20be17 + e); // [WF] DD 0x1CE997 / 0x1CEBE4 dependent item
      if (d !== 0 && m.i16(m.g.x20bc35 + Math.imul(d, 0x1f5)) === -1) m.setU16(m.g.x20bc35 + Math.imul(d, 0x1f5), 0); // [WF] DD 0x1CE9A4..0x1CE9C3 / 0x1CEBF1..0x1CEC0D
      if (live) commit(m); // [WF] MAIN 0x1CD360; DD 0x1CE9CA CALL 0x1ECFC0
    }
    return;
  }
}
