import { readFile } from "node:fs/promises";
import { Disc } from "../src/disc.js";
import {
  table,
  sprite,
  tiles,
  map,
  font,
  lbm,
  animations,
  frameElements,
} from "../src/decoders/graphics.js";
import { soundTable, voc, timbres } from "../src/decoders/audio.js";
import { Flic } from "../src/decoders/flic.js";
const disc = new Disc(
  await readFile(process.argv[2] || "game/CD/Syndicate.bin"),
);
const totals = {
  files: 0,
  compressed: 0,
  sprites: 0,
  maps: 0,
  movieFrames: 0,
  sounds: 0,
  animations: 0,
};
const errors = [];
for (const entry of disc.entries) {
  try {
    const raw = await disc.raw(entry.path),
      b = await disc.get(entry.path);
    totals.files++;
    if (raw[0] === 82 && raw[1] === 78 && raw[2] === 67) totals.compressed++;
    const name = entry.name,
      dir = entry.path.slice(0, -name.length);
    if (/^(?:HSPR|HPOINTER|MSPR|MFNT).*\.TAB$/.test(name)) {
      const dat = await disc.get(entry.path.replace(/TAB$/, "DAT"));
      for (const row of table(b)) {
        sprite(
          dat,
          row,
          name.startsWith("MSPR")
            ? "menu"
            : name.startsWith("MFNT")
              ? "font"
              : "planar",
        );
        totals.sprites++;
      }
    }
    if (/^HBLK/.test(name)) tiles(b);
    if (/^MAP\d+\.DAT$/.test(name)) {
      map(b);
      totals.maps++;
    }
    if (/^HFNT/.test(name)) font(b);
    if (/\.LBM$/.test(name)) lbm(b);
    if (b.length > 12 && b[4] === 18 && b[5] === 175) {
      const movie = new Flic(b);
      for (let i = 0; i < movie.count; i++) {
        movie.seek(i);
        totals.movieFrames++;
      }
    }
    if (/^(?:ISNDS|[G]?SOUND).*\.TAB$/.test(name)) {
      const dat = await disc.get(entry.path.replace(/TAB$/, "DAT"));
      for (const row of soundTable(b, dat)) {
        voc(dat.subarray(row.offset, row.offset + row.length));
        totals.sounds++;
      }
    }
    if (/\.(AD|OPL)$/.test(name)) timbres(b);
    if (/^HSTA.*\.ANI$/.test(name)) {
      const suffix = name.slice(4),
        a = animations(
          b,
          await disc.get(dir + "HFRA" + suffix),
          await disc.get(dir + "HELE" + suffix),
        );
      for (let i = 0; i < a.frames.length; i++) {
        frameElements(a, i);
        totals.animations++;
      }
    }
  } catch (e) {
    errors.push(`${entry.path}: ${e.message}`);
  }
}
console.log(JSON.stringify(totals, null, 2));
if (errors.length) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else console.log("All original assets passed decoding and bounds checks.");
