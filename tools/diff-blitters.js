// [WF] Differential test: the JavaScript sprite blitters (./blit.js) against the
// x86 interpreter (../render-world/x86.js) running the user's MAIN.EXE bytes of
// the same routines. x86.js is used here only as a test oracle.
//   node drafts/render-world-js/diff-blitters.mjs [--traces dir,...] [--all-mem] [--synthetic N] [--seed S]
// Part 1: every sprite blit issued while rendering every passNNNN.mem of every
// trace directory under game/traces/ that has .mem files. Each blit runs on two
// copies of the current padded back buffer (JS and x86, identical inputs); the
// whole padded buffers are compared byte for byte; the JS result is committed
// (both are re-synced on a mismatch).
// Part 2: synthetic inputs for all 32 jump-table entries (random buffer, random
// sprite bytes, grid of edge positions/heights plus random cases).
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { Disc } from "../src/disc.js";
import { loadAssets } from "../src/engine/assets.js";
import { mainImage } from "../src/engine/exe.js";
import { Machine } from "../src/engine/sim/machine.js";
import { run1D2430 } from "../src/engine/sim/scroll.js";
import { render, paletteFile, newStats } from "../src/engine/render/world.js";
import { makeBlitter, blitIndex } from "../src/engine/render/blit.js";
import { Cpu } from "./oracles/x86.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args.splice(i, 2)[1] : def; };
const traceList = opt("--traces", null);
const synthN = Number(opt("--synthetic", 400));
const allMem = args.includes("--all-mem"); // also the mid-pass dumps passNNNN.<addr>.mem / .pre.mem / .post.mem
let seed = Number(opt("--seed", 12345)) >>> 0;
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };

const PLANE = 0x7d00, PAD = 0x8000, SIZE = 4 * PLANE + 2 * PAD;
const disc = new Disc(new Uint8Array(await readFile(`${root}/game/CD/Syndicate.bin`)));
const assets = await loadAssets(disc);
assets.sprData = await disc.get("SYNDICAT/DATA/HSPR-0.DAT");
assets.sprTab = await disc.get("SYNDICAT/DATA/HSPR-0.TAB");
assets.pointerData = await disc.get("SYNDICAT/DATA/HPOINTER.DAT");
const exe = mainImage(new Uint8Array(await readFile(`${root}/game/exe/MAIN.EXE`)));
const target = (idx) => exe.u16(0x201986 + idx * 4) | (exe.u16(0x201988 + idx * 4) << 16);

// ---- oracle: x86.js over MAIN.EXE, same memory model as render.js ----
const BACK_VA = 0x10000000, SPR_VA = 0x40000000, REV = 0x20ef90;
function oracle(buf, x, y, w, h, src, off, flip, rev) {
  const read8 = (a) => {
    if (a >= SPR_VA - 0x10000000 && a < SPR_VA + 0x10000000) { const o = a - SPR_VA; return o >= 0 && o < src.length ? src[o] : 0; }
    if (a >= BACK_VA - PAD && a < BACK_VA + 4 * PLANE + PAD) return buf[a - BACK_VA + PAD];
    if (a >= REV && a < REV + 256) return rev[a - REV];
    throw new Error(`oracle read outside known memory: 0x${a.toString(16)}`);
  };
  const write8 = (a, v) => {
    if (a >= BACK_VA - PAD && a < BACK_VA + 4 * PLANE + PAD) buf[a - BACK_VA + PAD] = v;
    else throw new Error(`blit write outside the back buffer: 0x${a.toString(16)}`);
  };
  const cpu = new Cpu((a) => exe.u8(a), read8, write8);
  // dispatcher 0x20196F..0x20197F, computed independently of blit.js
  let cl = (w + 7) & 0xf8;
  cl = (((cl << 24) >> 24) >> 3) & 0xff;
  const idx = ((flip & 3) << 3) + cl - 1;
  if (idx < 0 || idx > 31) throw new Error(`dispatch index ${idx}`);
  const t = target(idx);
  const r = cpu.r;
  r[0] = x & 0xffff; r[3] = y & 0xffff;
  r[1] = ((h & 0xff) << 8) | cl;
  r[2] = idx;
  r[6] = (SPR_VA + off) >>> 0;
  r[7] = BACK_VA;
  cpu.run(t);
  return t;
}

const same = (a, b) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
const runBoth = (base, x, y, w, h, src, off, flip, rev, jsBlit) => {
  const A = base.slice(), B = base.slice();
  let ea = null, eb = null, ta = null, tb = null;
  try { ta = jsBlit(A, PAD, x, y, w, h, src, off, flip); } catch (e) { ea = e.message; }
  try { tb = oracle(B, x, y, w, h, src, off, flip, rev); } catch (e) { eb = e.message; }
  const ok = same(A, B) && (ea === null) === (eb === null) && (ea !== null || ta === tb);
  return { A, ok, threw: ea !== null || eb !== null, ea, eb, routine: tb ?? ta ?? target(blitIndex(w, flip) & 31) };
};
const hex = (v) => v.toString(16);
const bump = (o, k, n = 1) => { o[k] = (o[k] ?? 0) + n; };

// ---- Part 1: traces ----
const traceRoot = `${root}/game/traces`;
const dirs = traceList ? traceList.split(",") : (await readdir(traceRoot, { withFileTypes: true })).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const real = { blits: {}, mismatches: {}, threw: 0, dumps: 0, rendered: 0, skipped: {} };
let revDiffers = 0;
const firstBad = [];
for (const name of dirs) {
  const dir = `${traceRoot}/${name}`;
  const mems = (await readdir(dir)).filter((f) => (allMem ? /^pass\d{4}(\.[0-9a-z]+)?\.mem$/ : /^pass\d{4}\.mem$/).test(f)).sort();
  let dirBlits = 0;
  for (const f of mems) {
    real.dumps++;
    const m = new Machine(new Uint8Array(await readFile(`${dir}/${f}`)));
    for (let i = 0; i < 256; i++) if (m.u8(REV + i) !== exe.u8(REV + i)) { revDiffers++; break; }
    try {
      try { run1D2430(m, {}); run1D2430(m, {}); } catch (e) { bump(real.skipped, `run1D2430: ${e.message}`.slice(0, 80)); continue; }
      assets.palette = await disc.get(`SYNDICAT/DATA/${paletteFile(m, exe)}`);
      const cursor = { x: m.u16(0x2093c0), y: m.u16(0x2093c2), record: m.view.getUint32(m.offset(0x209354, 4), true) };
      const rev = new Uint8Array(256);
      for (let i = 0; i < 256; i++) rev[i] = m.u8(REV + i);
      const js = makeBlitter(exe, rev);
      const blitImpl = (back, pad, x, y, w, h, src, off, flip) => {
        const r = runBoth(back, x, y, w, h, src, off, flip, rev, js);
        bump(real.blits, hex(r.routine)); dirBlits++;
        if (r.threw) real.threw++;
        if (!r.ok) { bump(real.mismatches, hex(r.routine)); if (firstBad.length < 5) firstBad.push({ trace: name, f, x, y, w, h, off, flip, ea: r.ea, eb: r.eb }); }
        back.set(r.A);
        if (r.ea) throw new Error(r.ea);
        return r.routine;
      };
      render(m, assets, exe, { cursor, stats: newStats(), blitImpl });
      real.rendered++;
    } catch (e) { bump(real.skipped, `render: ${e.message}`.slice(0, 80)); }
  }
  console.log(`${name}: ${mems.length} dumps, ${dirBlits} blits`);
}
console.log(`\ntraces: ${real.dumps} dumps, ${real.rendered} rendered, skipped ${JSON.stringify(real.skipped)}`);
console.log(`0x20EF90 table differs from MAIN.EXE in ${revDiffers} dumps`);
let tot = 0, bad = 0;
for (const [k, v] of Object.entries(real.blits).sort()) { tot += v; bad += real.mismatches[k] ?? 0; console.log(`  0x${k}: ${v} blits, ${real.mismatches[k] ?? 0} mismatches`); }
console.log(`trace blits compared: ${tot}, mismatches: ${bad}, blits that threw (both sides): ${real.threw}`);
if (firstBad.length) console.log("first mismatches:", JSON.stringify(firstBad));

// ---- Part 2: synthetic ----
const m0 = new Machine(new Uint8Array(await readFile(`${traceRoot}/r-start/pass0010.mem`)));
const rev = new Uint8Array(256);
for (let i = 0; i < 256; i++) rev[i] = m0.u8(REV + i);
const js = makeBlitter(exe, rev);
const base = new Uint8Array(SIZE);
for (let i = 0; i < SIZE; i++) base[i] = rnd(256);
const src = new Uint8Array(4096);
for (let i = 0; i < src.length; i++) src[i] = rnd(256);
const shortSrc = src.subarray(0, 37); // reads past the end -> 0 on both sides
const XS = [-1, 0, 1, 2, 3, 4, 5, 6, 7, 300, 76 * 8, 76 * 8 + 5, 77 * 8 + 3, 78 * 8 + 6, 79 * 8, 79 * 8 + 7, 640, 0x7fff, 0x8000, 0xfff8];
const YS = [-32768, -256, -255, -200, -129, -128, -100, -1, 0, 1, 145, 380, 399, 400, 0x7fff];
const HS = [0, 1, 2, 31, 128, 129, 255];
const syn = { cases: {}, mismatches: {}, threw: {}, wrote: {} };
const synBad = [];
const one = (x, y, w, h, s, off, flip) => {
  const r = runBoth(base, x, y, w, h, s, off, flip, rev, js);
  const k = hex(r.routine);
  bump(syn.cases, k);
  if (r.threw) bump(syn.threw, k);
  if (!same(r.A, base)) bump(syn.wrote, k);
  if (!r.ok) { bump(syn.mismatches, k); if (synBad.length < 5) synBad.push({ x, y, w, h, off, flip, ea: r.ea, eb: r.eb }); }
};
for (let idx = 0; idx < 32; idx++) {
  const n = (idx & 7) + 1, flip = idx >> 3;
  for (const x of XS) for (const y of YS) for (const h of HS) {
    const w = (n - 1) * 8 + 1 + rnd(8);
    one(x, y, w, h, src, 200 + rnd(400), flip);
  }
  for (let i = 0; i < synthN; i++) { // random: positions, heights, flip high bits, short source
    const w = (n - 1) * 8 + 1 + rnd(8);
    one(rnd(720) - 40, rnd(700) - 280, w, rnd(256), rnd(4) ? src : shortSrc, rnd(1500), flip + 4 * rnd(64));
  }
}
// dispatch aliases: w = 0 (flip >= 1 -> previous flip's 64-px routine) and w = 65..120 (next flip)
for (let i = 0; i < synthN; i++) {
  const flip = 1 + rnd(3), w = rnd(2) ? 0 : 65 + rnd(56);
  if (blitIndex(w, flip) > 31) continue;
  one(rnd(660) - 10, rnd(450) - 20, w, rnd(64), src, rnd(1500), flip);
}
console.log("\nsynthetic (per routine: cases / cases that wrote / threw outside buffer (both) / mismatches):");
let st = 0, sb = 0;
for (let idx = 0; idx < 32; idx++) {
  const k = hex(target(idx));
  st += syn.cases[k] ?? 0; sb += syn.mismatches[k] ?? 0;
  console.log(`  idx ${String(idx).padStart(2)} flip ${idx >> 3} ${(idx & 7) + 1} B 0x${k}: ${syn.cases[k] ?? 0} / ${syn.wrote[k] ?? 0} / ${syn.threw[k] ?? 0} / ${syn.mismatches[k] ?? 0}`);
}
console.log(`synthetic blits compared: ${st}, mismatches: ${sb}`);
if (synBad.length) console.log("first mismatches:", JSON.stringify(synBad));
// mode gate [0x218135] & 2 (0x20195B) is in render.js's caller: with the bit clear no routine runs
{
  const m = new Machine(new Uint8Array(await readFile(`${traceRoot}/r-start/pass0010.mem`)));
  run1D2430(m, {}); run1D2430(m, {});
  assets.palette = await disc.get(`SYNDICAT/DATA/${paletteFile(m, exe)}`);
  m.view.setUint8(m.offset(0x218135, 1), m.u8(0x218135) & ~2);
  let calls = 0;
  try { render(m, assets, exe, { blitImpl: () => { calls++; return 0; } }); } catch (e) { console.log(`mode gate test: render threw (${e.message})`); }
  console.log(`mode gate off: ${calls} routine calls`);
}
