// [WF] DRAFT (subagent): whole-game runtime. Runs the original control flow
// from main 0x1DB4D0 through 0x1C4210 with the integrated src/ modules only:
//
//   0x1DB4D0 main            bootState                      (sync "boot", 0x1DB9CD)
//   0x1C4210 -> 0x1D78B0     enterGame + newGame            (sync "newgame", 0x1C4217)
//   loop 0x1C421C 0x1EB630   front end: title (case 3)      (sync "enterScreen", 0x1EBF20)
//                            main menu (state 0), configure (1), load/save (3),
//                            restart (5), map (2), brief (9), team (7, all modes),
//                            research (11), debrief (8) via the 0x1EBF20 dispatcher
//                            (drafts/integrate2: menus.js, team.js, research.js)
//        0x1C4221            AL != 0 -> quit: phase "quit"   (sync "frontendExit")
//        0x1C4229 0x1D77E0, 0x1C422E 0x1D9720                (syncs "bracketA/B/C")
//        0x1C4233 / 0x1C430C [0x214B2C] & 1 and 0x1C4244 F10 [0x2122F8] -> exit
//        pass 0 head: order 1 -> 0x1D92EB (sync "missionStart"), 0x1D9362
//                     (sync "setupDone"), missionStart -> 0x1C428E (sync "pass0")
//        passes: tail 0x1C428E..0x1C4301, EBX++, loop test, head 0x1C4244..0x1C4288
//        0x1C4319 missionExitTail, 0x1C432C exitToPersist, 0x1D8700, 0x1EBFB0 +
//        front-end re-entry (syncs "missionExit", "exitTail", "persist",
//        "campaign", "enterScreen"), debrief 0x1CD020 (sync "debrief")
//        F10 held: 0x1C4333 (mission exit) -> 0x1C421C dispatcher prologue again,
//        0x1C4369 (after the outcome) -> 0x1C4210 returns (phase "quit")
//        quit: main's shutdown 0x1DB9D2.. (timers, frees, video mode, exit to
//        DOS) is not modelled; the runtime stops in phase "quit" and every
//        later step() returns { quit: true }
// Sync names are the stop names of tools/oracle-menu.js, so a recording can be
// compared stop by stop (tools/check-runtime.js). The free-running screens
// sync at their loop heads, which oracle-menu records since menu5:
// "mainMenuFrame" 0x1EB8D7 is the dispatcher loop head (CALL 0x1EBE20 before
// the switch, EAX = state), passed once per main-menu iteration AND once on
// the way into every other screen after its 0x1EBF20 entry (syncHead, via the
// `head` hook of menus.js enterState/enterAfterPrologue, screens.js
// enterScreen, exit.js debriefEntry); "configureFrame" 0x1CB7D9,
// "loadSaveFrame" 0x1DAFD8, "debriefFrame" 0x1CD7D0; "researchFrame" is the
// research pacer call 0x1E9D5A (drafts/team2 NOTES). Older recordings do not
// have these labels; check-runtime skips syncs at labels a recording lacks.
//
// Recorded input marked `final` (recordings without the loop-head stops)
// keeps the [PROVEN] atomic paths (screens.js mainMenuSegment, exit.js
// debrief). Live input and recordings with loop heads run the main menu,
// configure and load/save per original iteration (menus.js, [WF]; main menu
// and configure replayed exact against menu5); a recorded iteration's `late`
// events (arrived after its decision) are applied after the body, before the
// next stop. The number and order of input/env requests on the final paths is unchanged.
//
// One Game.step() = one original iteration: a title FLIC frame, a
// free-running main-menu/debrief/title-wait iteration, one pacer frame of
// map/brief/team, a mission pass, or a non-interactive stretch (loads,
// brackets, mission start, mission exit). It returns how long the original
// waits before the next iteration, in the original's units (integers only):
//   { ticks72: n }    pacer 0x1CC840: wait until n ticks of the 72 Hz counter
//                     [0x214B80] have passed since the last pacer call (n = [0x209334];
//                     no wait when n < 3, MAIN 0x1CC8F2..0x1CC909)
//   { hundredths: n } FLIC player 0x1F0A82: wait until the DOS clock (INT 21h/2Ch,
//                     18.2 Hz resolution) advanced n hundredths ([0x20FE28])
//   { free: true }    free-running loop (no wait in the original)
//
// Environment (env provider) and inputs (input provider) are asked per
// segment, see providers.js and check.mjs. DOM-free and integer-only (the
// regexes of tests/engine.test.js hold for this file).
import { Machine, DATA_ADDRESS } from "../engine/sim/machine.js";
import { context, passTail, passHead as stepHead, passHeadPre, passHeadPost, nextLoop, loopContinues, pacerAtSync } from "../engine/sim/step.js";
import { mouseEvent } from "../engine/sim/input.js";
import { run1CC840 } from "../engine/sim/pacer.js";
import { run1C4610 } from "../engine/sim/objectives.js";
import { run1D12F0 } from "../engine/sim/refresh.js";
import { run1D2430, run200166 } from "../engine/sim/scroll.js";
import { drawWorld } from "../engine/sim/sprites.js";
import { run1E1110 } from "../engine/sim/panel.js";
import { cursorPick } from "../engine/sim/cursor.js";
import { run1E08B0, run1EC920 } from "../engine/sim/passhead.js";
import { run1D9590, run1C9B40, order1D9A40 } from "../engine/sim/orders.js";
import { missionStart, missionStartNet } from "../engine/sim/missionstart.js";
import { mainImage } from "../engine/exe.js";
import { loadAssets } from "../engine/assets.js";
import { bootState, enterGame } from "../engine/frontend/boot.js";
import { newGame } from "../engine/frontend/newgame.js";
import { title, keyEvent } from "../engine/frontend/title.js";
import * as S from "../engine/frontend/screens.js";
import { run1D77E0, run1D9720, netSetup1DBA99, records1E0530 } from "../engine/frontend/brackets.js";
import { run1D92EB } from "../engine/frontend/startload.js";
import * as X from "../engine/frontend/exit.js";
import * as R from "../engine/render/menu.js";
import { render as renderWorld, paletteFile } from "../engine/render/world.js";
import * as M from "../engine/frontend/menus.js";
import { teamAccept } from "../engine/frontend/team.js";
import * as V from "../engine/render/menus.js";
import * as RT from "../engine/render/team.js";
import * as Panel from "../engine/render/panel.js";
import { Flic } from "../decoders/flic.js";
import { gate, at } from "../engine/frontend/verdicts.js";
import { decompressRnc } from "../vendor/rnc.js";

// ------------------------------------------------------------ errors
// src/ has several Unported classes (screens, brackets, startload,
// missionstart, pacer, ...); they all carry a numeric .address and the
// message "unported path at MAIN 0x...". The runtime rethrows them as this one.
export class Unported extends Error {
  constructor(address, message, cause = null) {
    super(message);
    this.name = "Unported";
    this.address = address;
    this.cause = cause;
  }
}
export const asUnported = (e) =>
  e instanceof Unported ? e
    : e && typeof e.address === "number" && /unported path/.test(e.message ?? "") ? new Unported(e.address, e.message, e) : null;
// Thrown by recorded providers when the recording has no more segments.
export class EndOfInput extends Error { constructor(what) { super(`end of recorded input (${what})`); this.name = "EndOfInput"; } }

const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const cstring = (m, a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; };
const isPress = (e) => e.key !== undefined ? e.key < 0x80 : (e.mask & 2) !== 0;
const mouseOnly = (ev) => (ev ?? []).filter((e) => e.key === undefined);
const keysOnly = (ev) => (ev ?? []).filter((e) => e.key !== undefined);
// 6-bit DAC -> 8 bit as DOSBox shows it (tools/render-menu-check.js dac())
const dac = (colors) => {
  const p = new Uint8Array(768);
  for (let i = 0; i < 256; i++) for (let k = 0; k < 3; k++) p[3 * i + k] = Math.trunc(((colors[4 * i + k] & 63) * 255 + 31) / 63);
  return p;
};

// ------------------------------------------------------------ data
// Raw CD files as the game opens them ("data/hpal01.dat" -> packed bytes,
// ctx.files) and the decoded assets of the mission sim (src/engine/assets.js).
export async function loadGameData({ exe, disc, root = "SYNDICAT/DATA" }) {
  const files = new Map();
  const prefix = root.replace(/\/DATA$/, ""); // SYNDICAT or SB16/SYNDICAT: the game directory holding DATA/
  for (const path of disc.files.keys()) {
    const mm = path.match(new RegExp(`^${prefix}/(DATA/[^/]+)$`));
    if (mm) files.set(mm[1].toLowerCase(), await disc.raw(path));
  }
  const assets = await loadAssets(disc, root, mainImage(exe)); // file names from the EXE's own table
  return { exe, files, assets };
}

// Mission pass split at the original's loop test: passTail/passHead/nextLoop/
// loopContinues from step.js. 0x1D95B0 (network orders) is not ported.
export { passTail, nextLoop, loopContinues };
export function passHead(machine, ctx, { loop, ail } = {}) {
  const site = at(machine, 0x1c4263, 0x1c5ab3); // [WF] DD 0x1C5AB3 aligned with base 0x1C4263
  stepHead(machine, ctx, { loop, ail, unported: () => { throw new Unported(site, `unported path at MAIN 0x${site.toString(16).toUpperCase()} (0x1D95B0 network orders)`); } });
}

// ------------------------------------------------------------ the game
const SCREEN = { 2: "map", 9: "brief", 7: "team", 11: "research" };
const FRAME_SYNC = { map: "mapFrame", brief: "briefFrame", team: "teamFrame", research: "researchFrame" };
const EXIT_FLIC = { map: "data/mmapout.dat", brief: "data/mbrieout.dat", team: "data/mselout.dat", research: "data/mresout.dat" };
// Front-end session state that must roll back with the machine (recover mode):
// stack locals of the screens, the BIOS type-ahead model, loader counters.
const SESSION_KEYS = ["alloc", "heapCall", "brief", "team", "research", "configure", "loadSave", "debrief", "bios", "shift"];

export class Game {
  // exe: MAIN.EXE bytes; files: Map of raw CD files ("data/x.dat");
  // assets: loadAssets(disc). env/input/audio: providers (providers.js,
  // check.mjs). options.render: build display frames (browser); options.recover:
  // on Unported, restore the state before the iteration, drop its input and
  // go on (browser); otherwise the Unported is thrown and the game stops.
  // options.onSync(name, machine): called at every original stop (check.mjs).
  // options.start: { machine, phase, state, loop } to start from a dump.
  // options.saves: save-file provider for c:/synd/save/NN.gam ({ read(slot),
  // write(slot, bytes) }, menus.js); default in-memory (src/game/saves.js has
  // the IndexedDB one for the browser).
  // options.net: American Revolt network transport (src/game/net/hub.js interface; null: single player).
  constructor({ exe, files, assets, env, input, audio = null, render = false, recover = false, onSync = null, start = null, saves = null, net = null }) {
    this.net = net;
    this.exeBytes = exe;
    this.image = mainImage(exe);
    this.build = this.image.build; // base or dd (src/engine/builds.js); front-end routines are gated per build (verdicts.js)
    this.files = files;
    this.assets = assets;
    this.env = env;
    this.input = input;
    this.audio = audio ?? {};
    this.render = render;
    this.recover = recover;
    this.onSync = onSync;
    this.ctx = { ...context(this.image, assets), files, frontend: { env: {}, session: { heap: new Map() } } };
    this.ctx.ail = this.audioHooks(null);
    this.ctx.outsideMain = (a) => this.env.outsideMain?.(a);
    this.ctx.saves = saves ?? M.memorySaves();
    this.m = start?.machine ?? null;
    this.phase = start?.phase ?? "boot";
    this.state = start?.state ?? null;
    this.loop = start?.loop ?? 0;
    this.screen = null; // "map" | "brief" | "team" | "research" while in a pacer screen
    this.entry = "prologue"; // how the next 0x1EBF20(0) is reached: "prologue" (0x1EB88E, no tail) or "dispatch" (0x1EBC30)
    this.menuEntered = false; // live main menu: 0x1EBF20(0) already run (enterState / restart)
    this.dayFills = null; // world map: takeover list of this frame's day rollover (drawing)
    this.front = null; // presentation of the free-running screens: { bg, pal }
    this.frameNo = 0;
    this.pending = []; // live events not consumed yet (accumulating loops)
    this.missionStarts = 0;
    this.unusedStatuses = 0;
    this.taken = 0; // input events handed to the runtime (recover mode: did an iteration consume input?)
    this.lastUnported = null;
    this.passes = 0;
    this.syncLog = [];
    this.unported = []; // recovered Unported (recover mode)
    this.stopped = null;
    this.decodedCache = new Map();
    this.flicQueue = []; // presentation: FLIC frames still to show
    this.v13 = { px: new Uint8Array(R.SIZE), pal: new Uint8Array(768), addr: 0 };
    this.v12 = null;
    this.bg13 = null;
  }

  // ---------------------------------------------------------- providers
  audioHooks(statuses, seqs = null) {
    const a = this.audio;
    const noop = () => {};
    const hooks = { setSampleAddress: noop, startSample: noop, playSample: noop, registerSample: noop, registerSamples: noop,
      releaseSamples: noop, startSequence: noop, stopSequence: noop, dosFree: noop, ...a };
    hooks.sampleStatus = (handle) => {
      if (statuses) {
        if (!statuses.length) throw new EndOfInput("no recorded sound status for this pass");
        return statuses.shift();
      }
      if (a.sampleStatus) return a.sampleStatus(handle) | 0;
      return 3; // idle driver ("sample done"), as src/game/main.js
    };
    // drafts/ai2: music sequence status (0x1EFA5C, mission-end songs in 0x1C4040).
    // Recorded (input "seq") when given, else the audio provider's, else 0 (no song
    // playing: the mission ends on the pass after the end flag, as with no music driver).
    hooks.sequenceStatus = (song) => {
      if (seqs) {
        if (!seqs.length) throw new EndOfInput("no recorded sequence status for this pass");
        return seqs.shift();
      }
      if (a.sequenceStatus) return a.sequenceStatus(song) | 0;
      return 0;
    };
    return hooks;
  }
  envFor(kind, info = {}) { return this.env.segment?.(kind, this, info) ?? {}; }
  take(kind, info = {}) {
    const r = this.input.segment?.(kind, this, info) ?? { events: [] };
    this.taken += (r.events?.length ?? 0) + (r.late?.length ?? 0);
    return r;
  }
  setFrontEnv(env) {
    const f = this.ctx.frontend;
    f.env = { ...env };
    // Quit exit 0x1EBC66 (menus.js frontEndExit) frees the same two front-end tables as the team
    // ACCEPT exit; when the segment's environment has no heap words for it, the ACCEPT exit's
    // (env "accept") are used. [WF] environment model: the process ends right after, nothing reads them.
    if (!env.heapGlobals) f.env.exitHeap = () => this.envFor("accept").heapGlobals;
    if (env.alloc) f.session.alloc = 0; // screens.js load1CEC20 indexes env.alloc with a session counter that is never reset
  }
  sync(name) {
    this.syncLog.push(name);
    if (this.onSync) this.onSync(name, this.m, this);
  }
  // Dispatcher loop head 0x1EB8D7 (CALL 0x1EBE20 before the switch on the
  // state, EAX = state): oracle-menu's "mainMenuFrame" stop, passed in every
  // state, once per main-menu iteration and once on the way into any screen.
  syncHead(state) {
    this.headState = state;
    this.sync("mainMenuFrame");
    this.headState = undefined;
  }
  get heads() { return { head: (s) => this.syncHead(s) }; }
  // Recorded per-iteration input: events that arrived after the iteration's
  // decision (providers: `late`), applied before the next stop.
  applyLate(inp) { for (const e of inp.late ?? []) M.applyEvent(this.m, this.ctx, e); }
  file(name) {
    const key = name.toLowerCase();
    if (!this.decodedCache.has(key)) {
      const raw = this.files.get(key);
      if (!raw) throw new Error(`file ${name} not on the disc`);
      this.decodedCache.set(key, decompressRnc(raw));
    }
    return this.decodedCache.get(key);
  }

  // ---------------------------------------------------------- driver
  step() {
    if (this.stopped) return { stopped: this.stopped };
    if (this.flicQueue.length) return this.flicStep();
    const snap = this.recover && this.m ? this.snapshot() : null;
    const takenBefore = this.taken, pendingBefore = this.pending.length;
    try {
      const r = this.advance();
      this.lastUnported = null;
      return r;
    } catch (e) {
      const u = asUnported(e);
      // Roll back only when the failed iteration consumed input (the input
      // led into the unported path); a path reached from game state alone,
      // or the same address again right away, stops the game.
      const consumed = this.taken > takenBefore || pendingBefore > 0;
      if (u && snap && consumed && this.lastUnported !== u.address) {
        this.lastUnported = u.address;
        this.restore(snap);
        this.unported.push({ phase: this.phase, screen: this.screen, error: u });
        this.pending = [];
        return { free: true, unported: u };
      }
      this.stopped = u ?? e;
      throw u ?? e;
    }
  }
  snapshot() {
    const s = this.ctx.frontend.session;
    return { bytes: Uint8Array.from(this.m.bytes), phase: this.phase, state: this.state, screen: this.screen, loop: this.loop,
      entry: this.entry, menuEntered: this.menuEntered, frameNo: this.frameNo,
      session: Object.fromEntries(SESSION_KEYS.map((k) => [k, structuredClone(s[k])])) };
  }
  restore(s) {
    this.m.bytes.set(s.bytes);
    Object.assign(this, { phase: s.phase, state: s.state, screen: s.screen, loop: s.loop, entry: s.entry, menuEntered: s.menuEntered, frameNo: s.frameNo });
    Object.assign(this.ctx.frontend.session, s.session);
  }
  pacerWait() {
    const n = u32(this.m, this.m.g.x209334);
    return { ticks72: n < 3 ? 0 : n }; // MAIN 0x1CC8F2..0x1CC909
  }

  advance() {
    switch (this.phase) {
      case "boot": return this.bootStep();
      case "newgame": return this.newGameStep();
      case "title": return this.titleStep();
      case "enter": return this.enterStep();
      case "mainMenu": return this.mainMenuStep();
      case "configure": return this.configureStep();
      case "loadSave": return this.loadSaveStep();
      case "multi": return this.multiStep();
      case "netLogin": return this.netLoginStep();
      case "netRecords": return this.netRecordsStep();
      case "netPass0": return this.netPass0Step();
      case "netPass": return this.netPassStep();
      case "frame": return this.frameStep();
      case "loading": return this.loadingStep();
      case "pass": return this.passStep();
      case "missionExit": return this.exitStep();
      case "debrief": return this.debriefStep();
      case "quit": return { quit: true };
      default: throw new Error(`runtime phase ${this.phase}`);
    }
  }

  // main 0x1DB4D0 up to the 0x1C4210 call (0x1DB9CD).
  bootStep() {
    gate(this.build, 0x1db4d0); // before the (base-layout) boot environment is asked for
    const b = this.env.boot(this);
    this.bootRegs = b.regs;
    this.m = bootState(this.exeBytes, { files: this.files }, b.inputs);
    this.sync("boot");
    this.phase = "newgame";
    return { free: true };
  }
  // 0x1DB9CD CALL 0x1C4210 .. 0x1C4217 (new-game init 0x1D78B0).
  newGameStep() {
    gate(this.build, 0x1d78b0);
    const inp = this.take("newgame");
    this.pending.push(...(inp.events ?? []));
    enterGame(this.m, { regs: this.bootRegs });
    newGame(this.m, this.ctx);
    this.sync("newgame");
    this.phase = "title";
    this.titleRun = { shown: 0, frames: null, raw: [] };
    return { free: true };
  }

  // 0x1C4217 .. 0x1EBF20(0): prologue loads, title FLIC (skippable), wait
  // loop, mscrenup. title() is atomic; the runtime shows the FLIC frame by
  // frame and calls it once the skip frame / wait-loop end is known.
  titleStep() {
    gate(this.build, 0x1eb630);
    const t = this.titleRun;
    const flic = this.file("data/mtitle.dat");
    t.frames ??= flic[6] | (flic[7] << 8);
    const env = this.envFor("title");
    const inp = this.take("title", { frame: t.shown });
    if (inp.final) return this.titleCommit(env, inp.events ?? [], inp.titleSkipFrame ?? null);
    for (const e of [...this.pending.splice(0), ...(inp.events ?? [])]) t.raw.push({ e, at: t.shown });
    const press = t.raw.findIndex((r) => isPress(r.e) || r.e.key !== undefined);
    if (press >= 0 && t.raw[press].at < t.frames) {
      // skip check of frame k = the frame shown when the event was taken (check 0x1F06C2 runs after the frame's wait)
      const k = t.raw[press].at < 1 ? 1 : t.raw[press].at;
      const ev = t.raw.map((r, i) => ({ ...r.e, phase: i <= press ? "title" : "wait" }));
      return this.titleCommit(env, ev, k);
    }
    if (t.shown < t.frames) {
      t.shown++;
      if (this.render) this.showFlicFrame("data/mtitle.dat", t.shown - 1);
      return { hundredths: 0xf }; // [0x20FE28] = 0xF, MAIN 0x1EB799
    }
    // wait loop 0x1EB7BE..0x1EB7E0: left latch, left held, or a key down
    if (press >= 0 || this.m.u8(this.m.g.x214b71) !== 0) return this.titleCommit(env, t.raw.map((r) => ({ ...r.e, phase: "wait" })), null);
    return { free: true };
  }
  titleCommit(env, events, skip) {
    this.setFrontEnv(env);
    const state = title(this.m, this.ctx, events, { titleSkipFrame: skip });
    this.sync("enterScreen");
    this.titleRun = null;
    this.state = state;
    this.phase = "enter";
    this.entry = "prologue";
    this.queueFlic("data/mscrenup.dat", 5);
    return { free: true };
  }

  // 0x1EBF20(state) entry: state 0 is the free-running main menu (its entry
  // FLIC runs inside mainMenuSegment / the first live mainMenuStep), 8 the
  // debrief, 1/3/5 configure, load/save, restart (menus.js enterState),
  // 2/9/7/11 pacer screens.
  enterStep() {
    const s = this.state;
    // [WF] per build (verdicts.js): the dispatcher's main-menu loop for states 0/1/3/5, else the entered screen
    gate(this.build, s === 8 ? 0x1cd020 : ({ 2: 0x1dbe30, 9: 0x1c4e90, 7: 0x1d3bf0, 11: 0x1e8b00 })[s] ?? 0x1eb8d7);
    if (s === 0) { this.phase = "mainMenu"; this.menuEntered = false; this.queueFlic(this.entryFlic(0), 5); return { free: true }; }
    if (s === 1 || s === 3 || s === 5) { // [WF] menus.js enterState (drafts/menus2), UNVERIFIED
      const env = this.envFor("enter", { state: s });
      const inp = this.take("enter", { state: s });
      this.setFrontEnv({ dosHandle: env.dosHandle, ...env });
      const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
      const flic = this.entryFlic(s);
      const r = M.enterState(this.m, this.ctx, s, ev, this.heads); // keys go through menus.js applyEvent (ISR + BIOS model)
      this.entry = "dispatch";
      this.queueFlic(flic, 5);
      if (r.quit !== undefined) return this.quit();
      if (r.screen === "mainMenu") { // restart: 0x1D78B0, then state 0 without a FLIC (loop heads synced by the hook)
        this.phase = "mainMenu";
        this.menuEntered = true;
        if (this.render) { this.frontBackground(flic, 0); this.drawFront((S) => V.mainMenuFrame(S, this.front.bg, this.menuAssets(), this.m)); }
        return { free: true };
      }
      this.phase = r.screen; // "configure" | "loadSave"
      this.sync(r.screen === "configure" ? "configureFrame" : "loadSaveFrame");
      if (this.render) this.frontBackground(flic, s);
      return { free: true };
    }
    if (s === 8) {
      const env = this.envFor("debriefEntry");
      const inp = this.take("debriefEntry");
      this.setFrontEnv({ dosHandle: env.dosHandle, ...env });
      const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
      const de = X.debriefEntry(this.m, this.ctx, 8, ev, this.heads);
      if (de?.quit) { // F10 at the loop top 0x1EB8C7: head, case 6, tail, exit 0x1EBC66
        this.queueFlic(this.entryFlic(8), 5);
        const q = M.quitFromTop(this.m, this.ctx, this.heads);
        return this.quit(q.quit);
      }
      this.sync("debrief");
      this.queueFlic(this.entryFlic(8), 5);
      this.phase = "debrief";
      return { free: true };
    }
    if (s === 12) return this.multiEnter(); // DD network: the multiplayer map screen after team ACCEPT
    const screen = SCREEN[s];
    if (!screen) { const a = at(this.build, 0x1eb8eb, 0x1ee6f2); throw new Unported(a, `unported path at MAIN 0x${a.toString(16).toUpperCase()} (screen state ${s})`); }
    this.entry = "dispatch";
    const env = this.envFor("enter", { state: s });
    const inp = this.take("enter", { state: s });
    this.setFrontEnv(env);
    const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
    for (const e of keysOnly(ev)) keyEvent(this.m, e.key & 0xff);
    const es = S.enterScreen(this.m, this.ctx, s, mouseOnly(ev), this.heads);
    if (es?.quit) { // F10 at the loop top 0x1EB8C7 after the entry: head, case 6, tail, exit 0x1EBC66
      this.queueFlic(this.entryFlic(s), 5);
      const q = M.quitFromTop(this.m, this.ctx, this.heads);
      return this.quit(q.quit);
    }
    this.sync(FRAME_SYNC[screen]);
    this.screen = screen;
    this.frameNo = 0;
    this.phase = "frame";
    this.queueFlic(this.entryFlic(s), 5);
    if (this.render) this.screenBackground();
    return this.pacerWait();
  }

  // main menu, 0x1EBF20(0) .. next 0x1EBF20 (row click).
  // Recorded (final) input: the [PROVEN] atomic segment (screens.js
  // mainMenuSegment, states != 2 throw Unported there).
  // Live input: one original dispatcher iteration per step (menus.js, [WF],
  // UNVERIFIED): the 0x1EBF20(0) entry on the first step (0x1EB88E after the
  // prologue, else enterState), then mainMenuIteration (rows, F1..F5,
  // slot-name pre-read for state 3, quit).
  mainMenuStep() {
    gate(this.build, 0x1eb8d7);
    const env = this.envFor("mainMenu");
    const inp = this.take("mainMenu");
    if (inp.final) {
      const ev = inp.events ?? [];
      this.setFrontEnv({ dosHandle: env.dosHandle, ...env });
      for (const e of keysOnly(ev)) keyEvent(this.m, e.key & 0xff);
      const next = S.mainMenuSegment(this.m, this.ctx, mouseOnly(ev));
      this.sync("enterScreen");
      this.queueFlic(cstring(this.m, this.m.g.x207c7c), 5); // base data/moptout.dat, American Revolt data/multiout.dat ([STATIC] DD 0x20B460)
      this.state = next;
      this.phase = "enter";
      this.entry = "dispatch";
      return { free: true };
    }
    this.setFrontEnv({ dosHandle: env.dosHandle, ...env });
    const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
    if (!this.menuEntered) { // entry: all events arrived during the entry FLIC (applied after it)
      ev.push(...(inp.late ?? []));
      const r = this.entry === "prologue" ? M.enterAfterPrologue(this.m, this.ctx, 0, ev, this.heads) : M.enterState(this.m, this.ctx, 0, ev, this.heads);
      this.menuEntered = true;
      if (r.quit !== undefined) return this.quit();
      if (this.render) { this.frontBackground(this.entryFlic(0), 0); this.drawFront((S) => V.mainMenuFrame(S, this.front.bg, this.menuAssets(), this.m)); }
      return { free: true };
    }
    const r = M.mainMenuIteration(this.m, this.ctx, ev, this.heads);
    this.applyLate(inp); // also before the quit stop 0x1C4221 (events during the exit FLIC / LOGGING OUT)
    if (r === null) {
      this.syncHead(0);
      if (this.render) this.drawFront((S) => V.mainMenuFrame(S, this.front.bg, this.menuAssets(), this.m));
      return { free: true };
    }
    if (r.quit !== undefined) return this.quit();
    this.sync("enterScreen");
    this.queueFlic(cstring(this.m, this.m.g.x207c7c), 5); // 0x1EBA60 / 0x1EBB00; base moptout, DD multiout ([STATIC] DD 0x20B460)
    this.state = r.state;
    this.phase = "enter";
    this.entry = "dispatch";
    return { free: true };
  }
  // State 6 (QUIT / F10): 0x1EBC66..0x1EBE16 ran (menus.js frontEndExit, AL = 1):
  // 0x1C4221 TEST AL,AL; 0x1C4223 JNE 0x1C436F -> 0x1C4210 returns to main
  // 0x1DB9D2, whose shutdown (wait, timers, frees, video mode, exit to DOS)
  // ends the process: the runtime stops in phase "quit" (nothing follows).
  // [WF] MAIN 0x1C4221..0x1C4223 / DD 0x1C5A71..0x1C5A73
  quit(al = 1, sync = true) {
    if (sync) this.sync("frontendExit"); // 0x1C4221
    this.phase = "quit";
    this.screen = null;
    this.quitAL = al;
    return { quit: true };
  }

  // Configure company 0x1CB5F0 (state 1): one loop iteration per step.
  // [WF] menus.js (drafts/menus2), UNVERIFIED. Keys reach the ISR and, while
  // [0x214B7C] != 0, the BIOS type-ahead model (text fields).
  configureStep() {
    gate(this.build, 0x1cb5f0);
    const env = this.envFor("configure");
    const inp = this.take("configure");
    this.setFrontEnv({ dosHandle: env.dosHandle, ...env });
    const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
    const r = M.configureFrame(this.m, this.ctx, ev);
    if (r === null) {
      this.applyLate(inp);
      this.sync("configureFrame");
      const D = this.ctx.frontend.session.configure.draw;
      if (this.render) this.drawFront((S) => V.configureFrame(S, this.front.bg, this.menuAssets(), this.m, D));
      return { free: true };
    }
    const next = M.configureExit(this.m, this.ctx); // mconfout FLIC, cheats 0x1D7F40
    this.applyLate(inp);
    return this.frontExit("data/mconfout.dat", next);
  }
  // Load / save 0x1DAF20 (state 3). [WF] menus.js, UNVERIFIED. Files through ctx.saves.
  loadSaveStep() {
    gate(this.build, 0x1daf20);
    const env = this.envFor("loadSave");
    const inp = this.take("loadSave");
    this.setFrontEnv({ dosHandle: env.dosHandle, ...env });
    const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
    const r = M.loadSaveFrame(this.m, this.ctx, ev);
    if (r === null) {
      this.applyLate(inp);
      this.sync("loadSaveFrame");
      const D = this.ctx.frontend.session.loadSave.draw;
      if (this.render) this.drawFront((S) => V.loadSaveFrame(S, this.front.bg, this.menuAssets(), this.m, D));
      return { free: true };
    }
    const next = M.loadSaveExit(this.m, this.ctx); // mlosaout FLIC, cheats 0x1D7F40
    this.applyLate(inp);
    return this.frontExit("data/mlosaout.dat", next);
  }
  // DD multiplayer map screen 0x1E00B0 (state 12): the 0x1EEE10(12) entry through screens.js, then the
  // screen's own entry (menus.js multiEntry) up to its loop head.
  multiEnter() {
    const env = this.envFor("enter", { state: 12 });
    const inp = this.take("enter", { state: 12 });
    this.setFrontEnv(env);
    const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
    for (const e of keysOnly(ev)) keyEvent(this.m, e.key & 0xff);
    const es = S.enterScreen(this.m, this.ctx, 12, mouseOnly(ev), this.heads);
    if (es?.quit) { const q = M.quitFromTop(this.m, this.ctx, this.heads); return this.quit(q.quit); }
    this.queueFlic(this.entryFlic(12), 5);
    this.sync("multiScreen"); // 0x1E00B0
    M.multiEntry(this.m, this.ctx);
    this.sync("multiFrame"); // 0x1E02D2
    this.phase = "multi";
    if (this.render) { this.frontBackground(this.entryFlic(12), 12); this.drawFront((S) => V.multiFrame(S, this.front.bg, this.menuAssets(), this.m)); }
    return { free: true };
  }
  multiStep() {
    const env = this.envFor("multi");
    const inp = this.take("multi");
    this.setFrontEnv(env);
    const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
    const r = M.multiFrame(this.m, this.ctx, ev);
    if (r === null) {
      this.applyLate(inp);
      this.sync("multiFrame");
      if (this.render) this.drawFront((S) => V.multiFrame(S, this.front.bg, this.menuAssets(), this.m));
      return { free: true };
    }
    const next = M.multiExit(this.m, this.ctx); // "data/mmultout.dat"
    this.applyLate(inp);
    if (next !== 10) return this.frontExit("data/mmultout.dat", next); // MENU: dispatcher -> 0x1EEE10(0)
    this.queueFlic("data/mmultout.dat", 5);
    this.setFrontEnv(this.envFor("accept")); // the frees and heap state of the state-10 exit, as for team ACCEPT
    const quit = S.teamAcceptTail(this.m, this.ctx); // ACCEPT: the dispatcher's state-10 exit ("LOADING MULTIPLAYER")
    this.sync("frontendExit"); // 0x1C4221
    if (quit) { this.phase = "quit"; this.quitAL = quit; return { quit: true }; }
    this.phase = "loading";
    return { free: true };
  }
  // A free-running screen returned `next`; the dispatcher goes on to 0x1EBF20(next).
  frontExit(flic, next) {
    this.sync("enterScreen");
    this.queueFlic(flic, 5);
    this.state = next;
    this.phase = "enter";
    this.entry = "dispatch";
    return { free: true };
  }

  // One pacer iteration of map 0x1DBE8E / brief 0x1C50B5 / team 0x1D3D6E.
  frameStep() {
    const screen = this.screen;
    gate(this.build, { map: 0x1dbe30, brief: 0x1c4e90, team: 0x1d3bf0, research: 0x1e8b00 }[screen]);
    const env = this.envFor("frame", { screen });
    const inp = this.take("frame", { screen, frame: this.frameNo });
    this.setFrontEnv(env);
    const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
    for (const e of keysOnly(ev)) keyEvent(this.m, e.key & 0xff); // ISR stores (screens.js applyEvents takes mouse only)
    const fn = { map: S.mapFrame, brief: S.briefFrame, team: S.teamFrame, research: S.researchFrame }[screen];
    const out = {};
    const r = fn(this.m, this.ctx, mouseOnly(ev), { late: mouseOnly(inp.late), out });
    this.dayFills = out.dayFills ?? null;
    this.frameNo++;
    if (r === null) {
      this.sync(FRAME_SYNC[screen]);
      if (this.render) this.drawScreen();
      return this.pacerWait();
    }
    if (screen === "team" && r === "accept") { // 0x1D6010 (team MENU 0 / RESEARCH 11 return a state below)
      this.sync("acceptTick");
      const env2 = this.envFor("accept");
      const inp2 = this.take("accept");
      this.pending.push(...(inp2.events ?? []));
      this.setFrontEnv(env2);
      if (this.build.id === "dd" && this.m.u8(this.m.g.x214b75) !== 0) { // [STATIC] DD 0x1EEA0B..0x1EEA1C: 10 -> state 12
        teamAccept(this.m, this.ctx, { head: true }); // team locals cleared, team exit FLIC
        // input that arrived after ACCEPT reaches the ISRs during the exit FLIC, before 0x1EEE10(12)
        for (const e of this.pending.splice(0)) { if (e.key !== undefined) keyEvent(this.m, e.key & 0xff); else mouseEvent(this.m, e); }
        this.sync("enterScreen");
        this.queueFlic(EXIT_FLIC.team, 5);
        this.screen = null;
        this.state = 12;
        this.phase = "enter";
        this.entry = "dispatch";
        return { free: true };
      }
      const quit = teamAccept(this.m, this.ctx); // team.js: clears the team locals, then the [PROVEN] screens.js teamAccept
      this.sync("frontendExit"); // 0x1C4221
      this.queueFlic(EXIT_FLIC.team, 5);
      this.screen = null;
      if (quit) { this.phase = "quit"; this.quitAL = quit; return { quit: true }; } // AL != 0 at 0x1C4221 (sync above)
      this.phase = "loading";
      return { free: true };
    }
    const nx = S.screenExit(this.m, this.ctx, screen, r);
    if (nx === "quit") { // a screen returned 6: 0x1EBC2A (no 0x1EBF20), tail, loop top 0x1EB8B8 -> exit 0x1EBC66
      this.queueFlic(EXIT_FLIC[screen], 5);
      this.screen = null;
      const q = M.quitAfterReturn(this.m, this.ctx);
      return this.quit(q.quit);
    }
    this.sync("enterScreen");
    this.entry = "dispatch";
    this.queueFlic(EXIT_FLIC[screen], 5);
    this.screen = null;
    this.state = r;
    this.phase = "enter";
    return { free: true };
  }

  // 0x1C4221 .. first pass 0x1C428E: brackets, pass-0 head with the
  // mission-start order (level load, setup). Non-interactive.
  loadingStep() {
    const m = this.m, ctx = this.ctx;
    this.pending.push(...(this.take("bracketA").events ?? [])); // 0x1C4221 -> 0x1C4229: nothing
    this.sync("bracketA");
    const br = this.envFor("brackets");
    this.pending.push(...(this.take("bracketB").events ?? []));
    run1D77E0(m, { brackets: br }); // 0x1C4229
    this.sync("bracketB");
    this.pending.push(...(this.take("bracketC").events ?? []));
    if (this.build.id === "dd" && m.u8(m.g.x214b75) === 1) { this.phase = "netLogin"; return this.netLoginStep(); }
    run1D9720(m, { brackets: br }); // 0x1C422E
    this.sync("bracketC");
    return this.loadingRest(false, 0);
  }
  // ---- DD network game: the steps that wait for the peers (live transport) or read the recording.
  // netSource(kind): "login" { me, peers[8] }, "records" { [p]: bytes }, "slots" (key = mission counter)
  // { slots: { [p]: 25 bytes }, peers[8] }; null while the transport has not delivered it yet.
  netSource(kind, info = {}) {
    if (this.net) return this.net[kind]?.(info) ?? null;
    if (kind === "slots") { const e = this.envFor("netExchange", info); return e?.slots ? e : null; }
    this.netEnv ??= this.envFor("net");
    if (this.netEnv?.me === undefined) return null;
    return kind === "login" ? this.netEnv : this.netEnv.records;
  }
  netWait(what) {
    if (!this.net) { const a = { login: 0x1dba99, records: 0x1e0598, slots: 0x1dba02 }[what]; throw new Unported(a, `network game: ${what} not supplied (no transport, nothing recorded)`); }
    return { ticks72: 1 }; // poll again on the next tick
  }
  netLoginStep() {
    // The MULTI PLAYER screen's count ([0x20C8C2]) must equal the players the transport connected: with
    // more, the original's login waits forever for the missing sessions (0x1E07C2..0x1E0887); the host
    // says so instead of hanging.
    const want = this.m.i16(this.m.dg.d20c8c2), have = this.net?.n ?? this.net?.players?.();
    if (this.net && have != null && want !== have)
      throw new Error(`network game: MULTI PLAYER count ${want} but ${have} players connected (the original would wait for the missing players forever)`);
    const d = this.netSource("login");
    if (!d) return this.netWait("login");
    const mine = netSetup1DBA99(this.m, d); // login 0x1E05C0, me, 0x1DBAF0(me)
    this.net?.sendRecord?.(mine);
    this.phase = "netRecords";
    return this.netRecordsStep();
  }
  netRecordsStep() {
    const r = this.netSource("records");
    if (!r) return this.netWait("records");
    records1E0530(this.m, { records: r }); // 0x1E0530
    this.netEnv = null;
    this.sync("bracketC");
    this.netSendSlot();
    this.phase = "netPass0";
    return this.netPass0Step();
  }
  netSendSlot() { // my order slot as it stands at the exchange 0x1E04F0, keyed by the mission counter
    const m = this.m, O = m.build.order, me = m.i16(m.g.x214b46), a = m.g.x214604 + O.stride * me;
    this.net?.sendSlot?.(m.u16(m.g.x21813c), Uint8Array.from({ length: O.stride }, (_, i) => m.u8(a + i)));
  }
  netDD(x) {
    return {
      exchange: (mm) => {
        const O = mm.build.order;
        for (const [p, bytes] of Object.entries(x.slots)) mm.bytes.set(bytes, mm.offset(mm.g.x214604 + O.stride * Number(p), O.stride));
        for (let p = 0; p < 8; p++) mm.setU8(mm.dg.d21a7c8 + p, x.peers[p]);
      },
      isPeer: (p) => x.peers[p] === 1,
      desync: (p) => { throw new Unported(0x1dba4f, `network desync: slot ${p} record +0x13 differs (0x206DEC white flash)`); },
      leaveSelf: () => this.net?.leave?.(),
      dropPeer: (p) => this.net?.drop?.(p),
    };
  }
  netPass0Step() {
    const m = this.m, ctx = this.ctx;
    const x = this.netSource("slots", { pass: 0, key: m.u16(m.g.x21813c) });
    if (!x) return this.netWait("slots");
    // DD pass-0 head 0x1DBA00: exchange, desync check, slots before mine ([STATIC] DD 0x1DBA00..0x1DBA6B)
    const nd = this.netDD(x);
    nd.exchange(m);
    const me = m.i16(m.g.x214b46), O = m.build.order, word13 = (p) => m.u16(m.g.x214604 + O.stride * p + 0x13);
    for (let p = 0; p < 8; p++) if (word13(me) !== word13(p) && nd.isPeer(p)) nd.desync(p);
    for (let p = 0; p < me; p++) { // code 1 on another player's slot only clears it ([STATIC] DD 0x1DBDBA -> 0x1DBEA3 -> 0x1DD6CC)
      const c = m.g.x214604 + O.stride * p + O.code;
      if (m.u8(c) === 1) m.setU8(c, 0); else order1D9A40(m, ctx, p);
    }
    return this.loadingRest(true, me);
  }
  // From the loop test 0x1C423E to the first pass (pass-0 head after the orders' exchange).
  loadingRest(network, me) {
    const m = this.m, ctx = this.ctx;
    if (!loopContinues(m)) { const a = at(m, 0x1c423e, 0x1c5a8e); throw new Unported(a, `unported path at MAIN 0x${a.toString(16).toUpperCase()} (mission loop not entered)`); }
    if (!network && m.u8(m.g.x214b75) !== 0) { const a = at(m, 0x1c4263, 0x1c5ab3); throw new Unported(a, `unported path at MAIN 0x${a.toString(16).toUpperCase()} (0x1D95B0 network orders)`); }
    this.pending.push(...(this.take("missionStart").events ?? []));
    this.sync("missionStart"); // 0x1D92EB
    gate(m, 0x1d92e0); // before the (base-layout) start-load environment is asked for
    const sl = this.envFor("startLoad");
    this.pending.push(...(this.take("startLoad").events ?? [])); // events during the level load reach missionStart's queue
    ctx.startLoad = sl;
    // run1D92EB defaults: ESI = 0x20429C, BX = [0x214B5E]; network: BX = record 0 +0xB7 ([STATIC] DD 0x1DBDCE..0x1DBDDC)
    ctx.regs = network ? { ebx: m.u16(m.g.x2124cc + 0xb7) } : undefined;
    run1D92EB(m, ctx);
    this.sync("setupDone"); // 0x1D9362
    const ms = this.envFor("missionStart", { n: this.missionStarts });
    const inp = this.take("setupDone");
    const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
    for (const e of keysOnly(ev)) keyEvent(m, e.key & 0xff);
    ctx.missionStart = { ...ms, mouse: mouseOnly(ev) };
    if (network) missionStartNet(m, ctx, me); else missionStart(m, ctx); // .. 0x1C428E, EBX = 0
    pacerAtSync(m, ctx); // DD: the pacer runs before its sync point 0x1C5AEC (step.js)
    this.missionStarts++;
    this.loop = 0;
    this.sync("pass0");
    this.phase = "pass";
    if (this.render) this.missionScreen();
    return this.pacerWait();
  }

  // One mission pass: tail of pass k, loop test, head of pass k+1.
  passStep() {
    const m = this.m;
    // A pass retried for the 0x1C4E28 wait takes the whole live queue (the release with its make).
    const inp = this.passRetry ? { events: this.input.queue.splice(0) } : this.take("pass", { pass: this.passes });
    this.passRetry = false;
    const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
    // Key timing model (environment): the keys of the pass reach the ISR while
    // parked at the sync point, except from the first release whose make is in
    // the same batch on (a tap within one pass, as QueueInput cuts live input):
    // those arrive during the pass. The won/lost wait 0x1C4E28 (objectives.js)
    // takes them one by one until the key is up; what is left is applied after
    // the tail.
    const keys = keysOnly(ev);
    let cut = keys.length;
    for (let i = 0, down = new Set(); i < keys.length; i++) {
      const k = keys[i].key & 0xff;
      if (k === 0xe0) continue;
      if (k < 0x80) down.add(k);
      else if (down.has(k & 0x7f)) { cut = i > 0 && (keys[i - 1].key & 0xff) === 0xe0 ? i - 1 : i; break; }
    }
    for (const e of keys.slice(0, cut)) keyEvent(m, e.key & 0xff); // INT 9 while parked at the sync point
    const during = [...keys.slice(cut), ...keysOnly(inp.during)]; // recorded keys that arrived during the pass (providers: `during`)
    this.ctx.isrWait = () => { const e = during.shift(); if (!e) return false; keyEvent(m, e.key & 0xff); return true; };
    const prevLoop = this.loop;
    const hooks = this.render ? this.passHooks() : {};
    // Live input (QueueInput): the won/lost wait 0x1C4E28 spins until SPACE/ESC is released, but a
    // tap's release may still be on its way. Run such a pass transactionally: if the spin runs out
    // of events, restore the state from before the pass, give the events back to the queue and
    // retry on the next tick (before the spin, passTail only changes machine bytes).
    const retry = keys.length && typeof this.input?.requeue === "function" ? Uint8Array.from(m.bytes) : null;
    try { passTail(m, this.ctx, { prevLoop, mouse: mouseOnly(ev), ...hooks }); }
    catch (e) {
      // 0x1C4E28: won/lost wait for the SPACE/ESC release; 0x1C4624: the P pause (objectives.js pause1C4624)
      if (!(retry && (e?.address === 0x1c4e28 || e?.address === 0x1c4624))) throw e;
      m.bytes.set(retry);
      this.input.requeue(ev);
      this.passRetry = true;
      return { ticks72: 1 };
    } finally { this.ctx.isrWait = undefined; }
    for (const e of during) keyEvent(m, e.key & 0xff);
    for (const e of keysOnly(inp.late)) keyEvent(m, e.key & 0xff); // recorded keys that arrived after the tail's checks (providers: `late`)
    this.loop = nextLoop(prevLoop);
    if (!loopContinues(m)) {
      this.sync("missionExit"); // 0x1C4319
      this.phase = "missionExit";
      return { free: true };
    }
    const statuses = inp.ail ? [...inp.ail] : null;
    const headOpts = { loop: this.loop, ail: this.audioHooks(statuses, inp.seq ? [...inp.seq] : null) };
    if (this.build.id === "dd" && m.u8(m.g.x214b75) !== 0) { // network: wait for the peers at the exchange 0x1E04F0
      passHeadPre(m, this.ctx, headOpts); // 0x1E08B0 (turn counter, my slot's stamps)
      this.netSendSlot();
      this.netPassState = { statuses, headOpts };
      this.phase = "netPass";
      return this.netPassStep();
    }
    passHead(m, this.ctx, headOpts);
    return this.passDone(statuses);
  }
  netPassStep() {
    const m = this.m, { statuses, headOpts } = this.netPassState;
    const x = this.netSource("slots", { pass: this.passes + 1, key: m.u16(m.g.x21813c) });
    if (!x) return this.netWait("slots");
    this.ctx.netDD = this.netDD(x);
    passHeadPost(m, this.ctx, headOpts); // exchange, desync check, orders, world update, ...
    this.netPassState = null;
    this.phase = "pass";
    return this.passDone(statuses);
  }
  passDone(statuses) {
    const m = this.m;
    if (statuses?.length) this.unusedStatuses += statuses.length; // recorded statuses this pass never read
    this.passes++;
    this.sync("pass0");
    if (this.render) this.composeMission();
    return this.pacerWait();
  }

  // 0x1C4319 .. 0x1EBF20(state) after a mission (abort/win/lose).
  exitStep() {
    const m = this.m, ctx = this.ctx;
    const et = this.envFor("exitTail");
    this.pending.push(...(this.take("missionExit").events ?? []));
    ctx.brackets = et;
    X.missionExitTail(m, ctx); // 0x1C4319 -> 0x1C432C
    this.sync("exitTail");
    const tail = this.take("exitTail");
    this.pending.push(...(tail.events ?? []));
    this.pendingLate = tail.late ?? []; // recorded: arrived after the re-entry FLIC's scancode reset (F10 path)
    const p = X.exitToPersist(m); // -> 0x1D8700
    if (p === null) return this.f10Reentry(); // F10 held: 0x1C4333 -> 0x1C421C
    this.sync("persist");
    this.pending.push(...(this.take("persist").events ?? []));
    X.run1D8700(m, p); // -> 0x1EBFB0
    this.sync("campaign");
    const env = this.envFor("campaign");
    const inp = this.take("campaign");
    this.setFrontEnv(env);
    const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
    const state = X.campaignToFrontEnd(m, ctx, ev, { flicSkipFrame: inp.flicSkipFrame ?? 0x10000 }); // outcome FLIC: recorded skip frame, else played to its end (drafts/ai4)
    if (state === null) return this.quit(1, false); // F10 down after the outcome: 0x1C4369 not taken, 0x1C4210 returns (no 0x1C4221)
    this.sync("enterScreen");
    this.entry = "prologue"; // 0x1EB88E
    this.v12 = null;
    this.queueFlic("data/mscrenup.dat", 5);
    this.state = state;
    this.phase = "enter";
    return { free: true };
  }

  // F10 held at the mission exit: 0x1C4333 JNE 0x1C421C, CALL 0x1EB630 again
  // (no persistence, no campaign). The prologue's entry case follows
  // [0x2095C0] as the mission left it: 3 (first mission) replays the title
  // (titleStep), 0/1/2 go through exit.js frontEndReentry. The loop top
  // after the entry then turns a still-held F10 into the quit.
  f10Reentry() {
    const m = this.m;
    this.v12 = null;
    if (m.u8(m.g.x2095c0) === 3) { // [WF] MAIN 0x1EB78C table 0x1EB5F0[3] = 0x1EB794
      this.phase = "title";
      this.titleRun = { shown: 0, frames: null, raw: [] };
      return { free: true };
    }
    const env = this.envFor("campaign");
    const inp = this.take("campaign");
    this.setFrontEnv(env);
    const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
    const mode = m.u8(m.g.x2095c0);
    const state = X.frontEndReentry(m, this.ctx, ev, [...(this.pendingLate ?? []), ...(inp.late ?? [])]);
    this.pendingLate = [];
    this.sync("enterScreen");
    this.entry = "prologue"; // 0x1EB88E
    if (mode === 1 || mode === 2) this.queueFlic("data/mscrenup.dat", 5);
    this.state = state;
    this.phase = "enter";
    return { free: true };
  }

  // Debrief 0x1CD020 free loop .. next 0x1EBF20.
  // Recorded (final) input: the [PROVEN] atomic exit.js debrief().
  // Live input: menus.js debriefStart (weapon submission to research) /
  // debriefFrame per iteration / debriefExit ([WF], drafts/menus2, UNVERIFIED;
  // it matched exit.js debrief byte for byte on ENTER/ACCEPT/ESC there).
  debriefStep() {
    gate(this.build, 0x1cd020);
    const env = this.envFor("debrief");
    const inp = this.take("debrief");
    if (inp.final) {
      this.setFrontEnv({ dosHandle: env.dosHandle, ...env });
      const next = X.debrief(this.m, this.ctx, inp.events ?? []);
      this.sync("enterScreen");
      this.queueFlic("data/mdeout.dat", 5);
      this.state = next;
      this.phase = "enter";
      this.entry = "dispatch";
      return { free: true };
    }
    this.setFrontEnv({ dosHandle: env.dosHandle, ...env });
    const m = this.m, ctx = this.ctx, session = ctx.frontend.session;
    const ev = [...this.pending.splice(0), ...(inp.events ?? [])];
    if (!session.debrief) {
      // 0x1CD020 entry .. first loop head 0x1CD7D0 (stop "debriefFrame"): every
      // event of this stretch arrived before the head; the busy wait takes them
      // until the buttons are up, the rest is applied after the entry code.
      ev.push(...(inp.late ?? []));
      const held = () => m.u8(m.g.x214b71) === 1 || m.u8(m.g.x214b70) === 1; // [WF] MAIN 0x1CD03E..0x1CD04E busy wait
      while (held() && ev.length) M.applyEvent(m, ctx, ev.shift());
      if (held()) {
        if (inp.final === false) throw new Unported(at(m, 0x1cd040, 0x1ce700), "debrief entry: button still held, no release event in the recording");
        if (this.render) this.showStill(this.entryFlic(8));
        return { free: true }; // live: wait for the release
      }
      M.debriefStart(m, ctx, []);
      M.applyEvents(m, ctx, ev);
      if (this.render) { this.frontBackground(this.entryFlic(8), 8); this.showStill(this.entryFlic(8)); }
      this.sync("debriefFrame");
      return { free: true };
    }
    const r = M.debriefFrame(m, ctx, ev);
    if (r === null) {
      this.applyLate(inp);
      this.sync("debriefFrame");
      const D = session.debrief.draw;
      if (this.render) this.drawFront((S) => V.debriefFrame(S, this.front.bg, this.menuAssets(), m, D));
      return { free: true };
    }
    const next = M.debriefExit(m, ctx); // 0x1EA1C0 commit, population, mdeout FLIC
    this.applyLate(inp);
    return this.frontExit("data/mdeout.dat", next);
  }

  // ---------------------------------------------------------- presentation (render: true)
  entryFlic(state) { return cstring(this.m, u32(this.m, this.m.g.x20f4f0 + 4 * state)); } // 0x1EBF27 name table
  queueFlic(name, hundredths) {
    if (!this.render) return;
    const f = new Flic(this.file(name));
    this.flicQueue.push({ name, f, i: 0, hundredths });
  }
  flicStep() {
    const q = this.flicQueue[0];
    q.f.pixels = this.v13.px; // decode into the back buffer, like 0x1F0588
    q.f.decode(q.f.frames[q.i]);
    this.v13.pal = dac(q.f.colors);
    this.mode = 13;
    q.i++;
    if (q.i >= q.f.count) this.flicQueue.shift();
    return { hundredths: q.hundredths };
  }
  showFlicFrame(name, i) {
    this.titleFlic ??= new Flic(this.file(name));
    this.titleFlic.pixels = this.v13.px;
    this.titleFlic.decode(this.titleFlic.frames[i]);
    this.v13.pal = dac(this.titleFlic.colors);
    this.mode = 13;
  }
  lastFrame(name) {
    this.lastFrames ??= new Map();
    if (!this.lastFrames.has(name)) {
      const f = new Flic(this.file(name));
      const fr = f.seek(f.count - 1);
      this.lastFrames.set(name, { pixels: Uint8Array.from(fr.pixels), pal: dac(fr.colors) });
    }
    return this.lastFrames.get(name);
  }
  menuAssets() {
    if (!this.A13) {
      const files = {};
      for (const n of ["mmapblk.dat", "mminlogo.dat", "mselect.pal", "mlogos.dat", "col01.dat"]) files[n] = this.file(`data/${n}`);
      // The menu sprite bank is whatever the front-end prologue table (0x20F9B4) lists first:
      // base data/mspr-0.dat/.tab, American Revolt data/mspr-0-d.dat/.tab ([STATIC] the EXE's table records 0 and 1).
      const t = this.m.g.x20f9b4;
      files["mspr-0.dat"] = this.file(cstring(this.m, t));
      files["mspr-0.tab"] = this.file(cstring(this.m, t + 0x2c));
      this.A13 = R.menuAssets(files);
    }
    return this.A13;
  }
  // Fallback still: the entry FLIC's last frame + cursor (debrief waiting for the button release).
  showStill(name) {
    const lf = this.lastFrame(name);
    const S = R.screen(0);
    S.px.set(lf.pixels);
    R.cursor(S, this.menuAssets(), this.m);
    this.v13.px.set(S.px);
    this.v13.pal = lf.pal;
    this.mode = 13;
  }
  screenBackground() {
    const A = this.menuAssets(), m = this.m, name = this.entryFlic(this.state);
    const lf = this.lastFrame(name);
    const addr = u32(m, m.g.x2093a0);
    this.bg13 = { pal: lf.pal, bg: this.screen === "map" ? R.mapBackground(lf.pixels, A, m, addr)
      : this.screen === "brief" ? R.briefBackground(lf.pixels, A, m, addr)
        : this.screen === "research" ? RT.researchBackground(lf.pixels, A, m, addr) : RT.teamBackground(lf.pixels, A, m, addr) };
  }
  // Free-running screens (main menu, configure, load/save, debrief): the
  // background is the last frame of the FLIC that played into it (0x1EBE70),
  // plus what the screen's prologue draws (render/menus.js stateBackground).
  frontBackground(flicName, state) {
    const lf = this.lastFrame(flicName);
    this.front = { pal: lf.pal, bg: V.stateBackground(lf.pixels, this.menuAssets(), this.m, state, { "mconscr.dat": this.files.get("data/mconscr.dat") }) };
  }
  drawFront(fn) {
    const S = R.screen(u32(this.m, this.m.g.x209398));
    try { fn(S); } catch (e) {
      this.renderError = e.message; // presentation gap; the simulation is unaffected
      S.px.set(this.front.bg.px);
      R.cursor(S, this.menuAssets(), this.m);
    }
    this.v13.px.set(S.px);
    this.v13.pal = this.front.pal;
    this.mode = 13;
  }
  // Display-only locals: the screens' stack locals are not modelled by
  // screens.js (inside the dead-stack exclusion). Not conformance-checked.
  drawScreen() {
    const A = this.menuAssets(), m = this.m, n = this.frameNo;
    const S = R.screen(u32(m, m.g.x209398));
    try {
      if (this.screen === "map") R.mapFrame(S, this.bg13.bg, A, m, { frame: n & 0xff, si: (0x10000 - n) & 0xffff }, { dayFills: this.dayFills });
      else if (this.screen === "brief") {
        const b = this.ctx.frontend.session.brief ?? {};
        const pages = [b.body ?? 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        const pad = (a) => Array.from({ length: 10 }, (_, i) => a?.[i] ?? 0);
        const L = { page: 0, pages, info: pad(b.info), enh: pad(b.enh), nInfo: b.nInfo ?? 0, nEnh: b.nEnh ?? 0,
          sx: m.i16(m.g.x220144) >> 8, sy: m.i16(m.g.x220146) >> 8, l3c: 0, frame: n, flagO: 0, flagA: 0 };
        R.briefFrame(S, this.bg13.bg, A, m, L, this.file(`data/map${String(m.u16(m.g.x233e60)).padStart(2, "0")}.dat`));
      } else if (this.screen === "research") RT.drawResearch(S, this.bg13.bg, A, m, this.ctx.frontend.session.research);
      else RT.drawTeam(S, this.bg13.bg, A, m, this.ctx.frontend.session.team); // all modes (render/team.js, drafts/team2)
    } catch (e) {
      this.renderError = e.message; // presentation gap; the simulation is unaffected
      S.px.set(this.bg13.bg.px);
      R.cursor(S, A, m);
    }
    this.v13.px.set(S.px);
    this.v13.pal = this.bg13.pal;
    this.mode = 13;
  }
  missionScreen() {
    const m = this.m, file = (n) => this.file(`data/${n}`);
    const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
    const assets = this.assets;
    // Mission sprite bank: records 4/5 of the mission file table 0x207F38 (base data/hspr-0.dat/.tab,
    // American Revolt data/hspr-0-d.dat/.tab; [STATIC] the EXE's table).
    const sprName = (k) => cstring(m, m.g.x207f38 + 0x2c * k);
    const sprDat = this.file(sprName(4)), sprTabBytes = this.file(sprName(5)), pointerTab = file("hpointer.tab");
    const ra = { ...assets, sprData: sprDat, sprTab: sprTabBytes, pointerData: file("hpointer.dat"), palette: file(paletteFile(m, this.image)) };
    const A = {
      sprTabBytes, sprTab: view(sprTabBytes), sprDat,
      fraView: view(assets.fra), eleView: view(assets.ele), font: file("hreq.dat"), col: assets.col,
      pointerTab, pointerTabView: view(pointerTab), pointerDat: file("hpointer.dat"),
      rev: m.slice(m.g.x20ef90, 256).slice(),
      map: (mm) => { const mt = this.ctx.mapFor(mm.level.u16(113960)); return { tile: (index) => mt.byte(mt.columnPointer(index, 0x1d00bd), 0x1d00bf) }; },
    };
    const scr = { bg: Panel.newScreen(), back: Panel.newScreen() };
    Panel.initBackground(scr.bg, A, m); // 0x1E0670 ran inside pass 0 (tools/render-panel-check.js)
    this.v12 = { ra, A, scr, world: null, pixels: new Uint8Array(640 * 480), pal: new Uint8Array(48) };
  }
  passHooks() {
    const v = this.v12;
    if (!v) return {};
    return {
      worldHook: (mm) => { v.world = new Machine(mm.bytes, { build: mm.build }); },
      panelHook: (pre, post) => { try { Panel.drawPanel(new Machine(pre, { build: this.m.build }), post, v.A, v.scr); } catch (e) { this.renderError = e.message; } },
    };
  }
  composeMission() {
    const v = this.v12, m = this.m;
    if (!v || !v.world) return;
    let world;
    try {
      world = renderWorld(v.world, v.ra, this.image, { cursor: { x: m.u16(m.g.x2093c0), y: m.u16(m.g.x2093c2), record: u32(m, m.g.x209354) } });
    } catch (e) { this.renderError = e.message; return; }
    v.pal = world.palette;
    v.pixels.fill(0);
    // The original draws the cursor into its one back buffer before the panel and the dirty world
    // cells go to VGA (0x1D12F0); here the panel has its own buffer, so the cursor is drawn into a
    // per-frame copy of it as well (the world renderer drew it into the world view).
    let panelBack = v.scr.back;
    try { panelBack = Uint8Array.from(v.scr.back); Panel.drawCursor(panelBack, v.A, m); } catch (e) { panelBack = v.scr.back; this.renderError = e.message; }
    for (let y = 0; y < 400; y++) {
      const row = (y + 40) * 640;
      for (let x = 0; x <= 0x80; x++) v.pixels[row + x] = Panel.pixel(panelBack, x, y);
      for (let x = 0; x < 512; x++) v.pixels[row + 128 + x] = world.pixels[y * 512 + x];
    }
    this.mode = 12;
  }
  // What to draw now: mode 13h = 320x200 indexed + 256x3 RGB palette;
  // mode 12h = 640x480 indexed (16 colours) + 16x3 6-bit DAC values.
  display() {
    if (this.mode === 12 && this.v12) return { mode: "12h", width: 640, height: 480, pixels: this.v12.pixels, dac6: this.v12.pal };
    return { mode: "13h", width: 320, height: 200, pixels: this.v13.px, rgb: this.v13.pal };
  }
}
