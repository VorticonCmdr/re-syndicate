// [WF] DRAFT (drafts/team2 research fork + drafts/menus2, merged in
// drafts/integrate2): the research-day commit 0x1EA1C0. A leaf module (no
// imports) so screens.js, exit.js, team.js, research.js and menus.js can all
// call the one implementation without an import cycle. Static transcription of
// /flat/MAIN.canon.bin; NOT confirmed live (no recording reaches it).
// DOM-free, integer-only.
//
// 0x2095C4 u8 state (2 idle, 1 = commit pending), 0x2095C5 u8 kind (1 mods
// table 0x2097B0, 2 equip table 0x20BC24), 0x2095C6 u8 item, 0x2095C7 i32
// funding step, 0x2095CB u16 funding unit, 0x2095CD 10x24 u16 edit graph.
const MODS_SIZE = 0x1eb, EQUIP_SIZE = 0x1f5; // GRAPH = g.x2095cd
const i32 = (m, a) => m.view.getInt32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);

// Copy the edit graph back into the item record of the current kind, then
// clear the edit state. ctx is unused (kept for the callers' signature).
export function run1EA1C0(m /* , ctx */) {
  const kind = m.u8(m.g.x2095c5); // [WF] MAIN 0x1EA1C7
  m.setU8(m.g.x2095c4, 2); // [WF] MAIN 0x1EA1CC
  if (kind === 1) { // [WF] MAIN 0x1EA1D2..0x1EA1DA (== 1)
    const slot = Math.imul(m.u8(m.g.x2095c6), MODS_SIZE); // [WF] MAIN 0x1EA212..0x1EA218
    for (let i = 0; i < 10; i++)
      for (let j = 0; j < 24; j++) m.setU16(m.g.x2097ba + slot + i * 48 + j * 2, m.u16(m.g.x2095cd + i * 48 + j * 2)); // [WF] MAIN 0x1EA23D..0x1EA244
  } else if (kind === 2) { // [WF] MAIN 0x1EA1DC..0x1EA1DE
    for (let i = 0; i < 10; i++)
      for (let j = 0; j < 24; j++) {
        const slot = Math.imul(m.u8(m.g.x2095c6), EQUIP_SIZE); // [WF] MAIN 0x1EA290..0x1EA297
        m.setU16(m.g.x20bc37 + slot + i * 48 + j * 2, m.u16(m.g.x2095cd + i * 48 + j * 2)); // [WF] MAIN 0x1EA2BB..0x1EA2C2
        const c = i32(m, m.g.x20bc25 + slot); // [WF] MAIN 0x1EA2C9..0x1EA2D5: cost made positive (inside the loop)
        if (c < 0) setU32(m, m.g.x20bc25 + slot, -c);
      }
  }
  m.setU8(m.g.x2095c5, 0); // [WF] MAIN 0x1EA304
  m.setU8(m.g.x2095c6, 0); // [WF] MAIN 0x1EA30A
  setU32(m, m.g.x2095c7, 0xffffffff); // [WF] MAIN 0x1EA310
  m.setU16(m.g.x2095cb, 0); // [WF] MAIN 0x1EA316
  for (let i = 0; i < 10; i++) for (let j = 0; j < 24; j++) m.setU16(m.g.x2095cd + i * 48 + j * 2, 0); // [WF] MAIN 0x1EA320..0x1EA35A
}
