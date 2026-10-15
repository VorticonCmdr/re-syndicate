// [WF] Pixel check of drafts/render-world-js/render.js against the oracle frames.
//   node drafts/render-world-js/check.mjs [trace-dir] [--lag N] [--from A] [--to B] [--png out-dir] [--stats]
// For each pass k it renders the world view from pass(k-lag).mem and compares
// it with the displayed frame pass(k).png (VGA mode 0x12, game lines start at
// screen line 40, world view x 128..639, y 0..399). PNG RGB is mapped back to
// DAC indices through the rendered palette (6-bit -> 8-bit by round(v*255/63),
// the emulator's conversion). It also checks the map-only tile ring against
// pass(k).back ([0x2093A0] dump).
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Disc } from "../src/disc.js";
import { loadAssets } from "../src/engine/assets.js";
import { mainImage } from "../src/engine/exe.js";
import { Machine } from "../src/engine/sim/machine.js";
import { run1D2430 } from "../src/engine/sim/scroll.js";
import { render, renderTileRing, paletteFile, newStats } from "../src/engine/render/world.js";
const stats = newStats();
import { decodePng, encodePng } from "./lib/png.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : def; };
const lag = Number(opt("--lag", 3));
const from = Number(opt("--from", 0));
const to = Number(opt("--to", 1e9));
const pngOut = opt("--png", null);
const showStats = args.includes("--stats");
if (showStats) args.splice(args.indexOf("--stats"), 1);
const dir = resolve(args[0] ?? `${root}/game/traces/r-start`);

const disc = new Disc(new Uint8Array(await readFile(`${root}/game/CD/Syndicate.bin`)));
const assets = await loadAssets(disc);
assets.sprData = await disc.get("SYNDICAT/DATA/HSPR-0.DAT");
assets.sprTab = await disc.get("SYNDICAT/DATA/HSPR-0.TAB");
assets.pointerData = await disc.get("SYNDICAT/DATA/HPOINTER.DAT");
const exe = mainImage(new Uint8Array(await readFile(`${root}/game/exe/MAIN.EXE`)));
const id = (k) => String(k).padStart(4, "0");
const load = async (k) => new Machine(new Uint8Array(await readFile(`${dir}/pass${id(k)}.mem`)));
const trace = existsSync(`${dir}/trace.json`) ? JSON.parse(await readFile(`${dir}/trace.json`, "utf8")) : [];
if (pngOut) await mkdir(pngOut, { recursive: true });

let total = 0, exact = 0, checked = 0, ringBad = 0;
for (let k = from; k <= to && existsSync(`${dir}/pass${id(k)}.png`); k++) {
  const m = await load(k);
  // palette: the mission's HPALnn.DAT, as loaded by 0x1D9203 and uploaded by 0x200166
  assets.palette = await disc.get(`SYNDICAT/DATA/${paletteFile(m, exe)}`);
  const ring = renderTileRing(m, assets, exe);
  const back = new Uint8Array(await readFile(`${dir}/pass${id(k)}.back`));
  let rd = 0;
  for (let p = 0; p < 4; p++) for (let y = 0; y < 400; y++) for (let x = 0; x < 64; x++) if (ring[p * 0x7d00 + y * 80 + x] !== back[p * 0x7d00 + y * 80 + x]) rd++;
  if (rd) ringBad++;
  const png = decodePng(await readFile(`${dir}/pass${id(k)}.png`));
  if (k - lag < 0 || png.width !== 640 || png.height !== 480) { console.log(`pass ${id(k)}: frame ${png.width}x${png.height}, no world view to compare (ring diff ${rd})`); continue; }
  // drawing state: the sync dump of pass k-lag after that pass's two view
  // scroll calls 0x1D2430 (0x1C42D0, 0x1C42EA), which precede 0x1D1F40/0x1D1480.
  const src = await load(k - lag);
  run1D2430(src, {}); run1D2430(src, {});
  // Cursor (see NOTES "Frame timing"): the present 0x1D12F0 of pass k-2 draws it
  // at the position after that pass's mouse events (= pass k-1 dump) with the
  // record [0x209354] of pass k-2 (rewritten later in the pass by 0x1E1110);
  // mouse events delivered in pass k-1 before its present make the callback
  // 0x1DF2C0 redraw it straight on VGA at the event position with the record
  // of that moment (pass k-1 dump).
  const posM = await load(k - 1), recM = await load(k - 2);
  const cursor = { x: posM.u16(0x2093c0), y: posM.u16(0x2093c2), record: recM.view.getUint32(recM.offset(0x209354, 4), true) };
  const ev = trace.find((t) => t.pass === k)?.mouseEvents ?? [];
  if (ev.length) { const e = ev[ev.length - 1]; cursor.x = Math.min(e.x, 0x27e); cursor.y = Math.min(e.y, 0x18e); cursor.record = posM.view.getUint32(posM.offset(0x209354, 4), true); }
  // DAC: 0x1D922F uploads 16 zero entries (the back buffer just cleared by
  // 0x200223 -> 0x203A81); the mission palette follows at 0x1C42B6 in the pass
  // whose loop counter EBX is 2, after that pass's present. Frame k shows the
  // DAC as of pass k-1's present, so the palette is visible once pass k-2 had EBX >= 2.
  const ebx = (p) => trace.find((t) => t.pass === p)?.ebx;
  const uploaded = trace.length ? (ebx(k - 2) ?? 0) >= 2 : true;
  const out = render(src, assets, exe, { cursor, dac: uploaded ? undefined : new Uint8Array(48), stats });
  const rgb = out.palette.length === 48 ? Array.from({ length: 16 }, (_, i) => [0, 1, 2].map((c) => Math.round((out.palette[i * 3 + c] * 255) / 63))) : null;
  let diff = 0, minX = 1e9, minY = 1e9, maxX = -1, maxY = -1;
  const vis = pngOut ? new Uint8Array(512 * 400 * 3) : null;
  for (let y = 0; y < 400; y++) for (let x = 0; x < 512; x++) {
    const o = ((y + 40) * 640 + x + 128) * 3;
    const want = rgb[out.pixels[y * 512 + x]];
    const same = png.rgb[o] === want[0] && png.rgb[o + 1] === want[1] && png.rgb[o + 2] === want[2];
    if (!same) { diff++; minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
    if (vis) { const q = (y * 512 + x) * 3; if (same) { vis[q] = want[0] >> 2; vis[q + 1] = want[1] >> 2; vis[q + 2] = want[2] >> 2; } else { vis[q] = 255; vis[q + 1] = 0; vis[q + 2] = 255; } }
  }
  checked++; total += diff; if (!diff) exact++;
  console.log(`pass ${id(k)} (from mem ${id(k - lag)}): ${diff} differing pixels${diff ? ` in x ${minX + 128}..${maxX + 128}, y ${minY}..${maxY}` : ""}; tile ring vs .back: ${rd} bytes`);
  if (vis) {
    await writeFile(`${pngOut}/diff${id(k)}.png`, encodePng(512, 400, vis));
    const img = new Uint8Array(512 * 400 * 3);
    for (let i = 0; i < 512 * 400; i++) img.set(rgb[out.pixels[i]], i * 3);
    await writeFile(`${pngOut}/render${id(k)}.png`, encodePng(512, 400, img));
  }
}
console.log(`summary: ${checked} frames compared, ${exact} exact, ${total} differing pixels in total; tile ring differs on ${ringBad} passes`);
if (showStats) console.log("paths:", JSON.stringify(stats));
process.exitCode = total || ringBad ? 1 : 0;
