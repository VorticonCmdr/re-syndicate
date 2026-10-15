// [WF] drafts/ai3: closed-loop replay of a lost mission through its end.
// game/traces/m19-ai (oracle-trace passes 0..199) continues in the same session
// as game/traces/lose19 (oracle-menu stops: ail, seqStatus, pass0 ... missionExit,
// exitTail, persist, campaign). One machine runs from m19-ai pass 0 through every
// pass of both recordings, the mission-loop exit and the exit segments up to the
// campaign dump (0x1EBFB0 entry). It is compared with every dump on the way.
// Inputs: the recorded loop counter, mouse events, sample statuses (0x1EC953),
// sequence statuses (0x1EFA5C), and the 72 Hz tick [0x214B08] taken from the
// target dump (ISR-owned, excluded; see tools/replay-pass.js). For the exit
// segments the environment inputs come from the target dump, as in
// tools/check-exit.js (Watcom nfree state).
// Finally 0x1EBFB0 is run past the campaign dump (no oracle: the recorder timed
// out during the outcome animation); the tool reports the branch it takes.
//   node tools/replay-lose.js [m19-ai dir] [lose19 dir]
import { readFile } from "node:fs/promises";
import { mainImage } from "../src/engine/exe.js";
import { Machine, DATA_ADDRESS } from "../src/engine/sim/machine.js";
import { step, context, passTail, passHead, loopContinues, nextLoop } from "../src/engine/sim/step.js";
import { Disc } from "../src/disc.js";
import { loadAssets } from "../src/engine/assets.js";
import { isExcluded } from "./lib/exclusions.js";
import { DefaultEnv } from "../src/game/providers.js";
import * as X from "../src/engine/frontend/exit.js";
import { debriefStart, debriefFrame } from "../src/engine/frontend/menus.js";

const [m19 = "game/traces/m19-ai", lose = "game/traces/lose19", lose2 = "game/traces/lose19b"] = process.argv.slice(2);
const disc = new Disc(new Uint8Array(await readFile("game/CD/Syndicate.bin")));
const ctx = context(mainImage(new Uint8Array(await readFile("game/exe/MAIN.EXE"))), await loadAssets(disc, "SYNDICAT/DATA"));
const env = new DefaultEnv();
ctx.outsideMain = (a) => env.outsideMain(a);
const files = new Map();
for (const path of disc.files.keys()) {
  const mm = path.match(/^SYNDICAT\/(DATA\/[^/]+)$/);
  if (mm) files.set(mm[1].toLowerCase(), await disc.raw(path));
}
const TICK = 0x214b08;
const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
const u32 = (b, a) => dv(b).getUint32(a - DATA_ADDRESS, true);
const setTick = (m, post) => m.view.setUint32(TICK - DATA_ADDRESS, u32(post, TICK), true);
const exitIgnore = (a) => isExcluded(a) || (a >= 0x20fe1c && a < 0x20fe1e); // + FLIC wall-clock word (check-exit.js)
function diff(m, post, ignore = isExcluded) {
  const out = [];
  for (let i = 0; i < post.length; i++) if (m.bytes[i] !== post[i] && !ignore(DATA_ADDRESS + i)) out.push(DATA_ADDRESS + i);
  return out;
}
const show = (m, post, list) => list.slice(0, 8).map((a) => `0x${a.toString(16)} js ${m.bytes[a - DATA_ADDRESS]} live ${post[a - DATA_ADDRESS]}`).join("; ");
const ail = (statuses, seqs, where) => ({
  sampleStatus() { if (!statuses.length) throw new Error(`no recorded sample status (${where})`); return statuses.shift(); },
  sequenceStatus() { if (!seqs.length) throw new Error(`no recorded sequence status (${where})`); return seqs.shift(); },
  setSampleAddress() {}, startSample() {},
});
let bad = 0, firstDev = null;
const report = (where, m, post, ignore) => {
  const d = diff(m, post, ignore);
  if (d.length) { bad++; firstDev ??= where; if (bad <= 12) console.log(`  ${where}: ${d.length} differing bytes ${show(m, post, d)}`); }
  return d.length;
};
const unread = (where, s, q) => { if (s.length || q.length) { bad++; firstDev ??= where; console.log(`  ${where}: unread recorded inputs (ail ${s.length}, seq ${q.length})`); } };

// ---------------------------------------------------------------- m19-ai passes
const rows = JSON.parse(await readFile(`${m19}/trace.json`, "utf8"));
const mem = (k) => readFile(`${m19}/pass${String(k).padStart(4, "0")}.mem`).then((b) => new Uint8Array(b));
const m = new Machine(await mem(0));
let n19 = 0;
for (let k = 0; k + 1 < rows.length; k++) {
  const post = await mem(k + 1);
  const s = [...(rows[k + 1].ailStatus ?? [])], q = [...(rows[k + 1].seqStatus ?? [])];
  setTick(m, post);
  step(m, ctx, { loop: rows[k + 1].ebx, prevLoop: rows[k].ebx, ail: ail(s, q, `m19 pass ${k + 1}`), mouse: rows[k + 1].mouseEvents ?? [] });
  unread(`m19 pass ${k + 1}`, s, q);
  if (!report(`m19 pass ${k + 1}`, m, post)) n19++;
}
console.log(`${m19}: ${rows.length - 1} passes closed loop, ${n19} exact`);

// ---------------------------------------------------------------- lose19 passes
const log = JSON.parse(await readFile(`${lose}/menu.json`, "utf8"));
const dump = (r) => readFile(`${lose}/${r.file}`).then((b) => new Uint8Array(b));
let s = [], q = [], loop = rows.at(-1).ebx, nPass = 0, nExact = 0, i = 0;
for (; i < log.length; i++) {
  const r = log[i];
  if (r.name === "ail") { s.push(r.eax); continue; }
  if (r.name === "seqStatus") { q.push(r.eax); continue; }
  if (r.name !== "pass0") break;
  const post = await dump(r);
  setTick(m, post);
  passTail(m, ctx, { prevLoop: loop, mouse: [] });
  loop = nextLoop(loop);
  if (!loopContinues(m)) { bad++; firstDev ??= `${r.seq}.pass0`; console.log(`  ${r.seq}.pass0: the JS left the mission loop early`); break; }
  if (r.ebx !== loop) console.log(`  ${r.seq}.pass0: EBX ${r.ebx} != ${loop}`);
  passHead(m, ctx, { loop, ail: ail(s, q, `${r.seq}.pass0`) });
  unread(`${r.seq}.pass0`, s, q);
  s = []; q = [];
  nPass++;
  if (!report(`${r.seq}.pass0`, m, post)) nExact++;
}
console.log(`${lose}: ${nPass} passes closed loop, ${nExact} exact`);

// ---------------------------------------------------------------- mission end and exit segments
const seg = async (name, run, ignore = exitIgnore) => {
  const r = log[i];
  if (!r || r.name !== name) throw new Error(`expected stop ${name}, got ${r?.name}`);
  const post = await dump(r);
  let label;
  try { label = run(post); } catch (e) { bad++; firstDev ??= `${r.seq}.${name}`; console.log(`  ${r.seq}.${name}: STOPPED ${e.message}`); i = log.length; return null; }
  const d = report(`${r.seq}.${name}`, m, post, ignore);
  console.log(`  at ${r.seq}.${name} (${label}): ${d} differing bytes`);
  i++;
  return post;
};
let p;
await seg("missionExit", (post) => {
  setTick(m, post);
  passTail(m, ctx, { prevLoop: loop, mouse: [] }); // 0x1C428E..0x1C4301 of the last pass
  loop = nextLoop(loop);
  if (loopContinues(m)) throw new Error("the JS stays in the mission loop");
  return "last pass tail, loop exit 0x1C430C";
}, isExcluded);
if (i < log.length) await seg("exitTail", (post) => {
  const heapAfterFree = {};
  for (let x = 0x20fff4; x < 0x210024; x += 4) heapAfterFree[x] = u32(post, x); // nfree state (check-exit.js envFrom)
  X.missionExitTail(m, { ...ctx, files, brackets: { heapAfterFree } });
  return "missionExitTail 0x1C4319->0x1C432C";
});
if (i < log.length) await seg("persist", () => { p = X.exitToPersist(m); return "0x1C432C->0x1D8700"; });
if (i < log.length) await seg("campaign", () => { X.run1D8700(m, p); return `0x1D8700(${p}) persistence`; });

// ---------------------------------------------------------------- campaign -> first debrief frame (lose19b)
// 0x1EBFB0 (lost: sound-1 reload 0x1EC04F, MENDLOSE FLIC with cue table 0x20FBC4,
// 0x1EF970), 0x1C4362 re-entry: prologue 0x1EB630 (title.js), entry case 1
// (mscrenup), 0x1EBF20(8), debrief entry 0x1CD020 up to the loop top 0x1CD7D0.
// Recorded inputs: MENDLOSE played to its end (lose19b was started after it;
// MENDLOSE_SKIP = no skip), no input events before the first debrief frame.
// Environment inputs from lose19b's first dump (as check-exit.js): allocation
// results and the DPMI segment/selector in the load tables 0x20FB40 (reload) and
// 0x20F9B4 (prologue), Watcom heap words, DOS handle. RNC tails (heap bytes after
// the packed body, read ahead by the bit reader): the prologue's last unpack is
// mselect.pal here (sound-1 is already loaded), tail [0, 0xC7, 0x05, 0] fitted on
// lose19b (only bytes 1..2 reach [0x20FFEE]; bit 7 of byte 2 is not observable);
// the reload's sound-1.tab tail is the title one (overwritten by the prologue).
const MENDLOSE_SKIP = 0x10000; // skip check never true: the FLIC plays all frames
const RNC_TAIL_RELOAD = [0x00, 0xc7, 0x01, 0x00], RNC_TAIL_PROLOGUE = [0x00, 0xc7, 0x05, 0x00];
const log2 = JSON.parse(await readFile(`${lose2}/menu.json`, "utf8"));
const first = log2.find((r) => r.name === "debriefFrame");
if (i === log.length && !firstDev && first) {
  const post = new Uint8Array(await readFile(`${lose2}/${first.file}`));
  const u16 = (a) => dv(post).getUint16(a - DATA_ADDRESS, true);
  const allocs = (t) => {
    const out = [];
    let dos;
    for (let r = t; u32(post, r + 0x1c) !== 0; r += 0x2c) {
      const v = u32(post, u32(post, r + 0x1c));
      if (post[r + 0x28 - DATA_ADDRESS] & 1) dos = { segment: v >>> 4, selector: u16(r + 0x2a) };
      else out.push(v);
    }
    return { alloc: out, dosAlloc: dos };
  };
  const heapGlobals = {};
  for (let x = 0x20fff4; x < 0x210024; x += 4) heapGlobals[x] = u32(post, x);
  const reload = { ...allocs(0x20fb40), rncTail: RNC_TAIL_RELOAD };
  const fctx = { ...ctx, files, frontend: { env: { ...allocs(0x20f9b4), heapGlobals, dosHandle: u32(post, 0x20fe00), rncTail: RNC_TAIL_PROLOGUE, reload }, session: { heap: new Map() } } };
  try {
    X.run1EBFB0(m, fctx, { flicSkipFrame: MENDLOSE_SKIP });
    const state = X.frontEndReentry(m, fctx, []);
    X.debriefEntry(m, fctx, state, []);
    debriefStart(m, fctx, []);
    let d = diff(m, post, exitIgnore);
    let label = `0x1EBFB0 lost + re-entry -> 0x1EBF20(${state}) -> 0x1CD020 -> first 0x1CD7D0`;
    if (d.length) { // the recording's first stop may be a later iteration of the free-running loop
      const once = new Machine(Uint8Array.from(m.bytes));
      debriefFrame(once, fctx, []);
      const d2 = diff(once, post, exitIgnore);
      console.log(`  first loop top: ${d.length} differing bytes ${show(m, post, d)}; after one iteration: ${d2.length}`);
      if (d2.length < d.length) { m.bytes.set(once.bytes); d = d2; label += " + 1 iteration"; }
    }
    if (d.length) { bad++; firstDev ??= `${lose2} ${first.seq}.debriefFrame`; console.log(`  ${first.seq}.debriefFrame: ${d.length} differing bytes ${show(m, post, d)}`); }
    console.log(`  at ${lose2} ${first.seq}.debriefFrame (${label}): ${d.length} differing bytes`);
  } catch (e) { bad++; firstDev ??= `${lose2} ${first.seq}.debriefFrame`; console.log(`  ${lose2} ${first.seq}.debriefFrame: STOPPED ${e.message}`); }
}
console.log(firstDev ? `m19-ai + lose19 + lose19b closed loop: DIFFERS (first at ${firstDev}), ${bad} failing stops` : "m19-ai + lose19 + lose19b closed loop: exact through the first debrief frame");
process.exit(firstDev ? 1 : 0);
