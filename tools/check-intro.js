// Pixel check of the intro port (src/game/intro.js) against frames dumped live from INTRO.EXE by
// tools/probes/intro-frames.mjs: back buffer (64000 bytes, indexed) and palette shadow (768 bytes,
// 6-bit) at the screen copy of each dumped frame.
//   node tools/check-intro.js <dir> [--root SYNDICAT] [--lang 0]
import "./lib/memgz.js";
import { readFileSync, readdirSync } from "node:fs";
import { Disc } from "../src/disc.js";
import { playIntro } from "../src/game/intro.js";
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args.splice(i, 2)[1] : d; };
const dirRoot = opt("--root", "SYNDICAT"), lang = Number(opt("--lang", "0"));
const [dir] = args;
const want = new Map(readdirSync(dir).filter((f) => /^f\d+\.px$/.test(f)).map((f) => [Number(f.slice(1, 5)), f]));
const disc = new Disc(new Uint8Array(readFileSync("game/CD/Syndicate.bin")));
const get = (n) => disc.get(`${dirRoot}/DATA/${n}`);
let frame = 0, bad = 0, checked = 0, clock = 0; // simulated host clock (ms): decode takes no time
await playIntro({
  exe: await disc.raw(`${dirRoot}/INTRO.EXE`), dat: await get("INTRO.DAT"), font: { tab: await get("MFNT-0.TAB"), dat: await get("MFNT-0.DAT") }, lang,
  host: {
    draw(px, rgb, blank, n) {
      if (blank === false && n === undefined) {} // second draw of a palette frame (refresh on)
      if (n === undefined) return;
      if (!want.has(n)) return;
      const live = readFileSync(`${dir}/${want.get(n)}`), pal = readFileSync(`${dir}/${want.get(n).replace(".px", ".pal")}`);
      let dp = 0, dc = 0;
      for (let i = 0; i < 64000; i++) if (live[i] !== px[i]) dp++;
      for (let i = 0; i < 768; i++) if ((pal[i] & 63) !== (rgb[i] >> 2)) dc++;
      console.log(`frame ${n}: ${dp} pixels differ, ${dc} palette bytes differ`);
      checked++; if (dp || dc) bad++;
    },
    now: () => clock, wait: async (ms) => { clock += ms; }, skipped: () => checked === want.size,
  },
});
console.log(`${checked} frames checked, ${bad} differ`);
process.exitCode = bad || checked !== want.size ? 1 : 0;
