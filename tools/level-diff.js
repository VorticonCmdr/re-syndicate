// Compare the live level block of a running canonical boot with the decoded
// GAME*.DAT files: rank every level of a root by matching bytes, then break
// the best (or a named) level's differences down by documented section.
//   node tools/level-diff.js [GAME01] [--root SYNDICAT/DATA] [--image game/CD/Syndicate.bin]
import { readFile } from "node:fs/promises";
import { Disc } from "../src/disc.js";
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : fallback;
};
const root = option("--root", "SYNDICAT/DATA");
const image = option("--image", "game/CD/Syndicate.bin");
const api = option("--api", "http://127.0.0.1:8386");
const base = Number(option("--base", "0x218138")); // [PROVEN] level block, ledger
const size = 116010;
const response = await fetch(`${api}/api/v1/memory/${base}/${size}`);
if (!response.ok) throw new Error(`Memory read failed: ${response.status}`);
const live = new Uint8Array(await response.arrayBuffer());
const disc = new Disc(new Uint8Array(await readFile(image)));
const levels = [...disc.files.keys()].filter((p) => p.startsWith(`${root}/GAME`) && p.endsWith(".DAT"));
const ranked = [];
for (const path of levels) {
  const game = await disc.get(path);
  let same = 0;
  for (let i = 0; i < size; i++) if (live[i] === game[i]) same++;
  ranked.push({ path, same });
}
ranked.sort((a, b) => b.same - a.same);
console.log(ranked.slice(0, 3).map((r) => `${r.path} ${r.same}/${size}`).join("\n"));
const chosen = args[0] ? `${root}/${args[0].toUpperCase().replace(/\.DAT$/, "")}.DAT` : ranked[0].path;
const game = await disc.get(chosen);
// Section starts from docs/game-data.md (layout is a lead, not a tag).
const sections = [
  [0, "header"], [6, "grid"], [32774, "refbase"], [32776, "peds"], [56328, "vehicles"],
  [59016, "objects"], [71016, "weapons"], [89448, "effects"], [97128, "scenarios"],
  [113512, "unknown448"], [113960, "mapmeta"], [113974, "objectives/tail"],
];
const report = {};
for (let i = 0; i < size; i++)
  if (live[i] !== game[i]) {
    const name = sections.findLast(([start]) => start <= i)[1];
    const row = (report[name] ??= { count: 0, first: [] });
    row.count++;
    if (row.first.length < 6) row.first.push(`${i}:${game[i]}>${live[i]}`);
  }
console.log(`\n${chosen} vs live block at 0x${base.toString(16)}:`);
console.log(report);
