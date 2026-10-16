// Original files the simulation reads, decoded from the user's disc. Each is a
// [PROVEN] exact copy of what MAIN keeps on its heap (docs/evidence/ledger.md):
// HSTA-0.ANI [0x209378], HFRA-0.ANI [0x209368], HELE-0.ANI [0x209370],
// SOUND-0.TAB (DD: SOUND-D.TAB) [0x209380] (+0x1E unchanged), COL01.DAT [0x214AF0],
// HBLK01.DAT [0x209390], MAPnn.DAT from byte 12 [0x209388]; HPOINTER.TAB at
// [0x209338] after the load pass 0x1DBC90 (offsets relocated, heights 0x20).
//
// With exe (a mainImage), the names come from the EXE's mission file table (0x207F38, 0x2C-byte
// records: 2 col, 3 hblk, 6 hfra, 7 hele, 8 hsta, 11 sound tab): American Revolt names
// data/sound-d.tab there ([STATIC] DD 0x20B904, record 11 of its table 0x20B720) where the base game
// names data/sound-0.tab; the DATADISK root holds both files and they differ (sound 18 has
// priority 0 in SOUND-0.TAB, 109 in SOUND-D.TAB; [PROVEN] by the dd-aim-c38 trace, ledger).
export function missionFileName(exe, k) {
  let a = exe.g.x207f38 + 0x2c * k, s = "";
  for (let c = exe.u8(a); c !== 0; c = exe.u8(++a)) s += String.fromCharCode(c);
  return s.replace(/^data\//, "").toUpperCase();
}
export async function loadAssets(disc, root = "SYNDICAT/DATA", exe = null) {
  const name = (k, fallback) => (exe ? missionFileName(exe, k) : fallback);
  const maps = new Map();
  for (const path of disc.files.keys()) {
    const m = path.match(new RegExp(`^${root}/MAP(\\d+)\\.DAT$`));
    if (m) maps.set(Number(m[1]), await disc.get(path));
  }
  return {
    sta: await disc.get(`${root}/${name(8, "HSTA-0.ANI")}`),
    fra: await disc.get(`${root}/${name(6, "HFRA-0.ANI")}`),
    ele: await disc.get(`${root}/${name(7, "HELE-0.ANI")}`),
    sounds: await disc.get(`${root}/${name(11, "SOUND-0.TAB")}`),
    col: await disc.get(`${root}/${name(2, "COL01.DAT")}`),
    hblk: await disc.get(`${root}/${name(3, "HBLK01.DAT")}`),
    pointerTab: await disc.get(`${root}/HPOINTER.TAB`),
    map: (id) => {
      if (!maps.has(id)) throw new RangeError(`MAP${String(id).padStart(2, "0")}.DAT not in ${root}`);
      return maps.get(id);
    },
  };
}
