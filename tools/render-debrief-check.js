// [WF] Debrief check against an oracle-menu recording with debriefFrame stops
// (0x1CD7D0) (default game/traces/lose19b):
//   node drafts/debrief-check/check.mjs [trace] [--src] [--poison] [--rnc-tail a,b,c,d] [--verbose] [--dump DIR] [--image game/CD/Syndicate.bin]
// Uses the overlay drafts/debrief-check/src/... when present (--src: the
// installed src/ files instead).
//
// 1. Renderer (render/menus.js debriefFrame) vs every .back and .png.
//    Stop k is at 0x1CD7D0 (CALL 0x1EBE20, before the restore), so the back
//    buffer dumped at stop k is iteration k-1's complete drawing incl. the
//    cursor (0x1CE198 draws it into [0x209398] before 0x1EBEC0 presents).
//    Iteration k is drawn from dump k (+ the mouse events logged before stop
//    k+1 unless --no-events), with its locals from the dumped stack frame
//    (EBP = 0x217D80: days [EBP-0x18], submitted [EBP-0x8]; hours = EDI).
//    The back buffer of stop 0 is what precedes the loop (0x1EBF20 leaves the
//    entry FLIC's last frame in [0x209398]; the title goes to [0x2093A0] only).
//    The back buffer of the enterScreen stop after the debrief is the exit
//    FLIC mdeout's last frame (checked in tools/render-menu-check.js style).
//    Display: PNG at stop k vs the most recent iteration < k whose rows match
//    (capture lag), DAC = mdebrief's palette; torn captures as render-menu-check.
// 2. Data: per segment (dump k -> dump k+1) and closed loop from the first
//    debriefFrame dump to the first mapFrame dump: menus.js debriefFrame per
//    iteration, debriefExit, then screens.js enterScreen(2). Whole data region,
//    exclusions tools/lib/exclusions.js + 0x20FE1C (as tools/replay-menu.js).
//    A press whose latch [0x214B6F] survives into the target frame dump is
//    applied after the iteration ("late", as replay-menu.js).
import { readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { register } from "node:module";
import { decodePng, encodePng } from "./lib/png.js";
import { Disc } from "../src/disc.js";
import { Flic } from "../src/decoders/flic.js";
import { Machine, DATA_ADDRESS } from "../src/engine/sim/machine.js";
import { isExcluded } from "./lib/exclusions.js";
const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : f; };
const image = opt("--image", "game/CD/Syndicate.bin");
const dumpDir = opt("--dump", null);
const verbose = args.includes("--verbose");
const noEvents = args.includes("--no-events");
const useSrc = args.includes("--src");
const poison = args.includes("--poison");
const rncTailArg = opt("--rnc-tail", null);
const dir = (args.find((a) => !a.startsWith("--")) ?? "game/traces/lose19b").replace(/\/$/, "");
// Overlay: a module resolver hook maps every src/ module that has a
// counterpart under drafts/debrief-check/src/ to it (and overlay-relative
// imports without a counterpart back to src/), so the overlay mirrors src/.
const SRC = new URL("../src/", import.meta.url).href, OVL = new URL("./src/", import.meta.url).href;
if (!useSrc) register(`data:text/javascript,${encodeURIComponent(`
import { existsSync } from "node:fs";
import { register } from "node:module"; import { fileURLToPath } from "node:url";
const SRC = ${JSON.stringify(SRC)}, OVL = ${JSON.stringify(OVL)};
export async function resolve(spec, ctx, next) {
  const r = await next(spec, ctx);
  if (r.url.startsWith(SRC)) { const o = OVL + r.url.slice(SRC.length); if (existsSync(fileURLToPath(o))) return { ...r, url: o }; }
  else if (r.url.startsWith(OVL) && !existsSync(fileURLToPath(r.url))) return { ...r, url: SRC + r.url.slice(OVL.length) };
  return r;
}`)}`);
const { mouseEvent } = await import("../src/engine/sim/input.js");
const R = await import("../src/engine/render/menu.js");
const S = await import("../src/engine/frontend/screens.js");
const RM = await import("../src/engine/render/menus.js");
const FM = await import("../src/engine/frontend/menus.js");
const ovl = [];
if (!useSrc) for (const f of ["engine/render/menu.js", "engine/render/menus.js", "engine/frontend/menus.js", "engine/frontend/screens.js", "engine/frontend/exit.js"]) if (existsSync(new URL(f, OVL))) ovl.push(f);
console.log(`overlay: ${useSrc ? "off (--src)" : ovl.length ? ovl.join(", ") : "none"}`);

const disc = new Disc(new Uint8Array(await readFile(image)));
const get = (n) => disc.get(`SYNDICAT/DATA/${n.toUpperCase()}`);
const rfiles = {};
for (const n of ["mspr-0.tab", "mspr-0.dat", "mmapblk.dat", "mminlogo.dat", "mselect.pal", "mlogos.dat", "col01.dat"]) rfiles[n] = await get(n);
const A = R.menuAssets(rfiles);
const files = new Map();
for (const path of disc.files.keys()) { const mm = path.match(/^SYNDICAT\/(DATA\/[^/]+)$/); if (mm) files.set(mm[1].toLowerCase(), await disc.raw(path)); }
const flicLast = async (name) => { const f = new Flic(await get(name)); const fr = f.seek(f.count - 1); return { pixels: Uint8Array.from(fr.pixels), colors: Uint8Array.from(fr.colors) }; };
const dac = (colors) => { const p = new Uint8Array(768); for (let i = 0; i < 256; i++) for (let k = 0; k < 3; k++) p[3 * i + k] = Math.floor(((colors[4 * i + k] & 63) * 255 + 31) / 63); return p; };

const log = JSON.parse(await readFile(`${dir}/menu.json`, "utf8"));
const dumps = log.filter((r) => r.file);
const cache = new Map();
const raw = async (r) => { if (!cache.has(r.file)) cache.set(r.file, new Uint8Array(await readFile(`${dir}/${r.file}`))); return cache.get(r.file); };
const u32b = (b, a) => new DataView(b.buffer, b.byteOffset).getUint32(a - DATA_ADDRESS, true);
const u32 = (m, a) => m.view.getUint32(a - DATA_ADDRESS, true);
const hex = (n) => "0x" + n.toString(16);
const eventsBetween = (a, b) => log.filter((r) => r.name === "mouse" && r.seq > a.seq && r.seq < b.seq).map((r) => ({ mask: r.event.mask, x: r.event.x, y: r.event.y }));
const locals = (b, r) => { // the debrief's stack frame at a 0x1CD7D0 stop
  const e = r.ebp >>> 0;
  return { exit: b[e - 0x14 - DATA_ADDRESS] !== 0, ret: u32b(b, e - 0x1c), submitted: b[e - 8 - DATA_ADDRESS] !== 0, btn: b[e - 0xc - DATA_ADDRESS], days: u32b(b, e - 0x18), hours: r.edi >>> 0, draw: null };
};
let failures = 0;

// ------------------------------------------------------------------ 1. renderer
const fr = dumps.filter((r) => r.name === "debriefFrame");
{
  const fl = await flicLast("mdebrief.dat");
  const pal = dac(fl.colors);
  const m0 = new Machine(await raw(fr[0]));
  const bg = RM.stateBackground(fl.pixels, A, m0, 8);
  const back = async (r) => readFile(`${dir}/${r.frame}.back`);
  const diff = (a, b) => { let n = 0; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) n++; return n; };
  const dump = async (name, px) => {
    if (!dumpDir) return;
    await mkdir(dumpDir, { recursive: true });
    const rgb = new Uint8Array(64000 * 3);
    for (let i = 0; i < 64000; i++) rgb.set(pal.subarray(3 * px[i], 3 * px[i] + 3), 3 * i);
    await writeFile(`${dumpDir}/${name}.png`, encodePng(320, 200, rgb));
  };
  // The recorder armed 0x1CD7D0 while the loop was already running (stop 0 is
  // hit 1, but its back buffer is a complete debrief frame): stop 0's back
  // buffer is an earlier iteration, drawn here from dump 0 (no event before it).
  const frames = [];
  {
    const m = new Machine(Uint8Array.from(await raw(fr[0])));
    const L = locals(await raw(fr[0]), fr[0]);
    const Sc = R.screen(u32(m, 0x209398));
    RM.debriefFrame(Sc, bg, A, m, { days: L.days, hours: L.hours, submitted: L.submitted });
    const d0 = diff(Sc.px, await back(fr[0]));
    console.log(`1. renderer: stop ${fr[0].seq} back buffer (iteration before the recording, state of dump ${fr[0].seq}): ${d0} px differ`);
    if (d0) failures++;
    frames.push({ seq: fr[0].seq - 0.5, px: Sc.px });
  }
  let n = 0, exact = 0, px = 0;
  for (let i = 0; i < fr.length; i++) {
    const s = fr[i], t = dumps[dumps.indexOf(s) + 1];
    const m = new Machine(Uint8Array.from(await raw(s)));
    if (!noEvents && t) for (const e of eventsBetween(s, t)) mouseEvent(m, e);
    const L = locals(await raw(s), s);
    const Sc = R.screen(u32(m, 0x209398));
    RM.debriefFrame(Sc, bg, A, m, { days: L.days, hours: L.hours, submitted: L.submitted });
    frames.push({ seq: s.seq, px: Sc.px });
    if (t && t.name === "debriefFrame") {
      const d = diff(Sc.px, await back(t));
      n++; px += d; if (!d) exact++;
      if (d && verbose) console.log(`   back ${t.frame}: ${d} px differ`);
      if (d) { await dump(`${t.frame}-render`, Sc.px); await dump(`${t.frame}-back`, await back(t)); }
    }
  }
  console.log(`   back buffers (iteration k -> stop k+1): ${exact}/${n} exact, ${px} px differ`);
  if (exact !== n) failures++;
  // exit FLIC mdeout at the following enterScreen stop
  const es = dumps.find((r) => r.name === "enterScreen" && r.seq > fr.at(-1).seq);
  if (es) {
    const Sx = R.screen(0); Sx.px.fill(0xa5);
    for (const _ of R.flicFrames(Sx, Flic, await get("mdeout.dat")));
    const d = diff(Sx.px, await back(es));
    console.log(`   ${es.frame} back buffer = mdeout last frame: ${d} px differ`);
    if (d) failures++;
  }
  // displayed frames
  const pngRgb = async (r) => { const p = decodePng(await readFile(`${dir}/${r.frame}.png`)); const o = new Uint32Array(64000); for (let i = 0; i < 64000; i++) o[i] = (p.rgb[3 * i] << 16) | (p.rgb[3 * i + 1] << 8) | p.rgb[3 * i + 2]; return o; };
  // Per PNG: the most recent rendered iteration before the stop. Most
  // captures are torn: exact from the top down to a row, below it vertical
  // stripes of black and unrelated colours (no frame of this screen matches
  // them; a capture artefact while the loop free-runs, see NOTES.md).
  // Classified as render-menu-check: exact / torn (exact prefix, and fewer
  // than 10 % of the rows below it match) / mismatched.
  const rgbOf = (k) => (pal[3 * k] << 16) | (pal[3 * k + 1] << 8) | pal[3 * k + 2];
  let dn = 0, dex = 0, torn = 0, tornRows = 0; const bad = [], pres = {};
  for (const t of fr) {
    const rgb = await pngRgb(t);
    const f = frames.filter((g) => g.seq < t.seq).at(-1);
    if (!f) continue;
    dn++;
    const ok = new Uint8Array(200);
    for (let y = 0; y < 200; y++) { let e = 1; for (let i = y * 320; i < y * 320 + 320; i++) if (rgbOf(f.px[i]) !== rgb[i]) { e = 0; break; } ok[y] = e; }
    let pre = 0; while (pre < 200 && ok[pre]) pre++;
    pres[pre] = (pres[pre] ?? 0) + 1;
    const below = ok.subarray(pre).reduce((x, y) => x + y, 0);
    if (pre === 200) dex++;
    else if (pre > 0 && below * 10 < 200 - pre) { torn++; tornRows += pre; }
    else bad.push(`${t.frame}: exact prefix ${pre} rows, ${below} rows below match`);
  }
  console.log(`   displayed (DAC = mdebrief palette): ${dex}/${dn} exact, ${torn} torn (exact above the tear, ${tornRows} rows), ${bad.length} mismatched; exact-prefix rows histogram ${JSON.stringify(pres)}`);
  for (const b of bad.slice(0, 8)) console.log("     mismatch", b);
}

// ------------------------------------------------------------------ 2. data
const EXTRA = (a) => a >= 0x20fe1c && a < 0x20fe1e;
const ignore = (a) => isExcluded(a) || EXTRA(a);
// Heap bytes after MMINLOGO.DAT's moved packed body (bit-reader prefetch,
// uninitialised heap = environment). menu1/menu3 fitted [0x48,0x48,0,0]
// (tools/replay-menu.js); after this mission the heap there differs: fitted
// on lose19b from the dump-144 bit buffer/next word 0x20FFEC..0x20FFEF
// (BUF lo = byte0 << 6, BUF hi = byte0 >> 2 | byte1 << 6, NXT = byte1 >> 2):
// byte0 bits 2..7 = 0 with bits 0..1 = 2, byte1 = 0xFB. --rnc-tail a,b,c,d overrides.
const RNC_TAIL_MAP_ENTRY = (rncTailArg ?? "02,fb,00,00").split(",").map((x) => parseInt(x, 16));
function envFrom(post, a, b) {
  const heapGlobals = {};
  for (let x = 0x20fff4; x < 0x210024; x += 4) heapGlobals[x] = u32b(post, x);
  const alloc = [];
  for (let r = 0x208fdc; u32b(post, r + 0x1c) !== 0; r += 0x2c) alloc.push(u32b(post, u32b(post, r + 0x1c)));
  return { dosHandle: u32b(post, 0x20fe00), heapGlobals, alloc, rncTail: a.name === "enterScreen" && b.name === "mapFrame" ? RNC_TAIL_MAP_ENTRY : undefined };
}
function diffRegion(m, post) {
  const out = [];
  for (let i = 0; i < post.length; i++) if (m.bytes[i] !== post[i] && !ignore(DATA_ADDRESS + i)) out.push(DATA_ADDRESS + i);
  return out;
}
const show = (m, post, l) => l.slice(0, 8).map((a) => `${hex(a)} js ${m.bytes[a - DATA_ADDRESS]} live ${post[a - DATA_ADDRESS]}`).join("; ");
const end = dumps.findIndex((r) => r.name === "mapFrame");
const segs = dumps.slice(dumps.indexOf(fr[0]), end + 1);
// carry.state: the next 0x1EBF20 state chosen by the JS
function run(m, ctx, a, b, ev, post, carry) {
  if (a.name === "debriefFrame") {
    const late = b.name === "debriefFrame" && post ? ev.filter((e) => e.mask & 2 && post[0x214b6f - DATA_ADDRESS] === 1) : [];
    const early = ev.filter((e) => !late.includes(e));
    const r = FM.debriefFrame(m, ctx, early);
    for (const e of late) mouseEvent(m, e);
    if (b.name === "debriefFrame") { if (r !== null) throw new Error(`debrief exited (${r}) but the recording stayed`); return "debrief iteration"; }
    if (b.name !== "enterScreen") throw new Error(`uncovered ${a.name} -> ${b.name}`);
    if (r === null) throw new Error("debrief did not exit");
    carry.state = FM.debriefExit(m, ctx);
    return `last iteration + exit -> 0x1EBF20(${carry.state})`;
  }
  if (a.name === "enterScreen" && b.name === "mapFrame") {
    if (carry.state !== 2) throw new Error(`entry state ${carry.state}`);
    S.enterScreen(m, ctx, 2, ev);
    return "0x1EBF20(2) -> first map frame (screens.js)";
  }
  throw new Error(`uncovered ${a.name} -> ${b.name}`);
}
const FLIC = [[0x20fe04, 0x0e], [0x20fe14, 2], [0x20fe1e, 2], [0x20fe22, 6], [0x20fe5e, 2], [0x2093c8, 2], [0x2093ae, 1]];
const CURSOR = [[0x209094, 2], [0x20909c, 2]]; // 16-bit writes 0x1F5683 / 0x1F5694 / 0x1F570F
function poisonFor(a, b, pre) {
  if (a.name === "debriefFrame" && b.name === "debriefFrame") return CURSOR;
  if (a.name === "debriefFrame") return [...FLIC, [0x209094, 4], [0x20909c, 4], [0x20fe2c, 16], [0x214b6f, 1]]; // + exit: dword writes 0x1CE20F / 0x1CE221, MOVSD x4 name 0x1CE229, latch 0x1CE238
  if (a.name === "enterScreen") return [...FLIC, ...CURSOR];
  return [];
}
const newCtx = (post, a, b) => ({ files, frontend: { env: envFrom(post, a, b), session: { heap: new Map(), bios: [] } } });
{
  const kinds = new Map();
  for (let k = 0; k + 1 < segs.length; k++) {
    const a = segs[k], b = segs[k + 1], pre = await raw(a), post = await raw(b);
    const m = new Machine(Uint8Array.from(pre));
    // --poison: bytes the JS writes before reading set to 0xA5 first (as tools/replay-menu.js), so same-value writes are tested too.
    if (poison) for (const [p0, n] of poisonFor(a, b, pre)) for (let i = 0; i < n; i++) m.setU8(p0 + i, 0xa5);
    const ctx = newCtx(post, a, b);
    let label, res;
    try {
      if (a.name === "debriefFrame") ctx.frontend.session.debrief = locals(pre, a);
      const carry = { state: a.name === "enterScreen" ? u32b(pre, a.esp + 4) : null };
      label = run(m, ctx, a, b, eventsBetween(a, b), post, carry);
      const bad = diffRegion(m, post);
      res = bad.length ? `${bad.length} bytes: ${show(m, post, bad)}` : null;
    } catch (e) { label ??= `${a.name} -> ${b.name}`; res = `STOPPED ${e.message}`; }
    const g = kinds.get(label) ?? { n: 0, exact: 0, notes: [] };
    g.n++; if (!res) g.exact++; else { failures++; if (g.notes.length < 3) g.notes.push(`${a.seq}->${b.seq} ${res}`); }
    kinds.set(label, g);
    if (verbose && res) console.log(`   ${a.seq}->${b.seq} ${label}: ${res}`);
  }
  console.log(`2. data, per segment${poison ? " (poisoned)" : ""} (exclusions: tools/lib/exclusions.js + 0x20fe1c):`);
  for (const [k, g] of kinds) { console.log(`   ${k}: ${g.exact}/${g.n} exact`); for (const x of g.notes) console.log(`     ${x}`); }
}
{
  const m = new Machine(Uint8Array.from(await raw(segs[0])));
  let ctx = null;
  const carry = {};
  let first = null, cmp = 0;
  for (let k = 0; k + 1 < segs.length; k++) {
    const a = segs[k], b = segs[k + 1], post = await raw(b);
    const c = newCtx(post, a, b);
    if (ctx) c.frontend.session = ctx.frontend.session; else c.frontend.session.debrief = locals(await raw(a), a);
    ctx = c;
    try {
      // event phase from the recording's latch (the only use of the target dump besides the diff/env)
      const label = run(m, ctx, a, b, eventsBetween(a, b), post, carry);
      const bad = diffRegion(m, post); cmp++;
      if (bad.length && !first) first = `${a.seq}->${b.seq} ${label}: ${bad.length} bytes ${show(m, post, bad)}`;
    } catch (e) { first ??= `${a.seq}->${b.seq} STOPPED ${e.message}`; break; }
  }
  console.log(`   closed loop ${segs[0].seq}.${segs[0].name} -> ${segs.at(-1).seq}.${segs.at(-1).name} (${cmp} dumps compared): ${first ? "DIFFERS, first " + first : "exact"}`);
  if (first) failures++;
}
process.exit(failures ? 1 : 0);
