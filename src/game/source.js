// A picked folder is either the CD's contents (SYNDICAT/, DATADISK/, SB16/...) or one game directory
// (MAIN.EXE, INTRO.EXE, DATA/). The latter is presented under the chosen game's path (e.g. DATADISK/...),
// so the loaders see the CD layout; MAIN.EXE then tells whether it is the game that was chosen.
export function folderSource(folder, dir) {
  if (folder.has(`${dir}/MAIN.EXE`) || !folder.has("MAIN.EXE")) return folder;
  const files = new Map([...folder.files].map(([k, v]) => [`${dir}/${k}`, v]));
  const strip = (p) => p.toUpperCase().replace(`${dir}/`, "");
  return { name: folder.name, files, has: (p) => files.has(p.toUpperCase()), raw: (p) => folder.raw(strip(p)), get: (p) => folder.get(strip(p)) };
}

