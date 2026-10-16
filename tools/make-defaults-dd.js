// [WF] Generates src/game/defaults-dd.js: the fixed environment values the browser
// runtime uses for the American Revolt build (DATADISK MAIN.EXE) instead of a
// recording, the DD counterpart of tools/make-defaults-runtime.js (base). Values the
// original got from DOS/DOS4GW/Watcom/IPX on the canonical DD boot, read from the
// DD recordings with the same rules tools/check-runtime.js applies to them:
//   game/traces/dd-menu1  boot -> title -> map -> brief -> team -> mission 17 pass 0
//   game/traces/dd-menu2  (continues it) abort -> campaign -> debrief ... -> mission 2
// Addresses are base names translated to the DD layout (tools/lib/exclusions.js).
//   node tools/make-defaults-dd.js > src/game/defaults-dd.js
import { readFileSync } from "node:fs";
import { Disc } from "../src/disc.js";
import { BUILDS } from "../src/engine/builds.js";
import { translate } from "./lib/exclusions.js";
import { menuInputs } from "./lib/menu-inputs.js";
import { solveRncTail } from "./lib/rnc-tail.js";

const build = BUILDS.dd, g = build.g, dg = build.dg, DATA = build.data[0];
const T = (a) => translate(build, a);
const D1 = "game/traces/dd-menu1", D2 = "game/traces/dd-menu2";
const log = (dir) => JSON.parse(readFileSync(`${dir}/menu.json`, "utf8"));
const dump = (dir, seq) => { const r = log(dir).find((x) => x.seq === seq && x.file); if (!r) throw new Error(`${dir}: no dump ${seq}`); return { row: r, b: new Uint8Array(readFileSync(`${dir}/${r.file}`)) }; };
const u32 = (b, a) => new DataView(b.buffer, b.byteOffset).getUint32(a - DATA, true);
const u16 = (b, a) => new DataView(b.buffer, b.byteOffset).getUint16(a - DATA, true);
const heap = (b) => { const o = {}; for (let a = T(0x20fff4); a < T(0x210020) + 4; a += 4) o[a] = u32(b, a); return o; };
const tables = (b, list) => {
  const alloc = [], dos = [];
  for (const t of list)
    for (let r = t; u32(b, r + 0x1c) !== 0; r += 0x2c) {
      const v = u32(b, u32(b, r + 0x1c));
      if (b[r + 0x28 - DATA] & 1) dos.push({ segment: v >>> 4, selector: u16(b, r + 0x2a) });
      else alloc.push(v);
    }
  return { alloc, dosAlloc: dos[0] };
};
const disc = new Disc(new Uint8Array(readFileSync("game/CD/Syndicate.bin")));
const file = async (name) => disc.raw(`DATADISK/${name.toUpperCase()}`);
const tail = async (b, name) => solveRncTail(await file(name), u16(b, T(0x20ffec)), u16(b, T(0x20ffee))).tail;
// 24-bit bit buffer at x20ffec after the prologue's last unpack (check-runtime.js "title"/"campaign", DD)
const prologueTail = (b) => { const v = (u16(b, T(0x20ffec)) | (b[T(0x20ffec) + 2 - DATA] << 16)) >>> 3; return [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0x1f, 0]; };

// boot (check-runtime.js bootDD, without the raw env ranges, as the base defaults)
const { row: bootRow, b: boot } = dump(D1, 0);
const esp = bootRow.esp;
const bootAlloc = [];
for (let r = g.x208dcc; u32(boot, r + 0x1c) !== 0; r += 0x2c) bootAlloc.push(u32(boot, u32(boot, r + 0x1c)));
const w = ((u16(boot, g.x20ffec) | (boot[g.x20ffec + 2 - DATA] << 16)) >>> 1) & 0xffff;
const bootInputs = {
  int10Regs: [...boot.subarray(esp + 0x64 - DATA, esp + 0x80 - DATA)],
  alloc: bootAlloc,
  int9Vector: { offset: u32(boot, g.x211f3e), selector: u16(boot, g.x211f42) },
  mouse: { cursorAlloc: u32(boot, g.x211f6c) },
  drivers: { sound: boot[g.x214b7a - DATA], music: boot[g.x214b79 - DATA] },
  // DD 0x1E1250's DPMI block and the recorded no-network outcome (flag 0x20C8BE stayed 0)
  net: { dosBlock: { offset: u32(boot, dg.d20c8a8), selector: u16(boot, dg.d20c8ac) }, result: boot[dg.d20c8be - DATA] ? 0 : -1 },
  timerSlot: u32(boot, g.x211f2c),
  esp,
  rncTail: [w & 0xff, w >>> 8, 0, 0],
  // AIL driver state of the driver install (check-runtime bootDD ranges; base: make-defaults-runtime.js)
  env: [[g.x20fd2a, g.x20fe00], [g.x215e1c, 0x21ee74]].map(([f, t]) => ({ at: f, bytes: [...boot.subarray(f - DATA, t - DATA)] })),
};
const in1 = await menuInputs(D1);
const seg = (k) => Object.fromEntries(Object.entries(in1.segments[k].heapGlobals).map(([a, v]) => [Number(a), v]));
const { b: es5 } = dump(D1, 5);
const title = { ...tables(es5, [T(0x20f9b4), T(0x20fb40)]), heapGlobals: heap(es5), dosHandle: u32(es5, T(0x20fe00)), rncTail: prologueTail(es5) };
const me = in1.segments[116];
const mapEntry = { alloc: me.alloc, heapGlobals: seg(116), rncTail: me.rncTail };
const { b: bb } = dump(D1, 487);
const { b: sd } = dump(D1, 490);
const levelName = (() => { let s = "", a = g.x20429c; for (let c; (c = sd[a - DATA]) !== 0; a++) s += String.fromCharCode(c); return s; })();
const { b: p0 } = dump(D1, 492);
const mission = u16(p0, g.x214b5e), pal = p0[g.x2081a0 + mission - DATA];
const ms = tables(p0, [g.x207f38, ...(p0[g.x214b7a - DATA] ? [g.x2080f0] : [])]);
const { b: p2 } = dump(D2, 4239); // pass 0 of the boot's second mission start
const { b: es46 } = dump(D2, 46);
const { b: et } = dump(D2, 42);
// Campaign after a won mission (game/traces/dd-win1 140.enterScreen, check-runtime.js campaignOutcomeEnv):
// sound-1 reloaded first, then the prologue loads table 0x20F9B4 only; its last unpack is mselect.pal.
const W1 = "game/traces/dd-win1";
const { b: w140 } = dump(W1, 140);
const out = {
  source: "game/traces/dd-menu1 (boot, title, map entry, frees, brackets, mission start) + game/traces/dd-menu2 (exit, campaign, 2nd mission start) + game/traces/dd-win1 (campaign after a won mission)",
  boot: { inputs: bootInputs, regs: { ebx: bootRow.ebx, edi: bootRow.edi, esp } },
  dosHandle: in1.dosHandle,
  title,
  mapEntry,
  mapFree: { heapGlobals: seg(242) },
  briefFree: { heapGlobals: seg(363) },
  acceptFree: { heapGlobals: seg(482) },
  brackets: { heapAfterFree: heap(bb) },
  startLoad: { rncTail: await tail(sd, levelName) },
  missionStart: {
    alloc: ms.alloc,
    dosAlloc: [ms.dosAlloc],
    heapGlobals: heap(p0),
    rncTail: await tail(p0, `data/hpal${String(pal).padStart(2, "0")}.dat`),
    laterSelector: u16(p2, g.x2080f0 + 0x2a), // DPMI selector of the 2nd mission start of a boot (sound-0 record +0x2A)
  },
  campaign: { ...tables(es46, [T(0x20f9b4), T(0x20fb40)]), heapGlobals: heap(es46), dosHandle: u32(es46, T(0x20fe00)), rncTail: prologueTail(es46) },
  campaignOutcome: { ...tables(w140, [T(0x20f9b4)]), heapGlobals: heap(w140), dosHandle: u32(w140, T(0x20fe00)), rncTail: await tail(w140, "data/mselect.pal"),
    // the reload's own tail never reaches a dump: the title prologue's sound-1 tail (same file, last unpack there)
    reload: { ...tables(w140, [T(0x20fb40)]), rncTail: prologueTail(es5) } },
  exitTail: { heapAfterFree: heap(et) },
};
console.log("// GENERATED by tools/make-defaults-dd.js from the recorded canonical DD boot sessions: [WF]");
console.log("// environment values only (allocator/DPMI/DOS/IPX results, heap words, RNC over-read bytes), DD addresses.");
console.log(`export const DEFAULTS_DD = ${JSON.stringify(out, null, 1)};`);
