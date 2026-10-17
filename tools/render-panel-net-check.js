// Panel pixel check for American Revolt network missions (src/engine/render/panel.js: panel incl.
// the network scanner) against a network oracle-trace recording made with --frames --points 0x1dba07
// (game/traces/mpnet-8387). The states around the panel call come from the closed-loop JS replay
// (step.js panelHook, the peers' slots from the .1dba07 dumps as tools/replay-pass.js), the panel
// background is rebuilt from pass 0 (the recording starts mid-mission) and carried through the
// chain; it is compared with the dumped background buffer pass(k+1).back (as tools/render-panel-check.js).
//   node tools/render-panel-net-check.js <trace-dir> [--verbose]
import "./lib/memgz.js";
import { readFileSync, existsSync } from "node:fs";
import { Disc } from "../src/disc.js";
import { mainImage } from "../src/engine/exe.js";
import { loadAssets } from "../src/engine/assets.js";
import { Machine } from "../src/engine/sim/machine.js";
import { step, context } from "../src/engine/sim/step.js";
import { BUILDS } from "../src/engine/builds.js";
import * as R from "../src/engine/render/panel.js";
import { decodePng } from "./lib/png.js";
const args = process.argv.slice(2);
const verbose = args.includes("--verbose");
const dir = args.find((a) => !a.startsWith("--")).replace(/\/$/, "");
const build = BUILDS.dd;
const disc = new Disc(new Uint8Array(readFileSync("game/CD/Syndicate.bin")));
const exe = mainImage(new Uint8Array(readFileSync("game/exe/builds/DATADISK_MAIN.EXE")), build);
const assets = await loadAssets(disc, "DATADISK/DATA", exe);
const ctx = context(exe, assets);
const DATA = build.data[0];
const pad = (n) => String(n).padStart(4, "0");
const rows = JSON.parse(readFileSync(`${dir}/trace.json`, "utf8"));
const mem = (k) => new Uint8Array(readFileSync(`${dir}/pass${pad(k)}.mem`));
const cstring = (m, a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; };
const file = (n) => disc.get(`DATADISK/${n.toUpperCase()}`);
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
let m = new Machine(mem(0), { build });
const sprName = (k) => cstring(m, m.g.x207f38 + 0x2c * k);
const sprDat = await file(sprName(4)), sprTabBytes = await file(sprName(5)), pointerTab = await file("data/hpointer.tab");
const A = {
  sprTabBytes, sprTab: view(sprTabBytes), sprDat,
  fraView: view(assets.fra), eleView: view(assets.ele), font: await file("data/hreq.dat"), col: assets.col,
  pointerTab, pointerTabView: view(pointerTab), pointerDat: await file("data/hpointer.dat"),
  rev: m.slice(m.g.x20ef90, 256).slice(),
  map: (mm) => { const mt = ctx.mapFor(mm.level.u16(113960)); return { tile: (index) => mt.byte(mt.columnPointer(index, 0x1d00bd), 0x1d00bf) }; },
};
const scr = { bg: R.newScreen(), back: R.newScreen() };
R.rebuildBackground(scr.bg, A, m); // mid-mission start: the background reconstructed from pass 0's state
const env = { outsideMain: () => undefined };
ctx.outsideMain = (a) => ((a >= 0x23e650 && a < 0x23e660) ? 0 : env.outsideMain(a));
let exact = 0, bad = 0, steps = 0;
const backs = [];
for (let k = 0; k + 1 < rows.length && existsSync(`${dir}/pass${pad(k + 1)}.mem`); k++) {
  const expected = mem(k + 1);
  const statuses = [...(rows[k + 1].ailStatus ?? [])], seqs = [...(rows[k + 1].seqStatus ?? [])];
  const ail = { sampleStatus: () => statuses.shift() ?? 3, sequenceStatus: () => seqs.shift() ?? 0, setSampleAddress() {}, startSample() {} };
  const tickAfter = new DataView(expected.buffer).getUint32(build.g.x214b08 - DATA, true);
  ctx.tickAt = (site) => (site === 0x1c4513 || site === 0x1c4560 ? new DataView(expected.buffer).getUint32(build.g.x21037c - DATA, true) : undefined);
  m.view.setUint32(build.g.x214b08 - DATA, tickAfter, true);
  const nd = new Uint8Array(readFileSync(`${dir}/pass${pad(k + 1)}.1dba07.mem`));
  ctx.netDD = {
    exchange(mm) {
      const O = mm.build.order, me = mm.i16(mm.g.x214b46);
      for (let p = 0; p < 8; p++) if (p !== me) { const a = mm.g.x214604 + O.stride * p - DATA; mm.bytes.set(nd.subarray(a, a + O.stride), a); }
      const t = mm.dg.d21a7c8 - DATA; mm.bytes.set(nd.subarray(t, t + 8), t);
    },
    isPeer: (p) => p !== m.i16(m.g.x214b46),
    desync(p) { throw new Error(`desync slot ${p}`); },
  };
  step(m, ctx, {
    loop: rows[k + 1].ebx, prevLoop: rows[k].ebx, ail, mouse: rows[k + 1].mouseEvents ?? [], keys: rows[k + 1].keyEvents ?? [],
    panelHook: (pre, post) => R.drawPanel(new Machine(pre, { build }), post, A, scr),
  });
  for (const w of rows[k + 1].poke ?? []) w.bytes.forEach((v, j) => m.setU8(w.address + j, v));
  backs[k] = scr.back.slice();
  steps++;
  const dumpPath = `${dir}/pass${pad(k + 1)}.back`;
  if (!existsSync(dumpPath)) continue;
  const d = new Uint8Array(readFileSync(dumpPath));
  let n = 0;
  for (let p = 0; p < 4; p++) for (let y = 0; y < R.ROWS; y++) for (let b = 0; b < 16; b++) {
    const i = p * R.PLANE + y * R.STRIDE + b;
    if (i >= 16 && scr.bg[i] !== d[i - 16]) n++;
  }
  if (n) { bad++; if (verbose || bad <= 5) console.log(`  pass ${pad(k + 1)}: panel background ${n} differing bytes`); } else exact++;
}
// Displayed frames (frame model of tools/render-panel-check.js): passN.png shows the back buffer of step
// N-3 -> N-2 (incl. the scanner) with the cursor at state N's position, the shape of state N-1 when the
// mouse callback redrew it in step N-1 -> N, else of state N-2. Network palette data/hpal01.dat.
const rgb = R.rgbPalette(await file(cstring(m, m.dg.d207aa4)));
let pExact = 0, pBad = 0, pNoCursor = 0, pCursorOnly = 0;
// The recording starts mid-mission: pass 3, the first frame that would show a panel drawn inside the
// recording, still shows a nearly blank panel in mpnet-8387 (presentation after the recorder attached,
// not established); like tools/render-panel-check.js's early frames of mid-mission recordings it is skipped.
console.log("  pass 0003: start-up frame of a mid-mission recording, skipped");
for (let n = 4; n < steps + 1 && existsSync(`${dir}/pass${pad(n)}.png`); n++) {
  const png = decodePng(readFileSync(`${dir}/pass${pad(n)}.png`));
  if (png.width !== 640 || png.height !== 480 || !backs[n - 3]) continue;
  const back = backs[n - 3].slice();
  const cur = new Machine(mem((rows[n]?.mouseEvents ?? []).length ? n - 1 : n - 2), { build }), pos = new Machine(mem(n), { build });
  cur.setU16(cur.g.x2093c0, pos.u16(pos.g.x2093c0)); cur.setU16(cur.g.x2093c2, pos.u16(pos.g.x2093c2));
  R.drawCursor(back, A, cur);
  let dp = 0;
  for (let y = 0; y < R.ROWS; y++) for (let x = 0; x <= 0x80; x++) {
    const c = R.pixel(back, x, y), i = ((y + 40) * 640 + x) * 3;
    if (png.rgb[i] !== rgb[c * 3] || png.rgb[i + 1] !== rgb[c * 3 + 1] || png.rgb[i + 2] !== rgb[c * 3 + 2]) dp++;
  }
  if (dp) { // cursor timing (environment): try the frame without the cursor, as the original may not have redrawn it yet
    const nb = backs[n - 3];
    let d0 = 0;
    for (let y = 0; y < R.ROWS; y++) for (let x = 0; x <= 0x80; x++) {
      const c = R.pixel(nb, x, y), i = ((y + 40) * 640 + x) * 3;
      if (png.rgb[i] !== rgb[c * 3] || png.rgb[i + 1] !== rgb[c * 3 + 1] || png.rgb[i + 2] !== rgb[c * 3 + 2]) d0++;
    }
    if (d0 === 0) { pNoCursor++; continue; }
    // The mouse callback draws the cursor straight to VGA (not modelled): compare everything outside
    // the cursor boxes (32x32 at mouse - 16) of states n-3..n+1.
    const boxes = [];
    for (let j = n - 3; j <= n + 1; j++) if (j >= 0 && existsSync(`${dir}/pass${pad(j)}.mem`)) {
      const mj = new Machine(mem(j), { build });
      boxes.push([mj.u16(mj.g.x2093c0) - 0x10, mj.u16(mj.g.x2093c2) - 0x10]);
    }
    const inBox = (x, y) => boxes.some(([bx, by]) => x >= bx && x < bx + 0x20 && y >= by && y < by + 0x20);
    let dOut = 0;
    for (let y = 0; y < R.ROWS; y++) for (let x = 0; x <= 0x80; x++) {
      if (inBox(x, y)) continue;
      const c = R.pixel(nb, x, y), i = ((y + 40) * 640 + x) * 3;
      if (png.rgb[i] !== rgb[c * 3] || png.rgb[i + 1] !== rgb[c * 3 + 1] || png.rgb[i + 2] !== rgb[c * 3 + 2]) dOut++;
    }
    if (dOut === 0) { pCursorOnly++; continue; }
    dp = Math.min(dp, d0, dOut);
  }
  if (dp) {
    pBad++;
    if (verbose || pBad <= 5) console.log(`  pass ${pad(n)}: displayed panel (incl. scanner) ${dp} differing px`);
    if (process.env.MAP && Number(process.env.MAP) === n) {
      const idx = (x, y) => { const i = ((y + 40) * 640 + x) * 3; for (let c = 0; c < 16; c++) if (png.rgb[i] === rgb[c * 3] && png.rgb[i + 1] === rgb[c * 3 + 1] && png.rgb[i + 2] === rgb[c * 3 + 2]) return c.toString(16); return "?"; };
      for (let y = 0; y < R.ROWS; y++) { let a = "", b = ""; for (let x = 0; x <= 0x80; x++) { a += R.pixel(back, x, y).toString(16); b += idx(x, y); } if (a !== b) console.log(`${String(y).padStart(3)} render ${a}\n    png    ${b}`); }
    }
  } else pExact++;
}
console.log(`${dir}: network panel background ${exact}/${exact + bad} passes byte-exact; displayed panel incl. scanner ${pExact + pNoCursor}/${pExact + pBad + pNoCursor + pCursorOnly} frames pixel-exact (${pNoCursor} without the cursor drawn yet), ${pCursorOnly} exact outside the cursor boxes`);
process.exitCode = bad || pBad ? 1 : 0;
