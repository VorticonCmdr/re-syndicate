// [WF] Generates tools/defaults.js: the fixed environment values the
// browser runtime uses instead of a recording (malloc results, DPMI
// segment/selectors, DOS handle, Watcom heap words, RNC over-read bytes, boot
// registers). They are the values the original got from DOS/DOS4GW/Watcom on
// the canonical boot (menu2 = boot -> mission 1; menu3 = abort -> debrief ->
// mission 1 again). Environment values, not game data.
//   node tools/make-defaults.mjs > tools/defaults.js
import { readFileSync } from "node:fs";
const DATA = 0x204030;
const rd = (dir, name, nth = 0) => {
  const log = JSON.parse(readFileSync(`${dir}/menu.json`, "utf8"));
  const rows = log.filter((r) => r.name === name && r.file);
  const r = rows[nth];
  return { row: r, b: new Uint8Array(readFileSync(`${dir}/${r.file}`)) };
};
const u32 = (b, a) => new DataView(b.buffer, b.byteOffset).getUint32(a - DATA, true);
const u16 = (b, a) => new DataView(b.buffer, b.byteOffset).getUint16(a - DATA, true);
const heap = (b) => { const o = {}; for (let a = 0x20fff4; a < 0x210024; a += 4) o[a] = u32(b, a); return o; };
const tables = (b, list) => {
  const alloc = []; let dosAlloc;
  for (const t of list)
    for (let r = t; u32(b, r + 0x1c) !== 0; r += 0x2c) {
      const v = u32(b, u32(b, r + 0x1c));
      if (b[r + 0x28 - DATA] & 1) dosAlloc = { segment: v >>> 4, selector: u16(b, r + 0x2a) };
      else alloc.push(v);
    }
  return { alloc, dosAlloc };
};
const M2 = "game/traces/menu2", M3 = "game/traces/menu3";
// boot (as tools/check-title.js part 4, without the raw env ranges)
const { row: bootRow, b: boot } = rd(M2, "boot");
const esp = bootRow.esp;
const bootInputs = {
  int10Regs: [...boot.subarray(esp + 0x64 - DATA, esp + 0x80 - DATA)],
  alloc: [u32(boot, 0x209398), u32(boot, 0x2093a8), u32(boot, 0x209338), u32(boot, 0x209340), u32(boot, 0x214aec)],
  int9Vector: { offset: u32(boot, 0x211f3e), selector: u16(boot, 0x211f42) },
  mouse: { cursorAlloc: u32(boot, 0x211f6c) },
  drivers: { sound: boot[0x214b7a - DATA], music: boot[0x214b79 - DATA] },
  timerSlot: u32(boot, 0x211f2c),
  esp,
  rncTail: [0x00, 0xfb, 0x00, 0x00],
  // AIL driver state left by the Sound Blaster driver install (driver slots 0x20FD2A.., handles at
  // 0x215E1C..): without it 0x1EC920 sees no driver (slot 0) and plays no mission sound.
  env: [[0x20fd2a, 0x20fe00], [0x215e1c, 0x215e84]].map(([f, t]) => ({ at: f, bytes: [...boot.subarray(f - DATA, t - DATA)] })),
};
// title prologue (target = first enterScreen)
const { b: es1 } = rd(M2, "enterScreen", 0);
const title = { ...tables(es1, [0x20f9b4, 0x20fb40]), heapGlobals: heap(es1), dosHandle: u32(es1, 0x20fe00), rncTail: [0x00, 0xc7, 0x01, 0x00] };
// front-end segments (menu2 inputs.json)
const in2 = JSON.parse(readFileSync(`${M2}/inputs.json`, "utf8"));
const seg = (k) => Object.fromEntries(Object.entries(in2.segments[k].heapGlobals).map(([a, v]) => [Number(a), v]));
const mapEntry = { alloc: in2.segments[9].alloc, heapGlobals: seg(9), rncTail: in2.segments[9].rncTail };
// bracket frees (heap words at bracketB), mission start
const { b: bb } = rd(M2, "bracketB");
const in3 = JSON.parse(readFileSync(`${M3}/inputs.json`, "utf8"));
// campaign prologue (menu3: campaign -> enterScreen(8)), exit tail frees
const { b: es8 } = rd(M3, "enterScreen", 0);
const campaign = { ...tables(es8, [0x20f9b4, 0x20fb40]), heapGlobals: heap(es8), dosHandle: u32(es8, 0x20fe00), rncTail: [0x00, 0xc7, 0x01, 0x00] };
const { b: et } = rd(M3, "exitTail");
// campaign prologue after a won/lost mission (lose19b: first debrief frame, drafts/ai4):
// 0x1EC04F reloads sound-1 (table 0x20FB40) before the prologue, which then loads only
// table 0x20F9B4; its last RNC unpack is mselect.pal (tail fitted on lose19b).
const L2 = "game/traces/lose19b";
const { b: d1 } = rd(L2, "debriefFrame", 0);
const campaignOutcome = { ...tables(d1, [0x20f9b4]), heapGlobals: heap(d1), dosHandle: u32(d1, 0x20fe00), rncTail: [0x00, 0xc7, 0x05, 0x00],
  reload: { ...tables(d1, [0x20fb40]), rncTail: [0x00, 0xc7, 0x01, 0x00] } };
const out = {
  source: "game/traces/menu2 (boot, title, map entry, frees, brackets, mission start) + game/traces/menu3 (exit, campaign) + game/traces/lose19b (campaign after a lost mission)",
  boot: { inputs: bootInputs, regs: { ebx: bootRow.ebx, ebp: bootRow.ebp, esp } },
  dosHandle: in2.dosHandle,
  title,
  mapEntry,
  mapFree: { heapGlobals: seg(183) },
  briefFree: { heapGlobals: seg(349) },
  acceptFree: { heapGlobals: seg(521) },
  brackets: { heapAfterFree: heap(bb) },
  startLoad: { rncTail: [0, 0, 0, 0] },
  missionStart: {
    alloc: [0x195ee0, 0x28c048, 0x196690, 0x2f1048, 0x340048, 0x27f934, 0x298ee4, 0x2ce048, 0x198914, 0x196894], // tools/fixtures/start1-inputs.js
    dosAlloc: [{ segment: 0x905, selector: in2.dosSelector }],
    heapGlobals: { 0x20fff4: 0x340038, 0x20fff8: 0x191b98, 0x20fffc: 0, 0x210000: 0, 0x210004: 0x196d34, 0x210008: 0x164, 0x21000c: 0xffffffff, 0x210010: 0x22, 0x210014: 0xe, 0x210018: 0, 0x21001c: 0x396d64, 0x210020: 0x192a24 },
    rncTail: [0x0a, 0x0a, 0x00, 0x00],
    laterSelector: in3.dosSelector, // DPMI selector of the 2nd mission start of a boot (menu3)
  },
  campaign,
  campaignOutcome,
  exitTail: { heapAfterFree: heap(et) },
};
const hexify = (k, v) => v;
console.log("// GENERATED by tools/make-defaults.mjs from recorded canonical-boot sessions: [WF]");
console.log("// environment values only (allocator/DPMI/DOS results, heap words, RNC over-read bytes).");
console.log(`export const DEFAULTS = ${JSON.stringify(out, hexify, 1)};`);
