// [WF] Pixel check of drafts/render-panel/render.js against a continuous
// recording (default game/traces/r-start):
//   node drafts/render-panel/check.mjs [trace-dir] [--exe game/exe/MAIN.EXE]
//        [--image game/CD/Syndicate.bin] [--rebuild] [--stateless] [--dump N] [--map N]
//
// The renderer runs as a chain from the mission-start state (pass 0): for
// every step k -> k+1 the state at the panel call 0x1C42FC is rebuilt from
// passK.mem with the already integrated JS ports (mouse events, pacer,
// 0x1C4610, 0x1D12F0, 0x1D2430 x2, 0x1D1480), then render.drawPanel(pre, post)
// with post = run1E1110(pre). The persistent panel background [0x2093A4]
// is carried through the chain and compared with pass(k+1).back (dump from
// [0x2093A4] + 16, i.e. without the first 16 bytes of plane 0).
//
// Frame model (empirical, NOTES.md): passN.png shows the VGA state just
// before the present (0x1D12F0) of step N-1 -> N, after that step's mouse
// callback: the panel drawn in step N-3 (presented in step N-2), the
// cursor at the position of state N with the shape [0x209354] of state N-1
// when the mouse callback redrew it in step N-1 -> N (trace mouseEvents of
// row N), else the shape of state N-2 (present of step N-2). The DAC is
// still black until the palette upload 0x200166 (tail of the pass with EBX
// = 2) has run before that point.
//
// Compared: x 0..128 (panel + separator column) of rows 0..399 of the 640x400
// game screen (PNG rows 40..439), every opaque cursor pixel elsewhere, and
// the unused VGA rows 0..39 / 440..479 (must show colour 0).
import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { decodePng, encodePng } from "./lib/png.js";
import * as R from "../src/engine/render/panel.js";
import { Disc } from "../src/disc.js";
import { mainImage } from "../src/engine/exe.js";
import { loadAssets } from "../src/engine/assets.js";
import { Machine } from "../src/engine/sim/machine.js";
import { context } from "../src/engine/sim/step.js";
import { mouseEvent } from "../src/engine/sim/input.js";
import { run1CC840 } from "../src/engine/sim/pacer.js";
import { run1C4610 } from "../src/engine/sim/objectives.js";
import { run1D12F0 } from "../src/engine/sim/refresh.js";
import { run1D2430 } from "../src/engine/sim/scroll.js";
import { drawWorld } from "../src/engine/sim/sprites.js";
import { run1E1110 } from "../src/engine/sim/panel.js";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : fallback;
};
const exePath = opt("--exe", "game/exe/MAIN.EXE");
const imagePath = opt("--image", "game/CD/Syndicate.bin");
const dump = opt("--dump", null); // write render-NNNN.png (debug)
const map = opt("--map", null); // print differing panel rows of frame N as colour indices (debug)
const dir = (args.find((a) => !a.startsWith("--")) ?? "game/traces/r-start").replace(/\/$/, "");
const root = "SYNDICAT/DATA";

const disc = new Disc(new Uint8Array(await readFile(imagePath)));
const exe = mainImage(new Uint8Array(await readFile(exePath)));
const assets = await loadAssets(disc, root);
const ctx = context(exe, assets);
const file = (n) => disc.get(`${root}/${n}`);
const rows = JSON.parse(await readFile(`${dir}/trace.json`, "utf8"));
const pad = (n) => String(n).padStart(4, "0");
const mems = [];
for (let n = 0; existsSync(`${dir}/pass${pad(n)}.mem`); n++) mems.push(new Uint8Array(await readFile(`${dir}/pass${pad(n)}.mem`)));

// Renderer assets: decoded original files (the heap copies MAIN draws from).
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const m0 = new Machine(mems[0]);
const sprTabBytes = await file("HSPR-0.TAB"), pointerTab = await file("HPOINTER.TAB");
const A = {
  sprTabBytes, sprTab: view(sprTabBytes), sprDat: await file("HSPR-0.DAT"),
  fraView: view(assets.fra), eleView: view(assets.ele),
  font: await file("HREQ.DAT"), col: assets.col,
  pointerTab, pointerTabView: view(pointerTab), pointerDat: await file("HPOINTER.DAT"),
  rev: m0.slice(0x20ef90, 256).slice(), // bit-reverse table of the mirrored blits (MAIN data 0x20EF90)
  map: (m) => {
    const mt = ctx.mapFor(m.level.u16(113960)); // level offset of the map id (step.js MAP_ID)
    return { tile: (index) => mt.byte(mt.columnPointer(index, 0x1d00bd), 0x1d00bf) };
  },
};
const palName = `HPAL${String(m0.u8(0x2081a0 + m0.u16(0x214b5e))).padStart(2, "0")}.DAT`; // [WF] MAIN 0x1D91DD..0x1D91FB
const rgb = R.rgbPalette(await file(palName));
const black = new Uint8Array(48);

// State at the panel call of step k -> k+1 (0x1C42FC) and right after it.
function panelStates(k) {
  const pre = new Machine(mems[k]);
  for (const e of rows[k + 1]?.mouseEvents ?? []) mouseEvent(pre, e);
  run1CC840(pre, ctx, 1008);
  run1C4610(pre, ctx);
  run1D12F0(pre, ctx);
  run1D2430(pre, ctx);
  run1D2430(pre, ctx);
  drawWorld(pre, ctx);
  const post = new Machine(pre.bytes);
  run1E1110(post, ctx);
  return { pre, post };
}

const scr = { bg: R.newScreen(), back: R.newScreen() };
// Pass 0 of a recording from a fresh boot is the first mission pass: 0x1E0670
// ran inside its head. Otherwise (--rebuild) start from the stateless
// reconstruction of the background.
const rebuild = args.includes("--rebuild");
// --stateless: every frame from its own states only (background rebuilt from
// the panel call's state with rebuildBackground, no chain)
const stateless = args.includes("--stateless");
if (rebuild) R.rebuildBackground(scr.bg, A, m0);
else R.initBackground(scr.bg, A, m0);
const backs = []; // back buffer after the panel call of step k -> k+1
const bgDiff = [];
for (let k = 0; k + 1 < mems.length; k++) {
  const { pre, post } = panelStates(k);
  if (stateless) {
    const one = { bg: R.newScreen(), back: R.newScreen() };
    R.rebuildBackground(one.bg, A, pre);
    R.drawPanel(pre, post, A, one);
    backs[k] = one.back.slice();
  }
  R.drawPanel(pre, post, A, scr);
  if (!stateless) backs[k] = scr.back.slice();
  const dumpPath = `${dir}/pass${pad(k + 1)}.back`;
  if (existsSync(dumpPath)) {
    const d = new Uint8Array(await readFile(dumpPath));
    let n = 0;
    for (let p = 0; p < 4; p++)
      for (let y = 0; y < R.ROWS; y++)
        for (let b = 0; b < 16; b++) {
          const i = p * R.PLANE + y * R.STRIDE + b;
          if (i >= 16 && scr.bg[i] !== d[i - 16]) n++;
        }
    bgDiff[k + 1] = n;
  }
}
// first step whose tail uploads the palette (0x200166 when the pass's EBX is 2)
// (a recording that starts mid-mission, EBX already 3, has the DAC loaded)
const fresh = rows[0].ebx === 0;
const upload = fresh ? rows.findIndex((r) => r.ebx === 2) : -Infinity;

let tPanel = 0, tCursor = 0, tBorder = 0, tBg = 0, compared = 0, frames = 0;
const out = [];
for (let n = 0; n < mems.length; n++) {
  const png = decodePng(await readFile(`${dir}/pass${pad(n)}.png`));
  if (png.width !== 640 || png.height !== 480) { out.push(`pass ${pad(n)}: ${png.width}x${png.height} frame (not the mission screen), skipped`); continue; }
  if (n < 3 && !fresh) { out.push(`pass ${pad(n)}: shows a panel drawn before the recording, skipped`); continue; }
  if (n < 3) { // no panel presented yet; the DAC is still black, so the whole frame must be colour 0 of a black DAC
    let db = 0;
    for (let i = 0; i < 640 * 480 * 3; i++) if (png.rgb[i]) db++;
    tBorder += db; tBg += bgDiff[n] ?? 0; compared += 640 * 480; frames++;
    out.push(`pass ${pad(n)}: whole frame ${db} non-black values (no panel presented yet, DAC not loaded); background ${bgDiff[n] ?? "-"} differing bytes`);
    continue;
  }
  frames++;
  const pal = upload !== -1 && upload <= n - 2 ? rgb : black;
  const back = backs[n - 3].slice();
  const cur = new Machine(mems[(rows[n]?.mouseEvents ?? []).length ? n - 1 : n - 2]);
  const pos = new Machine(mems[n]);
  cur.setU16(0x2093c0, pos.u16(0x2093c0));
  cur.setU16(0x2093c2, pos.u16(0x2093c2));
  R.drawCursor(back, A, cur);
  const z = R.newScreen(), o = R.newScreen().fill(0xff); // opaque cursor pixels: same on all-0 and all-1 planes
  R.drawCursor(z, A, cur);
  R.drawCursor(o, A, cur);
  const at = (x, y) => (y * 640 + x) * 3;
  const same = (x, y, c) => { const i = at(x, y); return png.rgb[i] === pal[c * 3] && png.rgb[i + 1] === pal[c * 3 + 1] && png.rgb[i + 2] === pal[c * 3 + 2]; };
  let dp = 0, dc = 0, db = 0;
  for (let y = 0; y < R.ROWS; y++)
    for (let x = 0; x <= 0x80; x++) { compared++; if (!same(x, y + 40, R.pixel(back, x, y))) dp++; }
  for (let y = 0; y < R.ROWS; y++)
    for (let x = 0x81; x < 640; x++) {
      const c = R.pixel(z, x, y);
      if (c !== R.pixel(o, x, y)) continue;
      compared++;
      if (!same(x, y + 40, c)) dc++;
    }
  for (const y0 of [0, 440]) for (let y = y0; y < y0 + 40; y++) for (let x = 0; x < 640; x++) { compared++; if (!same(x, y, 0)) db++; }
  tPanel += dp; tCursor += dc; tBorder += db; tBg += bgDiff[n] ?? 0;
  out.push(`pass ${pad(n)}: panel ${dp}, cursor ${dc}, border ${db} differing px; background ${bgDiff[n] ?? "-"} differing bytes${pal === black ? " (DAC not loaded yet)" : ""}`);
  if (map !== null && Number(map) === n) {
    const idx = (x, y) => { const i = at(x, y); for (let c = 0; c < 16; c++) if (png.rgb[i] === pal[c * 3] && png.rgb[i + 1] === pal[c * 3 + 1] && png.rgb[i + 2] === pal[c * 3 + 2]) return c.toString(16); return "?"; };
    for (let y = 0; y < R.ROWS; y++) {
      let a = "", b = "";
      for (let x = 0; x <= 0x80; x++) { a += R.pixel(back, x, y).toString(16); b += idx(x, y + 40); }
      if (a !== b) console.log(`${String(y).padStart(3)} render ${a}\n    png    ${b}`);
    }
  }
  if (dump !== null && Number(dump) === n) {
    const img = new Uint8Array(640 * 400 * 3);
    for (let y = 0; y < 400; y++)
      for (let x = 0; x < 640; x++) {
        const c = x <= 0x80 ? R.pixel(back, x, y) : R.pixel(z, x, y) === R.pixel(o, x, y) ? R.pixel(z, x, y) : -1;
        const i = (y * 640 + x) * 3, j = at(x, y + 40);
        if (c < 0) for (let k = 0; k < 3; k++) img[i + k] = png.rgb[j + k] >> 2; // world view: dimmed original
        else img.set(pal.subarray(c * 3, c * 3 + 3), i);
      }
    await writeFile(`render-${pad(n)}.png`, encodePng(640, 400, img));
  }
}
console.log(out.join("\n"));
console.log(`${dir}${stateless ? " (stateless)" : ""}: palette ${palName}; ${frames} frames compared (${compared} px); differing: panel ${tPanel} px, cursor ${tCursor} px, border/blank ${tBorder} px; background buffer ${tBg} bytes`);
process.exitCode = tPanel + tCursor + tBorder + tBg ? 1 : 0;
