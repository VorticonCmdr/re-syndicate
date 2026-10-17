// [WF] Headless conformance check of tools/runtime.js: drive Game
// with RECORDED providers of an oracle-menu session and compare the machine
// with every live dump at the matching stop (whole data region; exclusions
// tools/lib/exclusions.js + 0x20FE1C as tools/replay-menu.js; all bytes at "boot").
//   node tools/check-runtime.js [--image game/CD/Syndicate.bin] [--exe game/exe/MAIN.EXE]
//        [--build base|dd] [--root DATADISK/DATA] [--trace game/traces/menu2] [--inputs <inputs.json>] [--from-seq N] [--drop SEQ] [--alt-env] [--no-control] [--verbose]
// American Revolt (DATADISK MAIN.EXE): the trace's build.json selects the build; npm run
// test:runtime replays game/traces/dd-menu1 from boot to its first mission pass, plus two
// controls (--drop 483: the team ACCEPT press, breaks the flow; --drop 491: the release during
// the mission load, changes the pass-0 dump). game/traces/dd-menu2 continues dd-menu1's parked
// 492.pass0 (--from-dump): passes, ESC, persist, campaign, debrief, map, main menu, configure,
// load/save, map, brief, team buys, research, mission 2 passes; controls --drop 1187 (colour arrow,
// 2014 differs) and --drop 3599 (weapon PURCHASE, 3971 differs).
// Default: menu2 from the boot dump (must match `npm run test:session`), a
// negative control (one recorded mouse move dropped), then menu3 from its
// missionExit dump and from its first enterScreen (debrief entry), then menu7
// from boot (per-iteration main menu, team buys, research), with the unobserved
// map-entry pointers varied, and a dropped-purchase control.
//
// Every runtime sync is matched against the recording's next stop (all logged
// stops except input rows and unlabelled ad-hoc breakpoints): the label must
// match ("flow"), and where the stop is dumped the whole data region is
// compared. Runtime syncs at labels the recording never had armed (e.g. the
// dispatcher loop head 0x1EB8D7 "mainMenuFrame" in menu2/menu3) are skipped.
//
// Recorded providers (RecordedSession): inputs per segment come from
// menu.json (mouse rows, key rows = EAX & 0xFF at 0x1DBCF9, ail rows = sample
// statuses at 0x1EC953); environment from inputs.json (tools/menu-inputs.js;
// derived in memory with tools/lib/menu-inputs.js when the trace has none or
// an incomplete one, or from --inputs) and, where inputs.json has no entry,
// from the segment's target dump exactly
// as tools/check-title.js (title prologue), tools/check-exit.js (campaign,
// exit tail) and tools/replay-menu.js (bracket frees) do; boot environment
// from the boot dump (tools/check-title.js part 4). Fixtures:
// tools/fixtures/start1-inputs.js (mission start, with the trace's DPMI
// selector) and tools/fixtures/boot2-startload-inputs.js.
// Recordings with the free-running loop heads (mainMenuFrame 0x1EB8D7,
// configureFrame 0x1CB7D9, loadSaveFrame 0x1DAFD8; menu5 on) are replayed one
// loop iteration per stop (runtime per-iteration path, menus.js); older ones
// keep the atomic main-menu segment (screens.js mainMenuSegment).
import "./lib/memgz.js"; // gzipped trace snapshots (*.mem.gz)
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { Disc } from "../src/disc.js";
import { Machine } from "../src/engine/sim/machine.js";
import { isExcluded, ignoreFor, translate } from "./lib/exclusions.js";
import { BUILDS } from "../src/engine/builds.js";
import { existsSync } from "node:fs";
import { menuInputs } from "./lib/menu-inputs.js";
import { solveRncTail } from "./lib/rnc-tail.js";
import { START1_INPUTS } from "./fixtures/start1-inputs.js";
import { BOOT2_STARTLOAD } from "./fixtures/boot2-startload-inputs.js";
import { Game, loadGameData, EndOfInput, asUnported } from "../src/game/runtime.js";
import { DefaultEnv } from "../src/game/providers.js";

const args = process.argv.slice(2);
const opt = (n, f) => { const i = args.indexOf(n); return i >= 0 ? args.splice(i, 2)[1] : f; };
const imagePath = opt("--image", "game/CD/Syndicate.bin");
const onlyTrace = opt("--trace", null);
// Build of the recording: --build, else the trace's build.json (tools/oracle-menu.js --build), else base.
// Per build: executable, data root, data region and exclusions (as tools/replay-pass.js).
const traceMeta = onlyTrace && existsSync(`${onlyTrace}/build.json`) ? JSON.parse(readFileSync(`${onlyTrace}/build.json`, "utf8")) : {};
const buildId = opt("--build", traceMeta.build ?? "base");
const build = BUILDS[buildId];
if (!build) throw new Error(`unknown build ${buildId} (${Object.keys(BUILDS).join(", ")})`);
if (build.id !== "base" && !onlyTrace) throw new Error(`--build ${build.id}: give the recording with --trace (the default runs are base recordings)`);
const EXE = { base: "game/exe/MAIN.EXE", dd: "game/exe/builds/DATADISK_MAIN.EXE" };
const ROOT = { base: "SYNDICAT/DATA", dd: "DATADISK/DATA" };
const exePath = opt("--exe", EXE[build.id]);
const rootPath = opt("--root", traceMeta.root ?? ROOT[build.id]);
const DATA_ADDRESS = build.data[0];
const tr = (a) => translate(build, a); // base data address -> this build's (throws where unknown)
const inputsArg = opt("--inputs", null);
const fromSeqArg = opt("--from-seq", null); // start at a dumped enterScreen / pass0 / missionExit stop
const fromDumpArg = opt("--from-dump", null); // start from a parked pass dump of another trace (the recording continues it)
const savesDir = opt("--saves-dir", null); // original save files to compare with the slots the port wrote
const mustDiffer = args.includes("--must-differ"); // negative control (e.g. --from-dump without its --poke): passes when a dump differs or the flow breaks
const pokeArg = opt("--poke", null);
// --poke-seq <file>: { poke: [{ seq, address, bytes, why }] } test input applied while parked at stop `seq`
const pokeSeqArg = opt("--poke-seq", null);
const seqPokes = pokeSeqArg ? JSON.parse(readFileSync(pokeSeqArg, "utf8")).poke : []; // with --from-dump: test-input pokes ({ poke: [{ address, bytes }] }) applied to it
const dropArg = opt("--drop", null); // negative control: drop one input row (must differ or break the flow)
const altEnv = args.includes("--alt-env"); // vary the environment inputs the recording does not contain (sensitivity control)
const verbose = args.includes("--verbose");
const noControl = args.includes("--no-control");
const ignoreRegion = build.id === "base" ? isExcluded : ignoreFor(build);
const FE1C = tr(0x20fe1c);
const ignore = (a) => ignoreRegion(a) || (a >= FE1C && a < FE1C + 2);
const hex = (n) => "0x" + n.toString(16);

const RNC_TAIL_PROLOGUE = [0x00, 0xc7, 0x01, 0x00]; // tools/check-title.js / check-exit.js
const BOOT_RNC_TAIL = [0x00, 0xfb, 0x00, 0x00]; // tools/check-title.js part 4

// Stop rows of a recording: every logged stop except the input rows (mouse,
// key, ail, seqStatus) and ad-hoc stops without a label (oracle-menu names an
// unlabelled breakpoint by its address, "0x..."; those may be dumped but are
// no runtime sync point). In menu2/menu3 every stop row is dumped; menu5's
// loop heads and map frames are not.
const INPUT_ROWS = new Set(["mouse", "key", "ail", "seqStatus"]);
const isStop = (r) => !INPUT_ROWS.has(r.name) && !/^0x/.test(r.name);
// Loop heads of the free-running screens (tools/oracle-menu.js FRAMES); a
// recording made with them armed has all of them armed.
const FREE_HEADS = ["mainMenuFrame", "configureFrame", "loadSaveFrame", "debriefFrame"];
// The debrief runs per iteration too when the recording has debriefFrame stops
// (win1b); its entry step (0x1CD020 .. first head) takes every event of its
// segment for the button-release wait 0x1CD03E (runtime.js debriefStep).
const HEAD_OF = { mainMenu: "mainMenuFrame", configure: "configureFrame", loadSave: "loadSaveFrame", debrief: "debriefFrame", multi: "multiFrame" };
const isPressRow = (r) => (r.name === "key" ? (r.eax & 0xff) < 0x80 : r.name === "mouse" && (r.event.mask & 2) !== 0);
const toEvent = (r) => r.name === "key" ? { key: r.eax & 0xff } : r.name === "mouse" ? { mask: r.event.mask, x: r.event.x, y: r.event.y } : null;

class RecordedSession {
  constructor(dir, { startSeq = null, drop = null, inputs } = {}) {
    this.dir = dir;
    this.log = JSON.parse(readFileSync(`${dir}/menu.json`, "utf8"));
    this.inputs = inputs;
    this.stops = this.log.filter(isStop);
    this.adhoc = this.log.filter((r) => r.file && !isStop(r)); // dumped, but no sync point
    // Labels this recording had armed; runtime syncs at other labels are skipped.
    this.labels = new Set(this.stops.map((r) => r.name));
    this.seqArmed = this.log.some((r) => r.name === "seqStatus");
    this.free = ["mainMenuFrame", "configureFrame", "loadSaveFrame"].some((n) => this.labels.has(n));
    if (this.free) for (const n of FREE_HEADS) this.labels.add(n);
    this.pos = startSeq === null ? -1 : this.stops.findIndex((r) => r.seq === startSeq); // last synced stop (-1: before boot)
    if (startSeq !== null && (this.pos < 0 || !this.stops[this.pos].file)) throw new Error(`no dumped stop with seq ${startSeq}`);
    this.next = this.pos < 0 ? -1 : this.stops[this.pos].seq; // input rows up to this seq were delivered
    this.drop = drop; // seq of an event to drop (negative control)
    this.cache = new Map();
    const self = this;
    // outsideMain: bytes past MAIN's data objects read by ported code (ai.js objByte), as tools/replay-pass.js
    // (DefaultEnv, [PROVEN] ledger 0x1CA246; covers the base and the DD address).
    const outside = new DefaultEnv();
    this.env = { boot: (g) => self.boot(g), segment: (kind, g, info) => self.envFor(kind, info), outsideMain: (a) => outside.outsideMain(a) };
    this.input = { segment: (kind, g, info) => self.take(kind, info) };
  }
  dump(r) {
    if (!this.cache.has(r.file)) this.cache.set(r.file, new Uint8Array(readFileSync(`${this.dir}/${r.file}`)));
    return this.cache.get(r.file);
  }
  // The segment the runtime is in: from the last synced stop to the next one.
  pair() {
    if (this.pos + 1 >= this.stops.length) throw new EndOfInput(`${this.dir} after seq ${this.stops[this.pos]?.seq}`);
    return [this.stops[this.pos], this.stops[this.pos + 1]];
  }
  // At every runtime sync: null when the recording never had that label
  // armed (skipped), else the matching stop row; throws on a flow mismatch.
  advance(name) {
    if (!this.labels.has(name)) return null;
    const want = this.stops[this.pos + 1];
    if (!want || want.name !== name) throw new Error(`control flow: sync ${name} but the recording has ${want ? `${want.seq}.${want.name}` : "no more stops"}`);
    this.pos++;
    return want;
  }
  // First dumped stop at or after row b (environment read from a later dump
  // when the segment's own end stop is not dumped).
  dumpFrom(b) { return this.log.find((r) => r.seq >= b.seq && r.file && isStop(r)); }
  u32(b, a) { return new DataView(b.buffer, b.byteOffset).getUint32(a - DATA_ADDRESS, true); }
  u16(b, a) { return new DataView(b.buffer, b.byteOffset).getUint16(a - DATA_ADDRESS, true); }
  heap(b) { const o = {}; for (let a = 0x20fff4; a < 0x210024; a += 4) o[tr(a)] = this.u32(b, tr(a)); return o; }
  prologue(b) { // tools/check-title.js envFrom / tools/check-exit.js envFrom (campaign)
    const alloc = []; let dosAlloc;
    for (const t of [tr(0x20f9b4), tr(0x20fb40)])
      for (let r = t; this.u32(b, r + 0x1c) !== 0; r += 0x2c) {
        const v = this.u32(b, this.u32(b, r + 0x1c));
        if (b[r + 0x28 - DATA_ADDRESS] & 1) dosAlloc = { segment: v >>> 4, selector: this.u16(b, r + 0x2a) };
        else alloc.push(v);
      }
    return { alloc, dosAlloc, heapGlobals: this.heap(b), dosHandle: this.u32(b, tr(0x20fe00)), rncTail: RNC_TAIL_PROLOGUE };
  }
  boot() { // tools/check-title.js part 4
    if (build.id === "dd") return this.bootDD();
    if (build.id !== "base") throw new Error(`boot environment: base layout only (build ${build.id})`);
    const row = this.stops[0];
    if (this.pos !== -1 || row.name !== "boot") throw new Error("boot() but the session does not start at the boot dump");
    const boot = this.dump(row), m = new Machine(boot);
    const du32 = (x) => (m.u16(x) | (m.u16(x + 2) << 16)) >>> 0;
    const esp = row.esp;
    const ENV = [[0x20fc20, 0x20fd2a], [0x20fd2a, 0x20fe00], [0x20fff4, 0x210024], [0x210024, 0x210380], [0x215e1c, 0x215e84],
      [0x215e84, 0x215f00], [0x216000, esp - 4], [esp + 0x26, esp + 0x64], [esp + 0x85, esp + 0x88], [esp + 0x88, 0x217e90], [0x217e90, 0x218030]];
    return {
      inputs: {
        env: ENV.map(([f, t]) => ({ at: f, bytes: boot.subarray(f - DATA_ADDRESS, t - DATA_ADDRESS) })),
        int10Regs: [...boot.subarray(esp + 0x64 - DATA_ADDRESS, esp + 0x80 - DATA_ADDRESS)],
        alloc: [du32(0x209398), du32(0x2093a8), du32(0x209338), du32(0x209340), du32(0x214aec)],
        int9Vector: { offset: du32(0x211f3e), selector: m.u16(0x211f42) },
        mouse: { cursorAlloc: du32(0x211f6c) },
        drivers: { sound: m.u8(0x214b7a), music: m.u8(0x214b79) },
        timerSlot: du32(0x211f2c), esp, rncTail: BOOT_RNC_TAIL,
      },
      regs: { ebx: row.ebx, ebp: row.ebp, esp },
    };
  }
  // [WF] DD boot environment (stop 0x1DE217, DD main 0x1DDD60), the base ranges above per DD layout:
  //   AIL timer tables / AIL state / Watcom heap words: the base ranges through the +0x8868 run
  //     (tools/lib/exclusions.js translate: g.x20fd2a, g.x20fe00 and the heap words);
  //   Watcom runtime state: base 0x210024..0x210380 +0x8868 (DD 0x1F4CB8 reads the DOS/4GW flag
  //     0x218B72 = base 0x21030A + 0x8868);
  //   driver handles + Watcom library words: g.x215e1c (0x21EE08) up to the argv global 0x21EE74
  //     (base 0x215E84; Watcom startup DD 0x1F6993 PUSH [0x21EE74], PUSH [0x21EE78] = base 0x1F3903/0x1F3909);
  //     DD has one dword more in between (0x21EE6C, written by the Watcom library at 0x1F6BE9);
  //   argv globals + command-line copy: 0x21EE74 .. S + 0x70, and the dead stack from S + 0x170, where
  //     S = object-2 end - 0x2000 (base 0x215E90 = 0x217E90 - 0x2000, DD 0x21EE80 = 0x220E80 - 0x2000:
  //     the argv strings start there in both boot dumps; LE initial ESP = object-2 end in both EXEs);
  //   main's frame (DD 0x1DDD63 SUB ESP,0x84): older bytes after the intro command, after the mode byte
  //     [esp+0x80] (DD 0x1DDDA1), and the frames above main from [esp+0x84] (saved EBX/ESI/EDI, return
  //     0x1F69A4, argc/argv: DD 0x1DDD97 [esp+0x94], 0x1DDD69 [esp+0x98]) to the object-2 end 0x220E80;
  //   object-2 padding 0x220E80 .. object-4 base 0x2218B0 (LE object table).
  bootDD() {
    const row = this.stops[0];
    if (this.pos !== -1 || row.name !== "boot") throw new Error("boot() but the session does not start at the boot dump");
    const boot = this.dump(row), m = new Machine(boot, { build });
    const g = build.g;
    const du32 = (x) => (m.u16(x) | (m.u16(x + 2) << 16)) >>> 0;
    const esp = row.esp;
    const S = 0x220e80 - 0x2000;
    const ENV = [[tr(0x20fc20), tr(0x20fd2a)], [tr(0x20fd2a), tr(0x20fe00)], [tr(0x20fff4), tr(0x210020) + 4], [0x210024 + 0x8868, 0x210380 + 0x8868],
      [g.x215e1c, 0x21ee74], [0x21ee74, S + 0x70], [S + 0x170, esp - 4], [esp + 0x26, esp + 0x64], [esp + 0x81, esp + 0x84], [esp + 0x84, 0x220e80], [0x220e80, 0x2218b0]];
    // Allocations of the boot file list (0x1D01C0(0x20C608) = base 0x1CEC20(0x208DCC)): slot pointers, in record order.
    const alloc = [];
    for (let r = g.x208dcc; du32(r + 0x1c) !== 0; r += 0x2c) alloc.push(du32(du32(r + 0x1c)));
    // rncTail: the unpacker's bit buffer after the HREQ.DAT unpack holds the two prefetched tail bytes
    // shifted left by one bit (17 bits at x20ffec; probe: tail 11 22 -> 22 44 00); bytes 2/3 have no effect.
    const w = ((m.u16(g.x20ffec) | (m.u8(g.x20ffec + 2) << 16)) >>> 1) & 0xffff;
    return {
      inputs: {
        env: ENV.map(([f, t]) => ({ at: f, bytes: boot.subarray(f - DATA_ADDRESS, t - DATA_ADDRESS) })),
        int10Regs: [...boot.subarray(esp + 0x64 - DATA_ADDRESS, esp + 0x80 - DATA_ADDRESS)],
        alloc,
        int9Vector: { offset: du32(g.x211f3e), selector: m.u16(g.x211f42) },
        mouse: { cursorAlloc: du32(g.x211f6c) },
        drivers: { sound: m.u8(g.x214b7a), music: m.u8(g.x214b79) },
        // DD 0x1E1250's DPMI block (0x1E126F/0x1E1276) and its outcome: the flag 0x20C8BE stays 0 -> -1
        // network probe outcome; with a driver (NetBIOS over IPX) also the DPMI results the setup stored
        net: { dosBlock: { offset: du32(build.dg.d20c8a8), selector: m.u16(build.dg.d20c8ac) }, result: m.u8(build.dg.d20c8be) ? 0 : -1,
          buffers: [0x21a7e0, 0x21a7d4].map((a) => ({ segment: m.u16(a), selector: m.u16(a + 6) })),
          blocks: [...Array(8)].map((_, k) => ({ offset: du32(0x21a7ec + 6 * k), selector: m.u16(0x21a7f0 + 6 * k) })) },
        timerSlot: du32(g.x211f2c), esp, rncTail: [w & 0xff, w >>> 8, 0, 0],
        keys: this.log.filter((r) => r.name === "key" && r.seq < row.seq).map((r) => r.eax & 0xff), // ISR stores before the boot stop
      },
      regs: { ebx: row.ebx, edi: row.edi, esp },
    };
  }
  envFor(kind, info = {}) {
    const [a, b] = this.pair();
    const seg = this.inputs.segments[a?.seq] ?? {};
    const base = { dosHandle: this.inputs.dosHandle, ...seg };
    if (seg.heapGlobals) base.heapGlobals = Object.fromEntries(Object.entries(seg.heapGlobals).map(([x, v]) => [Number(x), v]));
    switch (kind) {
      case "title": case "campaign": // won/lost (both builds): sound-1 reload 0x1EC04F (DD 0x1EEF3x) before the prologue
        if (kind === "campaign" && a.file && this.dump(a)[tr(0x214b2c) - DATA_ADDRESS] & 6) return this.campaignOutcomeEnv(this.dump(this.dumpFrom(b)));
        if (build.id === "dd") { // [WF] rncTail from the following dump (see below); the campaign re-entry runs the same prologue (title.js)
        const d = this.dump(this.dumpFrom(b));
        const p = this.prologue(d);
        // After the prologue's last unpack (sound-1.tab) the unpacker's 24-bit bit buffer at x20ffec holds
        // the prefetched tail bytes shifted left by 3 (single-bit probes: tail bit k of byte i -> buffer bit
        // 8i + k + 3; tail[2] bits 5..7 and tail[3] have no effect, taken as 0).
        const v = (this.u16(d, tr(0x20ffec)) | (d[tr(0x20ffec) + 2 - DATA_ADDRESS] << 16)) >>> 3;
        return { ...p, rncTail: [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0x1f, 0] };
      }
        return this.prologue(this.dump(this.dumpFrom(b)));
      case "exitTail": case "brackets": return { heapAfterFree: this.heap(this.dump(this.dumpFrom(b))) };
      case "accept": // state-10 exit frees: heap words from the dump after them when no segment input has them
        return base.heapGlobals ? base : { ...base, heapGlobals: this.heap(this.dump(this.dumpFrom(b))) };
      case "netExchange": { // DD pass-0 exchange 0x1E04F0: the peers' slots as received. FITTED (no .1dba07 dump in an
        // oracle-menu recording): the slot in the pass-0 dump with its order code put back to 1 (code 1 on another
        // player's slot is only cleared, DD 0x1DBEA3 -> 0x1DD6CC); peer states from the same dump.
        const row = this.log.find((r) => r.seq >= b.seq && r.file && r.name === "pass0");
        if (!row) return {};
        const d = this.dump(row), at = (a) => a - DATA_ADDRESS, O = build.order, me = this.u16(d, build.g.x214b46);
        const peers = [...d.subarray(at(build.dg.d21a7c8), at(build.dg.d21a7c8) + 8)];
        const slots = {};
        for (let p = 0; p < 8; p++) if (p !== me && peers[p] === 1) {
          const s0 = Uint8Array.from(d.subarray(at(build.g.x214604 + O.stride * p), at(build.g.x214604 + O.stride * (p + 1))));
          if (row.ebx === 0) s0[O.code] = 1; // the start pass; later passes: the slot as dumped (codes 0 in a peer
          // slot without orders; an executed code is cleared and cannot be recovered from the dump -> mismatch shows)
          slots[p] = s0;
        }
        return { slots, peers };
      }
      case "net": { // DD network login results (transport, environment) from the dump after 0x1D9720 (bracketC)
        const d = this.dump(this.dumpFrom(b)), at = (a) => a - DATA_ADDRESS, stride = build.player.stride;
        const peers = [...d.subarray(at(build.dg.d21a7c8), at(build.dg.d21a7c8) + 8)];
        const records = {};
        for (let p = 0; p < 8; p++) if (peers[p] === 1) records[p] = d.subarray(at(build.g.x2124cc + stride * p), at(build.g.x2124cc + stride * (p + 1)));
        return { me: this.u16(d, build.dg.d20c8c0), peers, records };
      }
      case "startLoad": if (build.id === "base") return BOOT2_STARTLOAD;
        return this.startLoadEnv(this.dump(this.dumpFrom(b)));
      case "missionStart": if (build.id === "base") return { ...START1_INPUTS, mouse: undefined, dosAlloc: [{ ...START1_INPUTS.dosAlloc[0], selector: this.inputs.dosSelector }] };
        return this.missionStartEnv(this.dump(this.dumpFrom(b)));
      default: return base;
    }
  }
  // Other builds: the mission-start environment from the recording's own dumps (base uses
  // the start1/boot2 fixtures, whose values every canonical base boot shares).
  // startLoad (0x1D92EB..0x1D9362, level load): rncTail of GAMEnn.DAT, solved from the
  // unpacker's bit-reader words in the dump after the load (setupDone).
  startLoadEnv(d) {
    const name = this.cstring(d, tr(0x20429c)); // the name buffer the game opened (DD 0x1DBDD5/0x1DBE84 pass 0x207AC8)
    return { rncTail: this.rncTail(d, name) };
  }
  // missionStart (0x1D9362 .. first pass): the nmalloc results and DPMI block of the
  // mission file tables (0x207F38, and 0x2080F0 with sound) are their slot values in the
  // pass-0 dump (the files stay loaded during the mission), the heap words are that
  // dump's, and rncTail is solved for the last unpack, HPALnn.DAT (0x1D91DD..0x1D920F).
  missionStartEnv(d) {
    const alloc = [], dosAlloc = [];
    const tables = [tr(0x207f38), ...(d[tr(0x214b7a) - DATA_ADDRESS] ? [tr(0x2080f0)] : [])];
    for (const t of tables) for (let r = t; this.u32(d, r + 0x1c) !== 0; r += 0x2c) {
      const v = this.u32(d, this.u32(d, r + 0x1c));
      if (d[r + 0x28 - DATA_ADDRESS] & 1) dosAlloc.push({ segment: v >>> 4, selector: this.u16(d, r + 0x2a) });
      else alloc.push(v);
    }
    const mission = this.u16(d, tr(0x214b5e)), pal = d[tr(0x2081a0) + mission - DATA_ADDRESS];
    // a DD network game loads the fixed "data/hpal01.dat" (DD 0x207AA4; missionstart.js)
    const name = build.id === "dd" && d[tr(0x214b75) - DATA_ADDRESS] ? this.cstring(d, build.dg.d207aa4) : "data/hpal" + String(pal).padStart(2, "0") + ".dat";
    return { alloc, dosAlloc, heapGlobals: this.heap(d), rncTail: this.rncTail(d, name) };
  }
  // Campaign after a won/lost mission (dd-win1): 0x1EC04F (DD 0x1EEF3x) reloads sound-1 (table 0x20FB40)
  // before the prologue, which then loads only table 0x20F9B4 (exit.js reload1EC04F). The prologue's
  // allocations and heap words are the following dump's; its last RNC unpack is data/mselect.pal
  // (the table's last record), whose tail is solved from that dump's bit-reader words. The reload's
  // own tail and heap words never reach a dump (the prologue's unpacks and nmallocs follow): taken
  // from the same dump / as zeros (unobserved).
  campaignOutcomeEnv(d) {
    const tables = (list) => {
      const alloc = []; let dosAlloc;
      for (const t of list) for (let r = t; this.u32(d, r + 0x1c) !== 0; r += 0x2c) {
        const v = this.u32(d, this.u32(d, r + 0x1c));
        if (d[r + 0x28 - DATA_ADDRESS] & 1) dosAlloc = { segment: v >>> 4, selector: this.u16(d, r + 0x2a) };
        else alloc.push(v);
      }
      return { alloc, dosAlloc };
    };
    const reload = d[tr(0x214b7a) - DATA_ADDRESS] ? { ...tables([tr(0x20fb40)]), heapGlobals: this.heap(d), rncTail: [0, 0, 0, 0], unobserved: ["rncTail", "heapGlobals"] } : undefined;
    return { ...tables([tr(0x20f9b4)]), heapGlobals: this.heap(d), dosHandle: this.u32(d, tr(0x20fe00)), rncTail: this.rncTail(d, "data/mselect.pal"), reload };
  }
  cstring(d, a) { let s = ""; for (let c; (c = d[a - DATA_ADDRESS]) !== 0; a++) s += String.fromCharCode(c); return s; }
  rncTail(d, name) {
    const raw = data.files.get(name.toLowerCase());
    if (!raw) throw new Error("rncTail: " + name + " not on the disc");
    return solveRncTail(raw, this.u16(d, tr(0x20ffec)), this.u16(d, tr(0x20ffee))).tail;
  }
  // check-title.js phasesFor (title segment only)
  titlePhases(rows) {
    const p = {};
    const keys = rows.filter((r) => r.name === "key"), presses = rows.filter((r) => r.name === "mouse" && r.event.mask & 2);
    for (const r of keys) p[r.seq] = (r.eax & 0x80) ? "title" : "preflic";
    const lastPress = presses.length ? presses[presses.length - 1].seq : Infinity;
    for (const r of rows.filter((r) => r.name === "mouse")) p[r.seq] = r.seq < lastPress && presses.length > 1 ? "load" : "wait";
    // A press before any key, with keys and further presses after it (mpfe-8386: scripted clicks and F4
    // sent while the title ran): that first press stopped the title FLIC, the rest arrived with the click
    // latch still set (the live click position stays the first press's, the scancode byte the last key),
    // i.e. while mscrenup played. Input timing (environment); validated by the enterScreen dump.
    const inputs = rows.filter((r) => r.name === "key" || r.name === "mouse");
    if (inputs.length && inputs[0].name === "mouse" && (inputs[0].event.mask & 2) && keys.length && presses.length > 1) {
      for (const r of inputs) p[r.seq] = r === inputs[0] ? "title" : "mscrenup";
    }
    // Keys first (mpexit-8387: ESC pairs sent repeatedly to skip the intro, the title clicks after them):
    // the first key stopped the title FLIC, the next key press (scancode <= 0x7F) ended the wait loop,
    // everything after it arrived while mscrenup played (the scancode byte is the last key's, not 0x80).
    if (inputs.length && inputs[0].name === "key" && !presses.some((r) => r.seq < inputs[0].seq)) {
      const end = inputs.findIndex((r, i) => i > 0 && r.name === "key" && !((r.eax & 0xff) & 0x80));
      if (end > 0) for (const [i, r] of inputs.entries()) p[r.seq] = i === 0 ? "title" : i === end ? "wait" : i < end ? "wait" : "mscrenup";
    }
    return p;
  }
  // Input rows of the current segment not delivered yet (the rows of a
  // segment whose runtime step synced twice on one request come with the next).
  take(kind) {
    const [, b] = this.pair();
    const rows = this.log.filter((r) => r.seq > this.next && r.seq < b.seq && r.seq !== this.drop && INPUT_ROWS.has(r.name));
    this.next = b.seq;
    // Free-running screens, one loop iteration per segment. Input-timing model
    // (environment, not engine logic): the stop is the loop head (CALL
    // 0x1EBE20); an event reaches the ISR / mouse callback at an unknown point
    // of the iteration. An iteration that stays in the loop did not see its
    // events (`late`: applied after the body, before the next head); one that
    // left the loop saw them up to its last press (`events`, before the body)
    // and the rest arrived after the decision (`late`: applied before the next
    // stop). The flow check (iteration count per stop) validates the model.
    const head = HEAD_OF[kind];
    if (this.free && head && this.log.some((r) => r.name === head)) {
      const all = rows.filter((r) => r.name === "key" || r.name === "mouse");
      let p = 0;
      if (b.name !== head) for (let i = 0; i < all.length; i++) if (isPressRow(all[i])) p = i + 1;
      return { events: all.slice(0, p).map(toEvent), late: all.slice(p).map(toEvent), final: false };
    }
    // Pacer screens (map, brief, team, research) in recordings with the free-running loop heads: the
    // free-loop model above applied to their frames. An iteration between two frame stops of the
    // same screen stayed in the screen, so it did not see the events of its segment (`late`:
    // applied after its body; dd-lose1 8151, the brief ACCEPT press handled one frame later).
    // The flow check validates it; every recording stays exact with it (menu7, win1b, menu8,
    // dd-menu1/2, dd-lose1).
    const [pa] = this.pair();
    if (kind === "frame" && this.free && pa.name === b.name && /Frame$/.test(b.name)) {
      const all = rows.filter((r) => r.name === "key" || r.name === "mouse");
      return { events: [], late: all.map(toEvent), final: true };
    }
    const late = new Set(this.inputs.late ?? []), during = new Set(this.inputs.during ?? []);
    const phase = kind === "title" ? this.titlePhases(rows) : {};
    const events = [], lateEv = [], ail = [], seq = [];
    const duringEv = []; // keys that arrived during the pass's ISR wait (menu-inputs.js `during`)
    for (const r of rows) {
      if (r.name === "ail") { ail.push(r.eax); continue; }
      if (r.name === "seqStatus") { seq.push(r.eax); continue; } // music sequence status read at 0x1EFA5C (EAX)
      const e = toEvent(r);
      if (!e) continue;
      if (phase[r.seq]) e.phase = phase[r.seq];
      (late.has(r.seq) ? lateEv : during.has(r.seq) ? duringEv : events).push(e);
    }
    // seq only for recordings with the seqStatus point armed (else the runtime's default status)
    const out = { events, late: lateEv, during: duringEv, final: true, ail: kind === "pass" ? ail : undefined, seq: kind === "pass" && this.seqArmed ? seq : undefined };
    if (kind === "title") out.titleSkipFrame = events.some((e) => e.phase === "title") ? 1 : null;
    return out;
  }
}

function diff(m, want, all) {
  const out = [];
  for (let i = 0; i < want.length; i++) if (m.bytes[i] !== want[i] && (all || !ignore(DATA_ADDRESS + i))) out.push(DATA_ADDRESS + i);
  return out;
}
const describe = (d, m, want) => `${d.length} bytes; ${d.slice(0, 8).map((a) => `${hex(a)} js ${m.bytes[a - DATA_ADDRESS]} live ${want[a - DATA_ADDRESS]}`).join("; ")}`;

// Environment inputs: --inputs <file>, else derived in memory from the
// recording with tools/lib/menu-inputs.js (identical to the checked inputs.json
// of menu2/menu3; a trace's own inputs.json may predate the current extractor).
async function inputsFor(dir, alt = altEnv) {
  if (inputsArg) return JSON.parse(readFileSync(inputsArg, "utf8"));
  // tools/lib/menu-inputs.js translates its base addresses to the recording's build (build.json).
  const inputs = await menuInputs(dir);
  // --alt-env: other values for the environment inputs the recording does not
  // contain (menu-inputs.js `unobserved`); every dump must stay the same.
  if (alt) for (const s of Object.values(inputs.segments)) if (s.unobserved) {
    s.alloc = s.alloc.map((p) => (p + 0x8000000 + 0x1230) >>> 0);
  }
  return inputs;
}

const disc = new Disc(new Uint8Array(await readFile(imagePath)));
const exe = new Uint8Array(await readFile(exePath));
const data = await loadGameData({ exe, disc, root: rootPath });
if (build.id !== "base") console.log(`build ${build.id}: ${exePath}, ${rootPath}`);

// Runs one recorded session; returns { exact, differing, firstDev, syncs, passes, end }.
async function run(label, dir, { startSeq = null, start = null, drop = null, stopAtFirst = false, alt = altEnv } = {}) {
  const rec = new RecordedSession(dir, { startSeq, drop, inputs: await inputsFor(dir, alt) });
  const stats = new Map();
  let firstDev = null, flow = null, skipped = 0;
  const adhoc = [];
  const onSync = (name, m, game) => {
    let want;
    try { want = rec.advance(name); } catch (e) { flow ??= e.message; throw e; }
    if (!want) { skipped++; return; }
    try { check(name, m, game, want); } finally {
      // --poke-seq: declared test-input pokes made while parked at a stop (after its dump was taken)
      for (const p of seqPokes) if (p.seq === want.seq) p.bytes.forEach((v, i) => m.setU8(Number(p.address) + i, v));
    }
  };
  const check = (name, m, game, want) => {
    const s = stats.get(name) ?? { exact: 0, differing: 0, flow: 0 };
    stats.set(name, s);
    // 0x1EB8D7: EAX = the state the dispatcher switches on (MOV EAX,[ESP+4] at 0x1EB8CF)
    if (name === "mainMenuFrame" && game.headState !== undefined && (want.eax >>> 0) !== game.headState) {
      flow ??= `${want.seq}.mainMenuFrame: dispatcher state ${game.headState}, recorded EAX ${want.eax}`;
      throw new Error(`control flow: ${flow}`);
    }
    // Unlabelled dumps between this stop and the next one: informational diff at this stop.
    const nxt = rec.stops[rec.pos + 1];
    for (const r of rec.adhoc) if (r.seq > want.seq && (!nxt || r.seq < nxt.seq)) {
      const d = diff(m, rec.dump(r), false);
      adhoc.push(`${r.seq}.${r.name} vs JS at ${want.seq}.${name}: ${d.length ? describe(d, m, rec.dump(r)) : "0 bytes"}`);
    }
    if (!want.file) { s.flow++; return; }
    const d = diff(m, rec.dump(want), name === "boot");
    if (d.length) { s.differing++; firstDev ??= `${want.seq}.${name}: ${describe(d, m, rec.dump(want))}`; }
    else s.exact++;
    if (verbose || want.name === "enterScreen" && rec.free) console.log(`  ${want.seq}.${name}: ${d.length} differing${d.length ? ` (${describe(d, m, rec.dump(want))})` : ""}`);
    if (d.length && stopAtFirst) throw new Error("first deviation");
  };
  const row0 = rec.stops[rec.pos];
  // --from-seq: the runtime phase that follows the dumped stop
  if (start === "auto") {
    if (row0.name === "enterScreen") start = { phase: "enter", state: null };
    else if (row0.name === "pass0") start = { phase: "pass", loop: row0.ebx }; // EBX = loop counter at 0x1C428E (tools/replay-pass.js)
    else if (row0.name === "missionExit") start = { phase: "missionExit" };
    else if (row0.name === "frontendExit") start = { phase: "loading" }; // 0x1C4221 -> brackets, mission start
    else throw new Error(`--from-seq: no runtime phase starts at a ${row0.name} stop`);
  }
  // { pass: { dump, poke } }: a parked pass state from another trace (the
  // recording's first stop is the pass after it), plus test-input pokes.
  if (start?.pass) {
    const bytes = new Uint8Array(readFileSync(start.pass.dump));
    if (start.pass.poke) for (const p of JSON.parse(readFileSync(start.pass.poke, "utf8")).poke)
      p.bytes.forEach((v, i) => { bytes[Number(p.address) + i - DATA_ADDRESS] = v; });
    // EBX of the parked pass: the next stop's EBX - 1 (0x1C4306 increments, saturating at 3; a next EBX
    // of 3 means 2 or 3 before, taken as 3: the parked passes of win1 are far into their mission).
    const nextEbx = rec.stops[0].ebx;
    start = { phase: "pass", loop: nextEbx < 3 ? nextEbx - 1 : 3, machine: new Machine(bytes, { build }) };
  }
  const startOpt = start ? { machine: start.machine ?? new Machine(rec.dump(row0), { build }), ...start } : null;
  if (startOpt && startOpt.phase === "enter" && startOpt.state === null) startOpt.state = rec.u32(rec.dump(row0), row0.esp + 4); // [ESP+4] at 0x1EBF20
  const game = new Game({ ...data, env: rec.env, input: rec.input, onSync, start: startOpt });
  // In-pass reads of the ISR-owned 72 Hz counter [0x214B08] (mission won 0x1C4560 / lost 0x1C4513 copy
  // it to [0x21037C]): environment input, taken from the next recorded dump that holds the copy.
  game.ctx.tickAt = (site) => {
    if (site !== 0x1c4513 && site !== 0x1c4560) return undefined;
    for (let k = rec.pos + 1; k < rec.stops.length; k++) {
      const row = rec.stops[k];
      if (!row.file) continue;
      return rec.u32(rec.dump(row), build.g.x21037c);
    }
    return undefined;
  };
  let end = null;
  for (;;) {
    try { if (game.step()?.quit) { end = "QUIT the front end returned quit (0x1C4221 AL = 1; main shutdown not modelled)"; break; } } catch (e) {
      if (e instanceof EndOfInput) end = e.message;
      else end = (asUnported(e) ? "UNPORTED " : "STOPPED ") + e.message;
      break;
    }
  }
  // --saves-dir <dir>: compare every save slot the port wrote with the original's file NN.GAM there.
  let savesOk = true;
  if (savesDir) {
    for (const [slot, bytes] of game.ctx.saves.map ?? []) {
      const f = `${savesDir}/${String(slot).padStart(2, "0")}.GAM`;
      if (!existsSync(f)) { console.log(`   save slot ${slot}: no original file ${f}`); savesOk = false; continue; }
      const orig = new Uint8Array(readFileSync(f));
      let d = orig.length === bytes.length ? 0 : -1;
      if (d === 0) for (let i = 0; i < orig.length; i++) if (orig[i] !== bytes[i]) d++;
      console.log(`   save slot ${slot}: ${d === 0 ? "identical to" : d < 0 ? `length ${bytes.length} vs ${orig.length} of` : `${d} bytes differ from`} the original's ${f}`);
      if (d !== 0) savesOk = false;
    }
  }
  const complete = rec.pos === rec.stops.length - 1; // every stop of the recording reached
  if (game.unusedStatuses) end += `; ${game.unusedStatuses} recorded sound statuses never read`;
  const sum = (k) => [...stats.values()].reduce((n, s) => n + s[k], 0);
  const exact = sum("exact"), differing = sum("differing"), flowOnly = sum("flow");
  console.log(`== ${label}: ${exact + differing} dumped stops compared, ${exact} exact, ${differing} differing${flowOnly ? `; ${flowOnly} undumped stops flow-checked` : ""}; mission passes run ${game.passes}; end: ${end}`);
  console.log(`   per stop: ${[...stats].map(([n, s]) => `${n} ${s.exact}${s.differing ? `/${s.differing} DIFF` : ""}${s.flow ? ` (+${s.flow} flow)` : ""}`).join(", ")}${skipped ? `; ${skipped} runtime syncs at labels this recording has not armed` : ""}`);
  console.log(`   reached stop ${rec.pos + 1}/${rec.stops.length}${rec.stops[rec.pos] ? ` (${rec.stops[rec.pos].seq}.${rec.stops[rec.pos].name})` : ""}`);
  for (const a of adhoc) console.log(`   unlabelled dump (informational) ${a}`);
  if (firstDev) console.log(`   first deviation: ${firstDev}`);
  // A recording that ends with the quit (menu8: MAIN exited to DOS after 0x1C4221) ends the run at
  // the runtime's quit phase with every stop reached; any other end must be the end of the recorded input.
  const quitEnd = rec.stops.at(-1)?.name === "frontendExit" && /^QUIT /.test(end ?? "");
  return { exact, differing, firstDev, end, passes: game.passes, flow, ok: savesOk && !differing && !flow && complete && !game.unusedStatuses && (quitEnd || /end of recorded input \(/.test(end ?? "")) };
}

let failures = 0;
const traces = onlyTrace ? [onlyTrace] : ["game/traces/menu2"];
for (const dir of traces) {
  const drop = dropArg === null ? null : Number(dropArg);
  const from = fromDumpArg ? { start: { pass: { dump: fromDumpArg, poke: pokeArg } } } : fromSeqArg ? { startSeq: Number(fromSeqArg), start: "auto" } : {};
  const r = await run(`${dir} from ${fromDumpArg ? `${fromDumpArg}${pokeArg ? ` + ${pokeArg}` : ""}` : fromSeqArg ?? "boot"}${drop === null ? "" : ` with row ${drop} dropped (control)`}`, dir,
    { ...from, drop, stopAtFirst: mustDiffer });
  if (drop !== null || mustDiffer ? !r.differing && !r.flow : !r.ok) failures++;
}
if (!onlyTrace) {
  if (!noControl) {
    // Negative control: drop one recorded mouse move on the world map (cursor position is state).
    const r = await run("control: menu2 with mouse row 161 dropped (must differ)", "game/traces/menu2", { drop: 161, stopAtFirst: true });
    if (!r.differing) { console.log("   CONTROL FAILED: no difference detected"); failures++; }
  }
  // menu3: mission exit (ESC abort) -> debrief -> map -> brief -> team -> mission 1 again.
  const m3a = await run("game/traces/menu3 from 1.missionExit", "game/traces/menu3", { startSeq: 1, start: { phase: "missionExit" } });
  if (!m3a.ok) failures++;
  const m3b = await run("game/traces/menu3 from 6.enterScreen (debrief entry, state 8)", "game/traces/menu3", { startSeq: 6, start: { phase: "enter", state: 8 } });
  if (!m3b.ok) failures++;
  // menu7: boot -> main menu (per iteration, loop-head stops) -> F2 -> map ->
  // brief -> team (EQUIP buy, MODS buy) -> research (category, start) -> team
  // ACCEPT -> mission start -> pass 0. No frame dumps: the map-entry nmalloc
  // results are not in the recording (menu-inputs.js `unobserved`), so it also
  // runs with other values for them (must stay exact), and a dropped
  // EQUIP PURCHASE press must differ.
  const m7 = await run("game/traces/menu7 from boot", "game/traces/menu7");
  if (!m7.ok) failures++;
  const m7alt = await run("game/traces/menu7 from boot, unobserved map-entry pointers changed (must stay exact)", "game/traces/menu7", { alt: true });
  if (!m7alt.ok) failures++;
  if (!noControl) {
    const r = await run("control: menu7 with the EQUIP PURCHASE press (row 607) dropped (must differ)", "game/traces/menu7", { drop: 607, stopAtFirst: true });
    if (!r.differing) { console.log("   CONTROL FAILED: no difference detected"); failures++; }
  }
  // win1: mission WON. Continues m7-combat (parked at 0x1C428E after pass 299)
  // with the objective done flag poked (win1/poke.json, test input): the won
  // pass 0x1C4540, the passes to SPACE, the 0x1C4E28 release wait, mission
  // exit, exit tail, persist, campaign (recording ends there).
  const win = { pass: { dump: "game/traces/m7-combat/pass0299.mem", poke: "game/traces/win1/poke.json" } };
  const w1 = await run("game/traces/win1 from m7-combat pass 299 + poke", "game/traces/win1", { start: win });
  if (!w1.ok) failures++;
  if (!noControl) {
    const r = await run("control: win1 without the poke (must differ)", "game/traces/win1", { start: { pass: { dump: win.pass.dump } }, stopAtFirst: true });
    if (!r.differing) { console.log("   CONTROL FAILED: no difference detected"); failures++; }
  }
  // win1b: the same session after win1's campaign stop: debrief entry (won
  // mission), 3349 debrief loop iterations, ACCEPT -> 0x1EBF20(2) -> map frames
  // (map-entry environment after the last dump: unobserved placeholders).
  const w1b = await run("game/traces/win1b from 5.enterScreen (debrief entry, won)", "game/traces/win1b", { startSeq: 5, start: "auto" });
  if (!w1b.ok) failures++;
  if (!noControl) {
    const r = await run("control: win1b with the ACCEPT press (row 3358) dropped (must differ or break the flow)", "game/traces/win1b", { startSeq: 5, start: "auto", drop: 3358, stopAtFirst: true });
    if (!r.differing && !r.flow) { console.log("   CONTROL FAILED: no difference detected"); failures++; }
  }
  // menu8: win1b's map -> MENU -> main menu -> F3 load/save (empty save dir:
  // failed opens set errno/_doserrno) -> slot 0 -> LOAD -> main menu -> F5 quit
  // -> 0x1C4221 (MAIN then exits to DOS; the run ends at the unported 0x1C4223).
  const m8 = await run("game/traces/menu8 from 22.enterScreen (main menu)", "game/traces/menu8", { startSeq: 22, start: "auto" });
  if (!m8.ok) failures++;
  if (!noControl) {
    const r = await run("control: menu8 with the LOAD press (row 1274) dropped (must differ or break the flow)", "game/traces/menu8", { startSeq: 22, start: "auto", drop: 1274, stopAtFirst: true });
    if (!r.differing && !r.flow) { console.log("   CONTROL FAILED: no difference detected"); failures++; }
  }
}
console.log(failures ? `FAILED (${failures})` : "all runs exact");
process.exit(failures ? 1 : 0);
