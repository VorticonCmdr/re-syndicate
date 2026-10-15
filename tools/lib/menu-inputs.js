// Environment inputs of an oracle-menu recording (tools/menu-inputs.js CLI,
// tools/check-runtime.js): values the original took from DOS, the Watcom heap
// and the event timing (not engine logic), keyed by the seq of the segment's
// source dump, in the format of menu1-inputs.js.
// Other builds (build.json from tools/oracle-menu.js --build): every base address
// below goes through translate() (tools/lib/exclusions.js: the build's g table, or
// the Watcom heap run), and the output is keyed by that build's addresses.
import { readFile } from "node:fs/promises";
import { BUILDS } from "../../src/engine/builds.js";
import { translate } from "./exclusions.js";
let DATA = 0x204030, T = (a) => a; // set per recording in menuInputs
const u32 = (b, a) => new DataView(b.buffer, b.byteOffset).getUint32(a - DATA, true);

// Map entry 0x1CEC20(0x208FDC): the nmalloc results of its records. In a dump
// inside the map they are the slot values (+0x1C -> pointer). After the map's
// exit the frees cleared the slots (0x1CED24) and the records have no end
// pointer (+0x20 = 0), so a recording without a dump inside the map does not
// contain them: no data-region byte that reaches a later dump depends on them
// (the unpacker 0x1F0AD4 keeps no pointer in the region). rncTail, by
// contrast, is visible at the next dump (unpacker bit buffer 0x20FFEC..0x20FFEF
// after the last load: menu7 250.enterScreen matches 48 48 00 00 and differs
// with 02 FB 5A A5). The pointers are then
// supplied as placeholders outside every real heap address and flagged
// `unobserved`; tools/check-runtime.js --alt-env reruns with other values to
// show that no dump depends on them.
export const UNOBSERVED_HEAP = 0x7f000000;
function mapEntry(post) {
  const alloc = [];
  let unobserved = false;
  for (let r = T(0x208fdc), i = 0; u32(post, r + 0x1c) !== 0; r += 0x2c, i++) {
    const p = u32(post, u32(post, r + 0x1c)), end = u32(post, r + 0x20);
    if (p !== 0) alloc.push(p);
    else if (end) alloc.push((u32(post, end) - u32(post, r + 0x24)) >>> 0); // [WF] 0x1CF043..0x1CF04F end = ptr + size
    else { alloc.push(UNOBSERVED_HEAP + 0x100000 * i); unobserved = true; }
  }
  // dd-menu1 (DD): 244.enterScreen has the same unpacker bit buffer as menu7 250.enterScreen
  // (DD 0x218854..0x218857 = base 0x20FFEC..0x20FFEF: 00 12 12 00), so its map entry has the same two
  // tail bytes 48 48; tails 02 FB 5A A5 make 3 bytes differ there, 48 48 FF FF none (bytes 2..3 reach no dump).
  // rncTail: menu1/menu2 value; uninitialised heap, differs per recording (lose19b: 02 FB) — check the map-entry segment
  return { alloc, rncTail: [0x48, 0x48, 0, 0], ...(unobserved ? { unobserved: ["alloc"] } : {}) };
}

export async function menuInputs(dir) {
  // Base addresses below are translated to the recording's build (build.json).
  const meta = await readFile(`${dir}/build.json`, "utf8").then(JSON.parse, () => ({}));
  const build = BUILDS[meta.build ?? "base"];
  if (!build) throw new Error(`menu-inputs: ${dir}: unknown build ${meta.build}`);
  DATA = build.data[0];
  T = (a) => translate(build, a);
  const HEAP = [T(0x20fff4), T(0x210020) + 4]; // Watcom heap words (translated run)
  const log = JSON.parse(await readFile(`${dir}/menu.json`, "utf8"));
  const dumps = log.filter((r) => r.file);
  const rd = async (r) => new Uint8Array(await readFile(`${dir}/${r.file}`));
  const out = { dosHandle: null, segments: {}, late: [], during: [] };
  // Up to the front-end exit (0x1C4221); a recording that never left the
  // front end (menu5: it ends inside the map) is read to its last dump.
  const exitAt = dumps.findIndex((r) => r.name === "frontendExit");
  const end = exitAt >= 0 ? exitAt : dumps.length - 1;
  // Unlabelled ad-hoc stops ("0x..." names) are dumped but are no segment
  // boundary: a segment ending at a labelled dump after one is keyed by the
  // last labelled stop before that dump (its runtime segment).
  const adhoc = (r) => /^0x/.test(r.name);
  const INPUT = new Set(["mouse", "key", "ail", "seqStatus"]);
  const lastStopBefore = (seq) => log.findLast((r) => r.seq < seq && !INPUT.has(r.name) && !adhoc(r));
  for (let k = 0; k < end; k++) {
    const a = dumps[k], b = dumps[k + 1];
    if (adhoc(a) && adhoc(b)) continue;
    const key = adhoc(a) ? lastStopBefore(b.seq).seq : a.seq;
    const pre = await rd(a), post = await rd(b);
    if (u32(post, T(0x20fe00))) out.dosHandle ??= u32(post, T(0x20fe00)); // first FLIC open() result
    if (a.name !== b.name) {
      const heapGlobals = {};
      for (let x = HEAP[0]; x < HEAP[1]; x += 4) heapGlobals[x] = u32(post, x);
      const env = { heapGlobals };
      // map entry: 0x1EBF20(2) ([ESP+4] at 0x1EBF20) followed by a dump inside the map
      const state = a.name === "enterScreen" && a.esp - DATA + 8 <= pre.length ? u32(pre, a.esp + 4) : null;
      if (a.name === "enterScreen" && (b.name === "mapFrame" || (state === 2 && b.name !== "enterScreen"))) Object.assign(env, mapEntry(post));
      out.segments[key] = env;
      // undumped stops in between (menu8: main menu iterations up to the quit
      // at 2720.frontendExit): the segment ending at b takes b's heap words too
      const last = lastStopBefore(b.seq);
      if (!adhoc(a) && !adhoc(b) && last && last.seq !== key && !out.segments[last.seq]) out.segments[last.seq] = { heapGlobals };
    } else if (!adhoc(a) && !adhoc(b) && log.some((r) => r.seq > a.seq && r.seq < b.seq && !INPUT.has(r.name) && !adhoc(r))) {
      // Undumped stops between two dumps (recordings without frame dumps,
      // menu7: enterScreen -> ... -> enterScreen). The segment starting at a
      // (screen entry: its loads) and the one ending at b (screen exit: its
      // frees) take the heap words of b: the exit's nfree calls rewrite every
      // word, so the entry's own values (never dumped) do not reach any dump.
      const heap = () => { const g = {}; for (let x = HEAP[0]; x < HEAP[1]; x += 4) g[x] = u32(post, x); return g; };
      const state = a.name === "enterScreen" ? u32(pre, a.esp + 4) : null; // [ESP+4] at 0x1EBF20
      if (!out.segments[a.seq]) out.segments[a.seq] = { heapGlobals: heap(), ...(state === 2 ? mapEntry(post) : {}) };
      const last = lastStopBefore(b.seq).seq;
      if (last !== a.seq && !out.segments[last]) out.segments[last] = { heapGlobals: heap() };
    }
    // A press whose latch [0x214B6F] survives into the next frame dump arrived
    // after that iteration's latch checks: consumed one frame later.
    if (a.name === b.name && /Frame$/.test(a.name) && post[T(0x214b6f) - DATA] === 1)
      for (const r of log.slice(a.seq + 1, b.seq)) if (r.name === "mouse" && r.event.mask & 2) out.late.push(r.seq);
  }
  // Key timing in mission and re-entry segments (environment): over every pair of consecutive
  // dumps, also past the first front-end exit (the extractor above stops there).
  for (let k = 0; k + 1 < dumps.length; k++) {
    const a = dumps[k], b = dumps[k + 1];
    if (adhoc(a) || adhoc(b)) continue;
    const post = ["exitTail", "campaign"].includes(a.name) && b.name === "enterScreen" ? await rd(b) : null;
    // An ESC make between two pass stops arrived after that pass's objective check (0x1C46BB: ESC
    // sets [0x214B2C] bit 3 and clears bit 0, so the loop test right after the tail would have left
    // the mission); the recording continues with the next pass, so the ESC is seen one pass later
    // (dd-menu2 38). The same holds for SPACE once the mission is won or lost (0x1C4E14: SPACE down
    // starts the release spin that ends the mission; dd-win1 125). Applied after the tail (runtime.js passStep).
    if (a.name === "pass0" && b.name === "pass0")
      for (const r of log.slice(a.seq + 1, b.seq)) if (r.name === "key" && [0x01, 0x39].includes(r.eax & 0xff)) out.late.push(r.seq);
    // Front-end re-entry after a mission (exitTail or campaign -> enterScreen): the entry FLIC
    // (0x1F0588 -> 0x1F059A) resets the scancode byte [0x2093AE] to 0x80. A dump that holds the last
    // recorded key's scancode instead shows that the keys arrived after that reset (dd-lose1 8293..8295,
    // F10 up/down/up); they are applied after the FLIC (exit.js frontEndReentry `late`).
    if (["exitTail", "campaign"].includes(a.name) && b.name === "enterScreen") {
      const keys = log.slice(a.seq + 1, b.seq).filter((r) => r.name === "key");
      const sc = post[T(0x2093ae) - DATA];
      if (keys.length && sc !== 0x80 && sc === (keys.at(-1).eax & 0xff)) for (const r of keys) out.late.push(r.seq);
    }
    // A pass that leaves the mission in its tail (next stop missionExit) with an ESC/SPACE release
    // whose make came in an earlier pass: the key was down at the objective check (else 0x1C4E14 would
    // not have ended the mission), so the release arrived during the 0x1C4E28 spin (dd-win1 127).
    if (a.name === "pass0" && b.name === "missionExit")
      for (const r of log.slice(a.seq + 1, b.seq)) if (r.name === "key" && [0x81, 0xb9].includes(r.eax & 0xff)) out.during.push(r.seq);
  }
  // A map entry after the last dump (win1b ends with undumped map frames):
  // nothing later shows its environment; placeholders, all flagged unobserved
  // (heap words: those of the entry dump).
  const lastDump = dumps.at(-1);
  if (lastDump && exitAt < 0 && lastDump.name === "enterScreen" && !out.segments[lastDump.seq]) {
    const pre = await rd(lastDump);
    if (u32(pre, lastDump.esp + 4) === 2) {
      const heapGlobals = {};
      for (let x = HEAP[0]; x < HEAP[1]; x += 4) heapGlobals[x] = u32(pre, x);
      out.segments[lastDump.seq] = { heapGlobals, ...mapEntry(pre), unobserved: ["alloc", "heapGlobals", "rncTail"] };
    }
  }
  // DPMI DOS-memory selector allocated at mission start (lands in 0x20811A).
  const p0 = log.find((r) => r.name === "pass0" && r.file);
  const sel = T(0x2080f0) + 0x2a; // sound-0.dat record +0x2A (base 0x20811A)
  if (p0) { const b = await rd(p0); out.dosSelector = b[sel - DATA] | (b[sel + 1 - DATA] << 8); }
  return out;
}
