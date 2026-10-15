// Original files the simulation reads, decoded from the user's disc. Each is a
// [PROVEN] exact copy of what MAIN keeps on its heap (docs/evidence/ledger.md):
// HSTA-0.ANI [0x209378], HFRA-0.ANI [0x209368], HELE-0.ANI [0x209370],
// SOUND-0.TAB [0x209380] (+0x1E unchanged), COL01.DAT [0x214AF0],
// HBLK01.DAT [0x209390], MAPnn.DAT from byte 12 [0x209388]; HPOINTER.TAB at
// [0x209338] after the load pass 0x1DBC90 (offsets relocated, heights 0x20).
export async function loadAssets(disc, root = "SYNDICAT/DATA") {
  const maps = new Map();
  for (const path of disc.files.keys()) {
    const m = path.match(new RegExp(`^${root}/MAP(\\d+)\\.DAT$`));
    if (m) maps.set(Number(m[1]), await disc.get(path));
  }
  return {
    sta: await disc.get(`${root}/HSTA-0.ANI`),
    fra: await disc.get(`${root}/HFRA-0.ANI`),
    ele: await disc.get(`${root}/HELE-0.ANI`),
    sounds: await disc.get(`${root}/SOUND-0.TAB`),
    col: await disc.get(`${root}/COL01.DAT`),
    hblk: await disc.get(`${root}/HBLK01.DAT`),
    pointerTab: await disc.get(`${root}/HPOINTER.TAB`),
    map: (id) => {
      if (!maps.has(id)) throw new RangeError(`MAP${String(id).padStart(2, "0")}.DAT not in ${root}`);
      return maps.get(id);
    },
  };
}
