// [WF] Pixel check of drafts/render-menu/render.js against an oracle-menu
// recording made with --frames (default game/traces/menu3):
//   node tools/render-menu-check.js [trace-dir] [--image game/CD/Syndicate.bin] [--dump out-dir] [--verbose]
//
// Per screen, the renderer runs from the dumped data region and the stop
// registers only (no original code). Compared:
//   back:    the back buffer [0x209398] dumped at a stop (screen-specific, see NOTES.md)
//   display: the 320x200 VGA frame (raw framebuffer PNG) through the DAC palette
//            (the entry FLIC's palette, 6-bit -> 8-bit as round(v*255/63)).
// A PNG that contains a colour outside the palette is counted as "torn"
// (the capture caught a partial update) and not compared.
import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { decodePng, encodePng } from "./lib/png.js";
import { Disc } from "../src/disc.js";
import { Flic } from "../src/decoders/flic.js";
import { Machine, DATA_ADDRESS } from "../src/engine/sim/machine.js";
import * as R from "../src/engine/render/menu.js";
import { run1CC840 } from "../src/engine/sim/pacer.js";
import { mouseEvent } from "../src/engine/sim/input.js";
// Mouse events logged between two stops (the recorder stops in the callback 0x1DF2C6).
const eventsBetween = (a, b) => log.filter((r) => r.name === "mouse" && r.seq > a && r.seq < b).map((r) => r.event);

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : fallback; };
const imagePath = opt("--image", "game/CD/Syndicate.bin");
const dumpDir = opt("--dump", null);
const verbose = args.includes("--verbose");
const noEvents = args.includes("--no-events");
const dir = (args.find((a) => !a.startsWith("--")) ?? "game/traces/menu3").replace(/\/$/, "");
const root = "SYNDICAT/DATA";

const disc = new Disc(new Uint8Array(await readFile(imagePath)));
const get = (n) => disc.get(`${root}/${n.toUpperCase()}`);
const files = {};
for (const n of ["mspr-0.tab", "mspr-0.dat", "mmapblk.dat", "mminlogo.dat", "mselect.pal", "mlogos.dat", "col01.dat"]) files[n] = await get(n);
const A = R.menuAssets(files);
const flicCache = new Map();
async function flicLast(name) {
  if (!flicCache.has(name)) {
    const f = new Flic(await get(name));
    const fr = f.seek(f.count - 1);
    flicCache.set(name, { pixels: Uint8Array.from(fr.pixels), colors: Uint8Array.from(fr.colors) });
  }
  return flicCache.get(name);
}
const dac = (colors) => { // 6-bit DAC -> 8-bit as DOSBox renders it (fitted: 24 -> 97, 36 -> 146, 63 -> 255)
  const p = new Uint8Array(768);
  for (let i = 0; i < 256; i++) for (let k = 0; k < 3; k++) p[3 * i + k] = Math.floor(((colors[4 * i + k] & 63) * 255 + 31) / 63);
  return p;
};

const log = JSON.parse(await readFile(`${dir}/menu.json`, "utf8"));
const listing = await readdir(dir);
const mem = async (tag) => new Machine(new Uint8Array(await readFile(`${dir}/${tag}.mem`)));
const u32 = (m, a) => m.view.getUint32(a - DATA_ADDRESS, true);
const exists = (tag, ext) => listing.includes(`${tag}.${ext}`);
// Frame stops in order; menu.json may lag behind the files, so rebuild the
// list from the file names and take registers from the log when present.
const regs = new Map(log.map((r) => [r.seq, r]));
const stops = listing.filter((f) => f.endsWith(".back")).map((f) => f.slice(0, -5)).sort()
  .map((tag) => ({ tag, seq: Number(tag.slice(0, 5)), name: tag.slice(6), row: regs.get(Number(tag.slice(0, 5))) }));

function diff(a, b) { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; }
async function pngRgb(tag) {
  const png = decodePng(await readFile(`${dir}/${tag}.png`));
  const rgb = new Uint32Array(64000);
  for (let i = 0; i < 64000; i++) rgb[i] = (png.rgb[3 * i] << 16) | (png.rgb[3 * i + 1] << 8) | png.rgb[3 * i + 2];
  return rgb;
}
// Rows (0..199) of an indexed frame equal to the PNG through `pal`.
function rowMatch(px, pal, rgb) {
  const ok = new Uint8Array(200);
  for (let y = 0; y < 200; y++) {
    let e = 1;
    for (let x = 0, i = y * 320; x < 320; x++, i++) {
      const k = px[i];
      if (((pal[3 * k] << 16) | (pal[3 * k + 1] << 8) | pal[3 * k + 2]) !== rgb[i]) { e = 0; break; }
    }
    ok[y] = e;
  }
  return ok;
}
// Display model (NOTES.md): the PNG of stop k shows the last presented frame
// at the time the capture's VGA render ran, i.e. iteration k-1 or an earlier
// one (the capture lags by 0..several iterations), and may be torn: rows
// below some line come from a stale/unrelated render. For each PNG take the
// most recent rendered iteration whose rows match the longest prefix.
async function matchDisplay(screen, frames, pngStops, pal, maxLag = 12) {
  for (const t of pngStops) {
    const rgb = await pngRgb(t.tag);
    let best = null;
    for (const f of frames) {
      if (f.seq >= t.seq || t.seq - f.seq > 40) continue;
      const lag = frames.filter((g) => g.seq > f.seq && g.seq < t.seq).length;
      if (lag > maxLag) continue;
      const ok = rowMatch(f.px, pal, rgb);
      let pre = 0; while (pre < 200 && ok[pre]) pre++;
      if (!best || pre > best.pre || (pre === best.pre && lag < best.lag)) best = { pre, lag, f, ok };
    }
    if (!best) continue;
    const r = rep(screen);
    r.dispN++;
    r.lags[best.lag] = (r.lags[best.lag] ?? 0) + 1;
    if (best.pre === 200) r.dispExact++;
    else {
      // torn: (almost) every row below the prefix is wrong; counted separately
      const below = best.ok.subarray(best.pre).reduce((a, b) => a + b, 0);
      if (best.pre > 0 && below * 10 < 200 - best.pre) { r.torn++; r.tornRows += best.pre; } // garbage below the tear (a few rows may match by chance)
      else { r.dispBad.push(`${t.tag} prefix ${best.pre} lag ${best.lag}`); }
      if (verbose) console.log(screen, "display", t.tag, "rows ok", best.pre, "lag", best.lag, "below-ok", below);
      if (dumpDir) await dump(`${screen}-${t.tag}-render`, best.f.px, pal);
    }
  }
}
async function dump(name, px, pal) {
  if (!dumpDir) return;
  await mkdir(dumpDir, { recursive: true });
  const rgb = new Uint8Array(64000 * 3);
  for (let i = 0; i < 64000; i++) rgb.set(pal.subarray(3 * px[i], 3 * px[i] + 3), 3 * i);
  await writeFile(`${dumpDir}/${name}.png`, encodePng(320, 200, rgb));
}

const report = {};
const rep = (screen) => (report[screen] ??= { backN: 0, backExact: 0, backPx: 0, dispN: 0, dispExact: 0, torn: 0, tornRows: 0, dispBad: [], lags: {} });
const addBack = (screen, d) => { const r = rep(screen); r.backN++; if (d === 0) r.backExact++; r.backPx += d; };

// ------------------------------------------------------------------ world map
{
  const map = stops.filter((s) => s.name === "mapFrame");
  if (map.length) {
    const fl = await flicLast("mmap.dat");
    const pal = dac(fl.colors);
    const m0 = await mem(map[0].tag);
    let bg = R.mapBackground(fl.pixels, A, m0, u32(m0, 0x2093a0));
    // Back buffer at every map stop = restored background + MENU button (0x1DBE78/0x1DBE7D run before the pacer call).
    for (const s of map) {
      const m = await mem(s.tag);
      const S = R.screen(u32(m, 0x209398));
      R.restore(S, bg);
      R.menuButton(S, A, m);
      const d = diff(S.px, await readFile(`${dir}/${s.tag}.back`));
      addBack("map", d);
      if (d && verbose) console.log("map back", s.tag, d);
    }
    // Displayed frame: iteration k draws from dump k + its pacer call + the
    // mouse events logged before stop k+1, with the locals of stop k (BH =
    // frame counter, SI). (The day-rollover fills of [0x21216C] are not
    // exercised by the recordings.)
    // Before the first iteration the dispatcher presented the FLIC's last
    // frame + cursor (0x1EBC4C / 0x1EBC51, after 0x1EBF20).
    const entry = R.screen(0);
    entry.px.set(fl.pixels);
    R.cursor(entry, A, m0);
    const frames = [{ seq: map[0].seq - 1, px: entry.px }];
    for (let i = 0; i + 1 < map.length; i++) {
      const s = map[i], t = map[i + 1];
      if (!s.row) continue;
      const m = await mem(s.tag);
      if (run1CC840(m, {}, 0xfc0)) throw new Error(`${s.tag}: day rollover in a map frame (fills not wired into the check)`);
      if (!noEvents) for (const e of eventsBetween(s.seq, t.seq)) mouseEvent(m, e);
      const S = R.screen(u32(m, 0x209398));
      R.mapFrame(S, bg, A, m, { frame: (s.row.ebx >>> 8) & 0xff, si: s.row.esi & 0xffff });
      frames.push({ seq: s.seq, px: S.px });
    }
    await matchDisplay("map", frames, map.slice(1), pal);
  }
}

// ------------------------------------------------------------------ brief
{
  const brief = stops.filter((s) => s.name === "briefFrame");
  if (brief.length) {
    const fl = await flicLast("mbrief.dat");
    const pal = dac(fl.colors);
    const m0 = await mem(brief[0].tag);
    const bg = R.briefBackground(fl.pixels, A, m0, u32(m0, 0x2093a0));
    const mapBytes = await get(`MAP${String(m0.u16(0x233e60)).padStart(2, "0")}.DAT`);
    // Iteration k: locals from dump k (the stop is after the counter
    // increment), globals = dump k + this iteration's pacer call. Its full
    // drawing incl. cursor is the back buffer dumped at stop k+1 (the
    // restore 0x1EBE20 runs after the pacer call).
    const entry = R.screen(0);
    entry.px.set(fl.pixels);
    R.cursor(entry, A, m0);
    const frames = [{ seq: brief[0].seq - 1, px: entry.px }];
    for (let i = 0; i < brief.length; i++) {
      const s = brief[i];
      if (!s.row) continue;
      const m = await mem(s.tag);
      run1CC840(m, {}, 0xfc0);
      // Events of this iteration are applied before the draw (fits the
      // recorded frames: the cursor is drawn at the new position).
      const nx = brief[i + 1];
      if (nx && !noEvents) for (const e of eventsBetween(s.seq, nx.seq)) mouseEvent(m, e);
      const S = R.screen(u32(m, 0x209398));
      R.briefFrame(S, bg, A, m, R.briefLocals(m, s.row.ebp), mapBytes);
      frames.push({ seq: s.seq, px: S.px });
      const t = brief[i + 1];
      if (t) {
        const d = diff(S.px, await readFile(`${dir}/${t.tag}.back`));
        addBack("brief", d);
        if (d && verbose) console.log("brief back", t.tag, d);
        if (d && dumpDir) { await dump(`brief-${t.tag}-render`, S.px, pal); await dump(`brief-${t.tag}-back`, await readFile(`${dir}/${t.tag}.back`), pal); }
      }
    }
    await matchDisplay("brief", frames, brief.slice(1), pal);
  }
}

// ------------------------------------------------------------------ team
{
  const team = stops.filter((s) => s.name === "teamFrame");
  if (team.length) {
    const fl = await flicLast("mselect.dat");
    const pal = dac(fl.colors);
    const m0 = await mem(team[0].tag);
    const bg = R.teamBackground(fl.pixels, A, m0, u32(m0, 0x2093a0));
    const entry = R.screen(0);
    entry.px.set(fl.pixels);
    R.cursor(entry, A, m0);
    const frames = [{ seq: team[0].seq - 1, px: entry.px }];
    for (let i = 0; i < team.length; i++) {
      const s = team[i];
      if (!s.row) continue;
      const m = await mem(s.tag);
      run1CC840(m, {}, 0xfc0);
      // Events of this iteration are applied before the draw (fits the
      // recorded frames: the cursor is drawn at the new position).
      const nx = team[i + 1];
      if (nx && !noEvents) for (const e of eventsBetween(s.seq, nx.seq)) mouseEvent(m, e);
      const S = R.screen(u32(m, 0x209398));
      R.teamFrame(S, bg, A, m, R.teamLocals(m, s.row.ebp));
      frames.push({ seq: s.seq, px: S.px });
      const t = team[i + 1];
      if (t) {
        const d = diff(S.px, await readFile(`${dir}/${t.tag}.back`));
        addBack("team", d);
        if (d && verbose) console.log("team back", t.tag, d);
        if (d && dumpDir) { await dump(`team-${t.tag}-render`, S.px, pal); await dump(`team-${t.tag}-back`, await readFile(`${dir}/${t.tag}.back`), pal); }
      }
    }
    await matchDisplay("team", frames, team.slice(1), pal);
  }
}

// ------------------------------------------------------------------ transition FLICs
// At a screen-entry stop 0x1EBF20 the back buffer holds the last frame of the
// FLIC played before it (the previous screen's exit FLIC, or mscrenup after a
// mission); at the debrief entry 0x1CD020 the debrief's entry FLIC mdebrief.
// Which FLIC: from the next screen in the log (names per screens.js / MAP.md).
{
  const after = { debrief: "mscrenup.dat", mapFrame: "mdeout.dat", briefFrame: "mmapout.dat", teamFrame: "mbrieout.dat" };
  const entries = stops.filter((s) => s.name === "enterScreen" || s.name === "debrief");
  for (const s of entries) {
    let name;
    if (s.name === "debrief") name = "mdebrief.dat";
    else {
      const next = stops.find((t) => t.seq > s.seq && t.name !== "enterScreen");
      name = next && after[next.name];
    }
    if (!name) continue;
    const S = R.screen(0);
    S.px.fill(0xa5); // prior contents unknown (not dumped); every menu FLIC starts with a full BRUN frame, so they must not matter
    let last;
    for (const fr of R.flicFrames(S, Flic, await get(name))) last = fr;
    const d = diff(S.px, await readFile(`${dir}/${s.tag}.back`));
    addBack("flic", d);
    if (verbose) console.log("flic", s.tag, name, "back diff", d);
    const pal = dac(last.colors);
    const rgb = await pngRgb(s.tag);
    const ok = rowMatch(S.px, pal, rgb).reduce((x, y) => x + y, 0);
    const r = rep("flic");
    r.dispN++;
    if (ok === 200) r.dispExact++; else r.dispBad.push(`${s.tag} ${name}: ${ok}/200 rows`);
  }
}

for (const [k, r] of Object.entries(report)) {
  console.log(`${k}: back buffer ${r.backExact}/${r.backN} exact (${r.backPx} px differ); displayed ${r.dispExact}/${r.dispN} exact, ${r.torn} torn captures (exact above the tear, ${r.tornRows} rows), ${r.dispBad.length} mismatched; capture lag (iterations) ${JSON.stringify(r.lags)}`);
  for (const b of r.dispBad) console.log("  mismatch", b);
}
// Gate on the back buffers (the frames the game composed). Displayed captures are timing-dependent
// emulator screenshots (torn mid-copy, or one iteration late); their mismatches are reported only.
process.exitCode = Object.values(report).some((r) => r.backExact !== r.backN) ? 1 : 0;
