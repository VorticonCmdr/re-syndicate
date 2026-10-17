// [WF] DRAFT (subagent, drafts/menus2; integrated in drafts/integrate2): data effects of the remaining
// single-player front-end screens of MAIN.EXE, transcribed statically from
// ndisasm of game/flat/MAIN.canon.bin (canonical-boot linear addresses).
// Every rule is [WF]. Replayed (tools/check-runtime.js --trace game/traces/menu5):
// main menu entry/iterations with F1/F2, configure entry, COLOUR AND LOGO,
// colour arrow, OK, ACCEPT (commit + colour swap) and configureExit: the
// enterScreen dumps after them match over the whole data region and the
// iteration counts match every loop-head stop. Load/save, restart, quit, the
// text fields and the debrief per-iteration path are not replayed yet. Drawing lives in render.js (it reads the `draw` snapshots that
// the per-iteration functions leave in their screen state).
//
// Screens / segments (convention of src/engine/frontend/screens.js: a segment
// ends at the next 0x1EBF20 entry, which enterState() then performs):
//   main menu (state 0, inline 0x1EB8F3..0x1EBB47)  mainMenuIteration
//   0x1EBF20(state) + dispatcher tail/top + screen prologue  enterState
//   configure company 0x1CB5F0                       configureFrame / configureExit
//   load / save 0x1DAF20                             loadSaveFrame / loadSaveExit
//   restart (state 5, 0x1EBBCE)                      inside enterState
//   quit (state 6, 0x1EBC66..0x1EBE16)               frontEndExit
//   debrief 0x1CD020                                 debriefStart / debriefFrame / debriefExit
//   helpers: text field 0x1ED0F0, cheats 0x1D7F40, research commit 0x1EA1C0,
//            save files 0x1EC380 / 0x1EC450 / 0x1EC570
//
// Proposed sync points (one per original loop iteration, see NOTES.md):
//   main menu 0x1EB8D7 (CALL 0x1EBE20 at the dispatcher top, state 0)
//   configure 0x1CB7D9, load/save 0x1DAFD8, debrief 0x1CD7D0
//
// Inputs:
//   events  [{mask,x,y}] mouse callback 0x1DF2C0 or [{key, ascii?}] keyboard
//           ISR store 0x1DBCF9 (title.js keyEvent). While [0x214B7C] != 0 the
//           ISR chains to the BIOS (0x1DBD56..0x1DBD73), whose type-ahead
//           buffer feeds INT 16h in the text field (0x203D2A). That buffer is
//           host state outside the data region: a make code pushes `ascii`
//           (or a US-layout translation, usAscii) onto
//           ctx.frontend.session.bios. [WF] host model.
//   ctx.saves  file provider for c:/synd/save/NN.gam (see saves.* below):
//           { read(slot) -> Uint8Array | null, write(slot, bytes) -> bool }
//   ctx.frontend.env  dosHandle (FLIC opens), heapGlobals (quit frees)
// Integer-only and DOM-free (tests/engine.test.js regexes hold).
import { gate } from "./verdicts.js";
import { flic1F0588, Unported, cursorDraw, cursorDone, hit1D6E50, enter1EBF20 } from "./screens.js";
import { keyEvent } from "./title.js";
import { newGame, pickName1D7570 } from "./newgame.js";
import { mouseEvent } from "../sim/input.js";
import { run1EA1C0 } from "./research-commit.js";
import { base } from "../builds.js";
import { load1EF270, save1EF390, slotName1EF4E0 } from "./ddsave.js";

export { Unported };
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const i32 = (m, a) => m.view.getInt32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
const s16 = (v) => (v << 16) >> 16;
const cstring = (m, a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; };
const copyBytes = (m, dst, src, n) => { for (let i = 0; i < n; i++) m.setU8(dst + i, m.u8(src + i)); };
const strcpy = (m, dst, src) => { for (let i = 0; ; i++) { const c = m.u8(src + i); m.setU8(dst + i, c); if (c === 0) return; } }; // 0x1F11BF
// REC = g.x2124cc, stride m.build.player.stride: base 1047 = ((p*33)*4 - p)*8 - p, [WF] DD 0x42D (IMUL ..,0x42D, e.g. DD 0x1CCDFD)
const REC_SIZE = (m) => m.build.player.stride;
// BUILD: stride
const recOf = (m) => m.g.x2124cc + Math.imul(m.i16(m.g.x214b46), REC_SIZE(m)); // MOVSX [0x214B46]
// FLIC_CUES = g.x20f988
// LANG = g.x20e53d
const strOf = (m, table) => u32(m, table + 4 * m.u8(m.g.x20e53d));

function fe(ctx) {
  ctx.frontend ??= {};
  ctx.frontend.env ??= {};
  ctx.frontend.session ??= { heap: new Map() };
  ctx.frontend.session.bios ??= [];
  return ctx.frontend;
}

// ------------------------------------------------------------ input
// US layout for the BIOS translation (host model of the chained INT 9).
const US_LOWER = { 0x02: "1", 0x03: "2", 0x04: "3", 0x05: "4", 0x06: "5", 0x07: "6", 0x08: "7", 0x09: "8", 0x0a: "9", 0x0b: "0", 0x0c: "-", 0x0d: "=",
  0x10: "q", 0x11: "w", 0x12: "e", 0x13: "r", 0x14: "t", 0x15: "y", 0x16: "u", 0x17: "i", 0x18: "o", 0x19: "p", 0x1a: "[", 0x1b: "]",
  0x1e: "a", 0x1f: "s", 0x20: "d", 0x21: "f", 0x22: "g", 0x23: "h", 0x24: "j", 0x25: "k", 0x26: "l", 0x27: ";", 0x28: "'", 0x29: "`",
  0x2b: "\\", 0x2c: "z", 0x2d: "x", 0x2e: "c", 0x2f: "v", 0x30: "b", 0x31: "n", 0x32: "m", 0x33: ",", 0x34: ".", 0x35: "/", 0x39: " " };
export function usAscii(sc, shift = false) {
  if (sc === 0x0e) return 8;
  if (sc === 0x1c) return 13;
  if (sc === 0x01) return 27;
  const c = US_LOWER[sc];
  if (c === undefined) return 0; // extended keys: INT 16h AH=0 returns AL = 0
  const k = c.charCodeAt(0);
  return shift && k >= 0x61 && k <= 0x7a ? k - 0x20 : k;
}
// Scancodes for a string typed on a US keyboard (smoke / tests).
export function typeKeys(s) {
  const out = [];
  for (const ch of s) {
    const lower = ch.toLowerCase();
    const sc = Number(Object.keys(US_LOWER).find((k) => US_LOWER[k] === lower));
    if (!sc) throw new Error(`no scancode for ${ch}`);
    out.push({ key: sc, ascii: ch.charCodeAt(0) }, { key: sc | 0x80 });
  }
  return out;
}
export function applyEvent(m, ctx, e) {
  if (e.key === undefined) { mouseEvent(m, e); return; }
  const sc = e.key & 0xff;
  keyEvent(m, sc); // [WF] MAIN 0x1DBCF9..0x1DBD24
  const s = fe(ctx).session;
  if ((sc & 0x7f) === 0x2a || (sc & 0x7f) === 0x36) s.shift = sc < 0x80;
  // [WF] MAIN 0x1DBD56..0x1DBD73: chained to the BIOS only while [0x214B7C] != 0
  if (m.u8(m.g.x214b7c) !== 0 && sc < 0x80 && sc !== 0xe0) {
    const a = e.ascii ?? usAscii(sc, s.shift);
    if (a !== 0) s.bios.push(a & 0xff);
  }
}
export function applyEvents(m, ctx, events) { for (const e of events ?? []) applyEvent(m, ctx, e); }
// INT 16h AH=1 / AH=0 at 0x203D2A: AL = next buffered ASCII, or 0.
function int16(ctx) { const b = fe(ctx).session.bios; return b.length ? b.shift() : 0; } // [WF] MAIN 0x203D2A..0x203D38

// ------------------------------------------------------------ shared pieces (copies of screens.js/exit.js privates)
// cursorDraw / cursorDone / hit1D6E50: screens.js (same rules, same citations).
// 0x1EC860(id): sample through the AIL driver; no data-region bytes (exit.js).
function sample(m, ctx, id) { if (m.u8(m.g.x214b7a) && m.u8(m.g.x2093af)) ctx.ail?.playSample?.(id); }
// "out" FLIC of a screen: name copy into 0x20FE2C, sample 2, 0x1F0588(0, 0, cues).
function outFlic(m, ctx, src, n) {
  copyBytes(m, m.g.x20fe2c, src, n);
  sample(m, ctx, 2);
  flic1F0588(m, ctx, 0, 0, m.g.x20f988);
}
// 0x1CECD0(table) free + Watcom heap words (environment; screens.js free1CECD0).
function free1CECD0(m, ctx, table) {
  for (let r = table; u32(m, r + 0x1c) !== 0; r += 0x2c) { // [WF] MAIN 0x1CECD7..
    const slot = u32(m, r + 0x1c);
    if (u32(m, slot) === 0) continue;
    if (!(m.u8(r + 0x28) & 1)) setU32(m, m.g.x207f20, u32(m, m.g.x207f20) - u32(m, r + 0x24)); // [WF] MAIN 0x1CED70
    setU32(m, slot, 0); // [WF] MAIN 0x1CED24
  }
}
// Watcom heap words after the frees (environment input, as screens.js heapSettle).
function heapSettle(m, ctx) {
  const env = fe(ctx).env, g = env.heapGlobals ?? env.exitHeap?.(); // exitHeap: the runtime's fallback (runtime.js setFrontEnv)
  if (!g) throw new Unported(0x1f1441, "environment input heapGlobals not supplied");
  for (const [a, v] of Object.entries(g)) setU32(m, Number(a), v);
}

// ------------------------------------------------------------ dispatcher 0x1EB630
// 0x1EBF20(state): screens.js enter1EBF20.
// 0x1EBC38..0x1EBC5B: end of a dispatcher iteration.
function dispatcherTail(m, state) {
  setU32(m, m.g.x20fe28, 5); // [WF] MAIN 0x1EBC41 / DD 0x1EEAB7
  // [WF] DD 0x1EEABD..0x1EEAC7: DD also skips the cursor draw for state 6
  if (state !== 10 && !(m.build.id === "dd" && state === 6)) cursorDraw(m); // [WF] MAIN 0x1EBC47..0x1EBC4C
  cursorDone(m); // [WF] MAIN 0x1EBC56 (after the 0x1EBEC0 present)
}
// 0x1EB8B3..0x1EB8CF: loop top. Returns the state the switch dispatches on.
function dispatcherTop(m, state) {
  if (state === 6) return 6; // [WF] MAIN 0x1EB8B3 -> exit 0x1EBC66
  if (m.u8(m.g.x2122f8) !== 0) return 6; // [WF] MAIN 0x1EB8BE..0x1EB8C7 F10
  return state;
}

// 0x1EBF20(state) entry -> tail -> loop top -> switch -> the screen's first
// loop sync. Returns { screen } ("mainMenu" | "configure" | "loadSave" |
// "debrief") or { quit } after state 6. States 2/7/9/11 are screens.js's.
// hooks.head(s): called at every dispatcher loop head 0x1EB8D7 passed (the
// runtime's "mainMenuFrame" stop; s = the state switched on, EAX there).
export function enterState(m, ctx, state, events = [], hooks = {}) {
  gate(m, 0x1eb8d7); // [WF] build verdict (verdicts.js): dispatcher loop, not the title prologue
  if ([2, 7, 9, 11].includes(state)) throw new Unported(0x1eb8eb, `state ${state}: use screens.js enterScreen`);
  // DD switch 0x1EE6F2 (table 0x1EE3F0, 13 cases): main menu 0x1EE6FA, configure 0x1EE93E, load/save 0x1EE9BF,
  // restart 0x1EE9CD (0x1D9AF0, then [0x20CB94] := 2), debrief 0x1EEA21 (return 4 -> 2, menus.js debriefExit).
  // DD states 0 and 1: the entry 0x1EEAA6 CALL 0x1EEE10 (identical to 0x1EBF20), the tail 0x1EEAAE..0x1EEAD6
  // and the loop top 0x1EE6BA..0x1EE6F2 make the base writes; case 0 is the main menu (mainMenuIterationDD),
  // case 1 0x1EE93E calls configure 0x1CCDD0 (configureEnter: same entry writes, [WF] DD 0x1CCDD0..0x1CCF50).
  // DD case 3 0x1EE9BF..0x1EE9C8 (CALL 0x1DD720, EAX -> [ESP+8]) and the post-switch 0x1EEA74..0x1EEAA6 match base 0x1EBBC3..0x1EBC30. [WF]
  if (m.build.id === "dd" && ![0, 1, 3, 5, 8].includes(state)) throw new Unported(0x1ee6f2, `dd: dispatcher state ${state} via 0x1EEE10`);
  enter1EBF20(m, ctx, state); // [WF] MAIN 0x1EBC30 (or 0x1EB88E after the prologue)
  applyEvents(m, ctx, events);
  dispatcherTail(m, state);
  for (;;) {
    const s = dispatcherTop(m, state);
    if (s === 6) return frontEndQuitTail(m, ctx, state, hooks);
    hooks.head?.(s); // [WF] MAIN 0x1EB8D7 0x1EBE20 (presentation); switch 0x1EB8EB, table 0x1EB600
    if (s === 0) return { screen: "mainMenu" };
    if (s === 1) { configureEnter(m, ctx); return { screen: "configure" }; } // [WF] MAIN 0x1EBB49..0x1EBB4B; DD 0x1EE93E
    if (s === 3) { loadSaveEnter(m, ctx); return { screen: "loadSave" }; } // [WF] MAIN 0x1EBBC3; DD 0x1EE9BF
    if (m.build.id === "dd" && s !== 5 && s !== 8) throw new Unported(0x1ee6f2, `dd: dispatcher state ${s} after 0x1EEE10`);
    if (s === 5) { // [WF] MAIN 0x1EBBCE..0x1EBBDF restart: new game, state 0, [ESP+8] = 0 -> no FLIC
      newGame(m, ctx); // 0x1D78B0; [WF] DD 0x1EE9CD CALL 0x1D9AF0 (newgame.js newGameDD)
      if (m.build.id === "dd") setU32(m, m.dg.d20cb94, 2); // [WF] DD 0x1EE9D2..0x1EE9DB; then [ESP+8] = [ESP+0xC] = 0, JMP 0x1EEA93 (0 == 0: no 0x1EEE10)
      state = 0;
      dispatcherTail(m, 0); // 0x1EBC1D: 0 == prev 0 -> no 0x1EBF20
      continue;
    }
    if (s === 8) { debriefStart(m, ctx, []); return { screen: "debrief" }; } // [WF] MAIN 0x1EBBE8
    if (s === 4 || s === 10) throw new Unported(0x1ebc16, `state ${s} after 0x1EBF20`);
    throw new Unported(0x1eb8eb, `state ${s}`);
  }
}
// First screen after the dispatcher prologue (0x1EB88E: title -> 0, mission
// -> 8): 0x1EBF20(state), then 0x1EB896 [0x20909C] = 0 and the loop top
// WITHOUT the 0x1EBC38 tail. For state 8 this is exit.js debriefEntry.
export function enterAfterPrologue(m, ctx, state, events = [], hooks = {}) {
  gate(m, 0x1eb8d7); // [WF] build verdict (verdicts.js)
  const dd = m.build.id === "dd";
  enter1EBF20(m, ctx, state); // [WF] MAIN 0x1EB88E / DD 0x1EE69A (0x1EEE10 identical)
  applyEvents(m, ctx, events);
  setU32(m, m.g.x20909c, 0); // [WF] MAIN 0x1EB896..0x1EB89C / DD 0x1EE6A2 (EBP = 0)
  if (state === 10 || state === 6) throw new Unported(dd ? 0x1ee6ab : 0x1eb8a5, `state ${state} right after the prologue`);
  if (dd && state !== 0) throw new Unported(0x1ee6e2, `state ${state} right after the prologue (DD: only the main menu is ported)`);
  const s = dispatcherTop(m, state); // [WF] DD 0x1EE6BA..0x1EE6D6 (same tests, F10 [0x21AD54])
  if (s === 6) return frontEndQuitTail(m, ctx, state, hooks); // [WF] DD 0x1EE6CE -> head 0x1EE6E2 -> case 6 0x1EEA74 -> tail -> 0x1EEAE1
  hooks.head?.(s); // [WF] MAIN 0x1EB8D7
  if (s === 0) return { screen: "mainMenu" };
  if (s === 8) { debriefStart(m, ctx, []); return { screen: "debrief" }; } // [WF] MAIN 0x1EBBE8
  throw new Unported(0x1eb8eb, `state ${s} after the prologue`);
}
// State 6 reached at the loop top: if the F10 test turned the state into 6
// inside this iteration (0x1EB8C7), the loop head 0x1EB8D7 (0x1EBE20, the
// runtime's "mainMenuFrame" stop with EAX = 6), the switch (case 6 =
// 0x1EBC16: 6 == prev 6, no 0x1EBF20) and the tail run first; a state 6
// set by the screen itself leaves at 0x1EB8B8 directly.
// [WF] DD: 0x1EE6CE, head 0x1EE6E2 CALL 0x1EED10, case 6 = 0x1EEA74 -> 0x1EEA93 (6 == prev 6) -> tail
// 0x1EEAAE (no cursor for state 6) -> 0x1EE6BA -> 0x1EEAE1.
function frontEndQuitTail(m, ctx, state, hooks = {}) {
  if (state !== 6) { hooks.head?.(6); dispatcherTail(m, 6); } // F10 path: 0x1EB8C7 -> 0x1EB8D7 -> 0x1EBC16 -> 0x1EBC38
  return { quit: frontEndExit(m, ctx) };
}
// F10 seen at the loop top 0x1EB8BE right after a screen's 0x1EBF20 entry and
// tail (screens.js enterScreen / exit.js debriefEntry return { quit: true }
// there, before the head): the rest of the F10 path. Returns { quit: AL }.
export function quitFromTop(m, ctx, hooks = {}) {
  gate(m, 0x1eb8d7); // [WF] build verdict (verdicts.js)
  return frontEndQuitTail(m, ctx, -1, hooks);
}
// A screen returned 6 (0x1EBC12 -> 0x1EBC2A: 6, no 0x1EBF20; tail 0x1EBC38,
// loop top 0x1EB8B3 -> 0x1EBC66). Returns { quit: AL }.
export function quitAfterReturn(m, ctx) {
  gate(m, 0x1eb8d7); // [WF] build verdict (verdicts.js)
  dispatcherTail(m, 6); // [WF] MAIN 0x1EBC38..0x1EBC60 / DD 0x1EEAAE..0x1EEADB
  return { quit: frontEndExit(m, ctx) };
}

// ------------------------------------------------------------ main menu (state 0)
// One dispatcher iteration in state 0, from the 0x1EBE20 call at 0x1EB8D7 to
// the next one (null), or to the 0x1EBF20 entry of the chosen state
// ({ state }; call enterState next), or through quit ({ state: 6, quit }).
// Drawing (title into the background, items, hover row) is render.js
// mainMenuFrame; it has no data effects.
export function mainMenuIteration(m, ctx, events = [], hooks = {}) {
  gate(m, 0x1eb8d7); // [WF] build verdict (verdicts.js)
  if (m.build.id === "dd") return mainMenuIterationDD(m, ctx, events, hooks);
  applyEvents(m, ctx, events);
  let state = 0;
  if (m.u8(m.g.x214b6f) !== 0) { // [WF] MAIN 0x1EB9BC
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1EB9CB
    const y = m.u16(m.g.x214b54);
    if (y > 0x7c && y < 0x126) { // [WF] MAIN 0x1EB9D0..0x1EB9E7
      state = Math.trunc((y - 0x5a) / 0x22); // [WF] MAIN 0x1EB9ED..0x1EBA05 IDIV
      if (state === 4) state = 5; else if (state === 5) state = 6; // [WF] MAIN 0x1EBA09..0x1EBA1D
      setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EBA30
      setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1EBA36
      if (state !== 0) outFlic(m, ctx, m.g.x207c7c, 17); // [WF] MAIN 0x1EBA3C..0x1EBA60 "data/moptout.dat"
      // [WF] MAIN 0x1EBA68 0x1EBE70, 0x1EBA6D 0x1EBE20 (background copies)
    }
  }
  const k = m.u8(m.g.x2093ae); // [WF] MAIN 0x1EBA72..0x1EBA86 F1..F5 (scancode byte is not cleared)
  if (k >= 0x3b && k < 0x40) {
    state = k - 0x3a; // [WF] MAIN 0x1EBA8C..0x1EBA96
    if (state === 4) state = 5; else if (state === 5) state = 6; // [WF] MAIN 0x1EBA9A..0x1EBAB6 (0x1EBAB8 dead)
    setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EBACE
    setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1EBAD4
    outFlic(m, ctx, m.g.x207c7c, 17); // [WF] MAIN 0x1EBADA..0x1EBB00 (state is 1..6, never 0)
  }
  if (state === 3) // [WF] MAIN 0x1EBB12..0x1EBB47: pre-read the 10 slot names into 0x214B90 + 20i
    for (let i = 0; i < 10; i++) slotName1EC570(m, ctx, m.g.x214b90 + 20 * i, i);
  // 0x1EBC16: state != 10, != prev (0), != 6 -> 0x1EBF20(state)
  if (state !== 0 && state !== 6) return { state };
  dispatcherTail(m, state); // [WF] MAIN 0x1EBC38..0x1EBC5B
  const s = dispatcherTop(m, state);
  if (s === 6) return { state: 6, quit: frontEndQuitTail(m, ctx, state, hooks).quit }; // F10: head 0x1EB8D7 with EAX = 6 (hooks.head)
  return null;
}

// [WF] DD 0x1EE6FA..0x1EE93C: American Revolt main menu (state 0) iteration.
// Six rows (MULTI PLAYER GAME is row 4): row = (y - 0x5A) / 0x22 for
// 0x7C < y < 0x148 and F1..F6 -> state 1..6, both WITHOUT the base 4 -> 5 / 5 -> 6
// remap; state 4 first asks DD 0x1E0520 (returns the network-driver byte [0x20C8BE]): without a
// driver the click or key is dropped (state 0), with one the menu exits to state 7 with the network
// flag [0x214B75] set ([STATIC] DD 0x1EE80E..0x1EE822, 0x1EE89C..0x1EE8B0, 0x1EEA74..0x1EEA8C).
// Exit FLIC "data/multiout.dat" (18 bytes with its NUL, DD 0x1EE83F..0x1EE84F).
function mainMenuIterationDD(m, ctx, events, hooks = {}) {
  applyEvents(m, ctx, events);
  // DD 0x1EE6FA..0x1EE7BF: title text 0x1EFA40 and the six row draws (hover row from [0x20CC12]): no region bytes
  let state = 0;
  const outDD = () => {
    setU32(m, m.g.x20909c, 1); // [WF] DD 0x1EE82F / 0x1EE8BD
    setU32(m, m.g.x209094, 0); // [WF] DD 0x1EE835 / 0x1EE8C3
    if (state !== 0) outFlic(m, ctx, m.g.x207c7c, 18); // [WF] DD 0x1EE83B..0x1EE862 / 0x1EE8C9..0x1EE8EE "data/multiout.dat"
    // [WF] DD 0x1EE86A 0x1EED60, 0x1EE86F 0x1EED10 (background copies)
  };
  if (m.u8(m.g.x214b6f) !== 0) { // [WF] DD 0x1EE7C1
    m.setU8(m.g.x214b6f, 0); // [WF] DD 0x1EE7D0
    const y = m.u16(m.g.x214b54);
    if (y > 0x7c && y < 0x148) { // [WF] DD 0x1EE7D5..0x1EE7EC
      state = Math.trunc((y - 0x5a) / 0x22); // [WF] DD 0x1EE7F2..0x1EE80A IDIV
      if (state === 4 && m.u8(m.dg.d20c8be) === 0) state = 0; // [STATIC] DD 0x1EE813..0x1EE822 (no driver: on to the F keys)
      else outDD();
    }
  }
  const k = m.u8(m.g.x2093ae); // [WF] DD 0x1EE874..0x1EE888 F1..F6 (scancode byte is not cleared)
  if (k >= 0x3b && k < 0x41) {
    state = k - 0x3a; // [WF] DD 0x1EE88E..0x1EE898
    if (state === 4 && m.u8(m.dg.d20c8be) === 0) state = 0; // [STATIC] DD 0x1EE8A1..0x1EE8B0 (no driver: background copies only)
    else outDD();
  }
  // [WF] DD 0x1EE900..0x1EE936: state 3 pre-reads the 10 slot names into [ESP+4] = 0x21DB74 (= g.x214b90,
  // set at 0x1EE6B1) + 20i with 0x1EF4E0(dst, &local, i), as base 0x1EBB12..0x1EBB47.
  if (state === 3) for (let i = 0; i < 10; i++) slotName1EC570(m, ctx, m.g.x214b90 + 20 * i, i);
  // DD 0x1EEA74..0x1EEAA6: 4 -> 7 + net flag; state != 10, != prev (0), != 6 -> 0x1EEE10(state) (the caller)
  if (state === 4) { state = 7; m.setU8(m.g.x214b75, 1); } // [STATIC] DD 0x1EEA78..0x1EEA85 ([0x21DB57] = 1)
  // [WF] DD 0x1EEA93..0x1EEAA3: state 5 (restart) -> 0x1EEE10(5), case 5 0x1EE9CD next (enterState);
  // state 6 (quit) skips the entry, tail without the cursor (0x1EEAC5), loop top 0x1EE6BF -> exit 0x1EEAE1.
  if (state !== 0 && state !== 6) return { state };
  dispatcherTail(m, state); // [WF] DD 0x1EEAAE..0x1EEAD6
  const s = dispatcherTop(m, state); // [WF] DD 0x1EE6BA..0x1EE6D6
  if (s === 6) return { state: 6, quit: frontEndQuitTail(m, ctx, state, hooks).quit }; // F10: head 0x1EB8D7 with EAX = 6 (hooks.head)
  return null;
}

// 0x1EBC66..0x1EBE16: dispatcher exit for state 6 ("LOGGING OUT"); returns
// AL = 1, so 0x1C4210 returns at 0x1C4223 and main shuts down (0x1DB9D2..,
// not ported). The exit text and present are render.js logoutFrame.
export function frontEndExit(m, ctx) {
  gate(m, 0x1eb8d7); // [WF] build verdict (verdicts.js): dispatcher loop, not the title prologue
  // [WF] DD 0x1EEAE1..0x1EED0C: the same writes ([0x20C8E0] = 1, [0x20C8D8] = 0, LOGGING OUT text with
  // 0x1EFEE0/0x1EFF30 and the present 0x1EEDB0 (the network-flag variant draws two texts), frees
  // 0x1D0270(0x21821C) and, with [0x21DB5B], 0x1D0270(0x2183A8), [0x2219B5] := [0x21DB46], AL = the quit flag). // DD exit 0x1EEAE1..0x1EED0C: only the team ACCEPT exit (screens.js teamAccept) is
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1EBC79
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EBC83
  // [WF] MAIN 0x1EBC88..0x1EBDD8 text (LOGGING OUT for state 6) + 0x1EBEC0 present
  free1CECD0(m, ctx, m.g.x20f9b4); // [WF] MAIN 0x1EBDDD..0x1EBDE2
  if (m.u8(m.g.x214b7a) !== 0) free1CECD0(m, ctx, m.g.x20fb40); // [WF] MAIN 0x1EBDE7..0x1EBDF9
  heapSettle(m, ctx);
  m.setU8(m.g.x218135, m.u8(m.g.x214b65)); // [WF] MAIN 0x1EBE01..0x1EBE06
  return 1; // [WF] MAIN 0x1EBE0B AL = [ESP+0xC]
}

// ------------------------------------------------------------ text field 0x1ED0F0
// f: { str: {u8(i), setU8(i, v)} (offset from the string), pos, active:
// {get(), set(v)} (16-bit words), window, maxLen, upper } -> { ret, view }.
// view = what 0x1ED31E..0x1ED4BC draws: { text, pos, active, colour, frame }.
export function textField1ED0F0(m, ctx, f, frame) {
  const str = f.str;
  let len = 0; // DI
  while (str.u8(len) !== 0) len = (len + 1) & 0xffff; // [WF] MAIN 0x1ED10C..0x1ED11B
  if (len < f.pos.get()) f.pos.set(len); // [WF] MAIN 0x1ED11D..0x1ED122
  let ret = 0; // [WF] MAIN 0x1ED131
  if (f.active.get() !== 0) { // [WF] MAIN 0x1ED135
    const al = int16(ctx); // [WF] MAIN 0x1ED13E 0x203D2A
    if (al !== 0 && al >= 0x20 && len < f.maxLen) { // [WF] MAIN 0x1ED145..0x1ED152
      let ch = al;
      if (al >= 0x61 && al <= 0x7a && f.upper) ch = al - 0x20; // [WF] MAIN 0x1ED154..0x1ED166
      const p = f.pos.get();
      for (let i = len; i >= p; i--) str.setU8(i + 1, str.u8(i)); // [WF] MAIN 0x1ED169..0x1ED184
      str.setU8(p, ch); // [WF] MAIN 0x1ED186
      f.pos.set((p + 1) & 0xffff); // [WF] MAIN 0x1ED188
    }
    ret = 1; // [WF] MAIN 0x1ED18B..0x1ED190
    const p = f.pos.get();
    switch (m.u8(m.g.x2093ae)) { // [WF] MAIN 0x1ED194..0x1ED1DA
      case 0x1c: f.active.set(0); m.setU8(m.g.x2122d0, 0); break; // [WF] MAIN 0x1ED1DF..0x1ED1ED ENTER
      case 0x47: f.pos.set(0); m.setU8(m.g.x2122fb, 0); break; // [WF] MAIN 0x1ED1F8..0x1ED1FF HOME
      case 0x4f: f.pos.set(len); m.setU8(m.g.x212303, 0); break; // [WF] MAIN 0x1ED20A..0x1ED20F END (length before the insert)
      case 0x4b: if (p !== 0) f.pos.set(p - 1); m.setU8(m.g.x2122ff, 0); break; // [WF] MAIN 0x1ED21A..0x1ED22A LEFT
      case 0x4d: if (len > p) f.pos.set((p + 1) & 0xffff); m.setU8(m.g.x212301, 0); break; // [WF] MAIN 0x1ED235..0x1ED246 RIGHT
      case 0x53: // [WF] MAIN 0x1ED251..0x1ED297 DEL (CTRL [0x2122D1]: cut the rest)
        if (len > p) {
          if (m.u8(m.g.x2122d1) !== 0) str.setU8(p, 0);
          else for (let i = p; str.u8(i) !== 0; i++) str.setU8(i, str.u8(i + 1));
        }
        m.setU8(m.g.x212307, 0);
        break;
      case 0x0e: // [WF] MAIN 0x1ED2A2..0x1ED302 BACKSPACE (CTRL: delete everything before the cursor)
        if (p !== 0) {
          if (m.u8(m.g.x2122d1) !== 0) {
            for (let s = p, d = 0; ; s++, d++) { const c = str.u8(s); str.setU8(d, c); if (c === 0) break; }
            f.pos.set(0);
          } else {
            for (let i = p - 1; str.u8(i) !== 0; i++) str.setU8(i, str.u8(i + 1));
            f.pos.set((p - 1) & 0xffff);
          }
        }
        m.setU8(m.g.x2122c2, 0);
        break;
      default: ret = 0; // [WF] MAIN 0x1ED309
    }
  }
  m.setU8(m.g.x2093ae, 0); // [WF] MAIN 0x1ED30F..0x1ED311 (also when inactive)
  // view: [WF] MAIN 0x1ED317..0x1ED3ED window copy and colour
  let start = s16(f.pos.get() - f.window);
  if (start < 0) start = 0;
  let text = "";
  for (let i = start; text.length < f.window; i++) { const c = str.u8(i); if (c === 0) break; text += String.fromCharCode(c); }
  const active = f.active.get();
  const colour = active === 0 ? 0 : frame & 4 ? 0x58 : 0xfc;
  return { ret, view: { text, pos: f.pos.get(), active, colour } };
}
// Accessors for 0x1ED0F0 arguments.
export const regionString = (m, a) => ({ u8: (i) => m.u8(a + i), setU8: (i, v) => m.setU8(a + i, v & 0xff) });
export const bufferString = (b) => ({ u8: (i) => b[i] ?? 0, setU8: (i, v) => { b[i] = v & 0xff; } });
const regionWord = (m, a) => ({ get: () => m.u16(a), set: (v) => m.setU16(a, v & 0xffff) });
const localWord = (o, k) => ({ get: () => o[k] & 0xffff, set: (v) => { o[k] = v & 0xffff; } });
const bufText = (b) => { let s = ""; for (let i = 0; b[i]; i++) s += String.fromCharCode(b[i]); return s; };
function bufFrom(m, a, n = 20) { // sprintf(buf, "%s", a) into a 20-byte stack buffer (capped; the original is unbounded)
  const b = new Uint8Array(n);
  for (let i = 0; i < n - 1; i++) { const c = m.u8(a + i); b[i] = c; if (c === 0) break; }
  return b;
}
function bufCopy(dst, src) { for (let i = 0; i < dst.length; i++) { dst[i] = src[i] ?? 0; if (!src[i]) break; } } // 0x1F11BF between stack buffers
function bufToRegion(m, a, b) { for (let i = 0; ; i++) { const c = b[i] ?? 0; m.setU8(a + i, c); if (c === 0) return; } } // 0x1F11BF into the record

// ------------------------------------------------------------ cheats 0x1D7F40
const stricmp0 = (m, a, s) => { // 0x1F17CE (case-insensitive strcmp) == 0
  for (let i = 0; ; i++) {
    let x = m.u8(a + i), y = i < s.length ? s.charCodeAt(i) : 0;
    if (x >= 0x41 && x <= 0x5a) x += 0x20;
    if (y >= 0x41 && y <= 0x5a) y += 0x20;
    if (x !== y) return false;
    if (y === 0) return true;
  }
};
export function cheats1D7F40(m, ctx) {
  gate(m, 0x1d7f40); // [WF] build verdict (verdicts.js)
  m.setU8(m.g.x2093ca, 0); m.setU8(m.g.x214b82, 0); m.setU8(m.g.x214b73, 0); m.setU8(m.g.x214b78, 0); // [WF] MAIN 0x1D7F50..0x1D7F62
  const r = recOf(m);
  const named = (a) => stricmp0(m, r + 0x23, cstring(m, a)) || stricmp0(m, r + 0x11, cstring(m, a)); // company, then player name
  // DD 0x1DA210: the same six tests (DD 0x1DA217..0x1DA22B clear the same four flags; the third name is
  // "JOLLY WOLLY"), and every cheat also clears the DD-only dword [0x20CB94] (DD 0x1DA289, 0x1DA2E7,
  // 0x1DA344, 0x1DA3B3, 0x1DA435, 0x1DA5E6).
  const hit = (a) => { const y = named(a); if (y && m.build.id === "dd") setU32(m, m.dg.d20cb94, 0); return y; };
  if (hit(m.g.x2041d0)) m.setU8(m.g.x2093ca, 1); // [WF] MAIN 0x1D7F86..0x1D7FD5 "NUK THEM"; DD 0x1DA27F..0x1DA289
  if (hit(m.g.x2041dc)) m.setU8(m.g.x214b82, 1); // [WF] MAIN 0x1D8001..0x1D8050 "WATCH THE CLOCK"; DD 0x1DA2DD..0x1DA2E7
  if (hit(m.g.x2041ec)) m.setU8(m.g.x214b78, 1); // [WF] MAIN 0x1D807C..0x1D80CB "DO IT AGAIN" (DD "JOLLY WOLLY" 0x1DA33B)
  if (hit(m.g.x2041f8)) { m.setU8(m.g.x214b73, 1); setU32(m, r, 0x5f5e100); } // [WF] MAIN 0x1D80F7..0x1D816D "ROB A BANK"; DD 0x1DA398..0x1DA3B9
  if (hit(m.g.x204204)) { // [WF] MAIN 0x1D819C..0x1D835A "TO THE TOP"; DD 0x1DA411..0x1DA576
    m.setU8(m.g.x2093ca, 1); m.setU8(m.g.x214b73, 1); setU32(m, r, 0x5f5e100); // [WF] MAIN 0x1D81EF..0x1D8224
    completeResearch(m); // [WF] MAIN 0x1D822A..0x1D835A
  }
  if (hit(m.g.x204210)) { // [WF] MAIN 0x1D8385..0x1D86D4 "COOPER TEAM"; DD 0x1DA5CE..0x1DA8A1
    m.setU8(m.g.x2093ca, 1); m.setU8(m.g.x214b73, 1); setU32(m, r, 0x5f5e100); // [WF] MAIN 0x1D83EF..0x1D840B
    completeResearch(m); // [WF] MAIN 0x1D8411..0x1D8544 (same loops as TO THE TOP)
    const p = Math.imul(m.i16(m.g.x214b46), REC_SIZE(m));
    const kit = m.build.id === "dd" ? [6, 6, 1, 0xc, 3, 3, 3, 3] // [WF] DD 0x1DA77B..0x1DA896 slot ids
      : [6, 6, 1, 0xc, 0x11, 0x11, 7, 7]; // [WF] MAIN 0x1D85AF..0x1D86C9 slot ids
    for (let a = 0; a < 0x12; a++) { // [WF] MAIN 0x1D854A / 0x1D86C8..0x1D86D4
      const s = p + 40 * a;
      const name = pickName1D7570(m); // [WF] MAIN 0x1D8560 (RNG)
      // BUILD: stride
      m.setU8((m.g.x2124cc + 0x11d) + s, name); // [WF] MAIN 0x1D85A4
      // BUILD: stride
      m.setU16((m.g.x2124cc + 0x11e) + s, 0x10); // [WF] MAIN 0x1D85B4
      // BUILD: stride
      m.setU16((m.g.x2124cc + 0x120) + s, 0x1fff); // [WF] MAIN 0x1D85C5
      for (let k = 0; k < 8; k++) { // slot k: id -> +0x2125F3, max ammo word [0x20E76A + 2 id] -> +0x2125F1
        // BUILD: stride
        m.setU16((m.g.x2124cc + 0x127) + s + 4 * k, kit[k]);
        // BUILD: stride
        m.setU16((m.g.x2124cc + 0x125) + s + 4 * k, m.u16(m.g.x20e76a + 2 * kit[k]));
      }
    }
  }
}
// Research tables set to "complete" (TO THE TOP / COOPER TEAM).
function completeResearch(m) {
  for (let i = 0; i < 0x12; i++) { // [WF] MAIN 0x1D8230..0x1D829D table 0x2097B0 (18 x 0x1EB)
    const e = Math.imul(i, 0x1eb);
    m.setU16(m.g.x2097b8 + e, 0x960); // [WF] MAIN 0x1D823F
    for (let j = 0; j < 10; j++) for (let b = 0; b < 0x18; b++) m.setU16(m.g.x2097ba + e + 48 * j + 2 * b, 0); // [WF] MAIN 0x1D8283
  }
  for (let k = 0; k < 0x14; k++) { // [WF] MAIN 0x1D82B0..0x1D835A table 0x20BC24 (20 x 0x1F5)
    const e = Math.imul(k, 0x1f5);
    if (m.u8(m.g.x20bc24 + e) === 0xfe) continue; // [WF] MAIN 0x1D82BA
    m.setU16(m.g.x20bc35 + e, 0x960); // [WF] MAIN 0x1D82CE
    for (let j = 0; j < 10; j++) for (let b = 0; b < 0x18; b++) m.setU16(m.g.x20bc37 + e + 48 * j + 2 * b, 0); // [WF] MAIN 0x1D8316
    m.setU8(m.g.x20be18 + e, m.u8(m.g.x20f860 + k)); // [WF] MAIN 0x1D832D..0x1D8339
    const c = i32(m, m.g.x20bc25 + e);
    if (c < 0) setU32(m, m.g.x20bc25 + e, -c); // [WF] MAIN 0x1D833F..0x1D8347
  }
}

// ------------------------------------------------------------ research commit 0x1EA1C0
// One implementation: research-commit.js (drafts/team2 and drafts/menus2 had
// one each, with the same rules).
export const research1EA1C0 = run1EA1C0;

// ------------------------------------------------------------ save files 0x1EC380 / 0x1EC450 / 0x1EC570
// File layout ("c:/synd/save/%02.2d.gam", 0x20F9A0 + 0x207D20): name, then 7 ranges.
// BUILD: stride (player block length 8 x 0x417)
export const saveRanges = (g) => [[g.x2124cc, 0x20b8], [g.x2093cc, 0x1f4], [g.x20bc24, 0x2724], [g.x2097b0, 0x2286], [g.x2095c4, 0x1e9], [g.x214ad4, 4]];
export const SAVE_SIZE = 0x14 + saveRanges(base.g).reduce((s, r) => s + r[1], 0); // 28,247
export const savePath = (slot) => `c:/synd/save/${String(slot).padStart(2, "0")}.gam`; // 0x1F0DE2 sprintf
function saves(ctx) { return ctx.saves ?? { read: () => null, write: () => false }; } // no provider: every open fails (empty save dir)
// A failed open(name, 0x202) (0x1CF110 -> Watcom open 0x1F0E80: INT 21h AH=3Dh
// CF set, no O_CREAT -> 0x1F0F31 -> 0x1F2DA1(AX)): the DOS error code goes to
// _doserrno [0x215E70] and its errno translation to [0x215E6C]. The DOS error
// is environment: the provider's dosError(slot), else 2 (file not found).
function openFailed(m, ctx, slot) {
  const err = (saves(ctx).dosError?.(slot) ?? 2) & 0xffff; // AX
  setU32(m, m.g.x215e70, err & 0xff); // [WF] MAIN 0x1F2DA6..0x1F2DB1 (MOVZX of BL)
  let e;
  if (err >= 0x100) e = (err >>> 8) & 0xff; // [WF] MAIN 0x1F2DF5..0x1F2DFB
  else {
    let bl = err & 0xff;
    if (m.u8(m.g.x210312) >= 3) { // [WF] MAIN 0x1F2DBC..0x1F2DDC DOS major version >= 3
      if (bl === 0x50) bl = 0xe;
      else if (bl >= 0x22) bl = 0x13;
      else if (bl >= 0x20) bl = 5;
    }
    if (bl > 0x13) bl = 0x13; // [WF] MAIN 0x1F2DDE..0x1F2DE3
    e = (m.u8(m.g.x210044 + bl) << 24) >> 24; // [WF] MAIN 0x1F2DE5..0x1F2DF0 MOVSX table byte
  }
  setU32(m, m.g.x215e6c, e); // [WF] MAIN 0x1F2E01..0x1F2E06 errno
}
// Watcom read(fd, dst, n) over a file image: copies min(n, rest), returns the count.
function reader(bytes) { let pos = 0; return (m, dst, n) => { const k = Math.max(0, Math.min(n, bytes.length - pos)); for (let i = 0; i < k; i++) m.setU8(dst + i, bytes[pos + i]); pos += k; return k; }; }
// 0x1EC570(dst, slot): slot name for the list.
// DD 0x1EF4E0(dst, flag, slot): the same, plus a 4-byte read after the name into *flag (a
// stack local of the caller: dispatcher 0x1EE921 / load-save 0x1DD7B5, dead stack below the
// compared region) and *flag := 2 for an empty slot (0x1EF564..0x1EF568): ddsave.js returns it.
// Providers get the file path as a second argument (DD: c:/synd/save2/NN.gam).
export function slotName1EC570(m, ctx, dst, slot) {
  if (m.build.id === "dd") // [WF] DD 0x1EF4E0 (ddsave.js)
    return slotName1EF4E0(m, { read: (sl, p) => saves(ctx).read(sl, p), fail: (sl) => openFailed(m, ctx, sl), reader }, dst, slot, (d) => strcpy(m, d, strOf(m, m.g.x208750)));
  m.setU8(dst, 0); // [WF] MAIN 0x1EC58D
  const f = saves(ctx).read(slot, savePath(slot)); // [WF] MAIN 0x1EC590..0x1EC5AC open mode 0x202 (failure: <= 0)
  if (f) reader(f)(m, dst, 0x14); // [WF] MAIN 0x1EC5B0..0x1EC5C2
  else openFailed(m, ctx, slot); // [WF] MAIN 0x1EC5A2 open -> -1
  if (m.u8(dst) === 0) strcpy(m, dst, strOf(m, m.g.x208750)); // [WF] MAIN 0x1EC5C5..0x1EC5DB "EMPTY"
  m.setU8(dst + 0x13, 0); // [WF] MAIN 0x1EC5E3
}
// 0x1EC380(slot): load. The name goes to 0x2124CC first and is overwritten.
export function load1EC380(m, ctx, slot) {
  if (m.build.id === "dd") return load1EF270(m, { read: (sl, p) => saves(ctx).read(sl, p), fail: (sl) => openFailed(m, ctx, sl), reader }, slot); // [WF] DD 0x1DDB06 CALL 0x1EF270 (ddsave.js)
  const f = saves(ctx).read(slot, savePath(slot)); // [WF] MAIN 0x1EC398..0x1EC3B6
  if (!f) { openFailed(m, ctx, slot); return false; } // [WF] MAIN 0x1EC3AA open -> -1, 0x1EC3B6 JLE
  const rd = reader(f);
  // BUILD: stride
  rd(m, m.g.x2124cc, 0x14); // [WF] MAIN 0x1EC3BC..0x1EC3C4
  for (const [a, n] of saveRanges(m.g)) rd(m, a, n); // [WF] MAIN 0x1EC3CC..0x1EC433
  return true;
}
// 0x1EC450(name, slot): save. Takes 10 % off the money above 30000 first.
export function save1EC450(m, ctx, name, slot) {
  if (m.build.id === "dd") return save1EF390(m, { write: (sl, b, p) => saves(ctx).write(sl, b, p) }, name, slot); // [WF] DD 0x1DDB3C CALL 0x1EF390 (ddsave.js)
  const r = recOf(m); // [WF] MAIN 0x1EC456..0x1EC474
  const money = u32(m, r);
  if (money > 0x7530) setU32(m, r, money - Math.trunc((Math.imul(money, 10) >>> 0) / 100)); // [WF] MAIN 0x1EC47E..0x1EC49A (32-bit wrap, unsigned DIV)
  const out = new Uint8Array(SAVE_SIZE);
  let o = 0;
  const put = (a, n) => { for (let i = 0; i < n; i++) out[o++] = m.u8(a + i); };
  put(name, 0x14); // [WF] MAIN 0x1EC4D8..0x1EC4E0
  for (const [a, n] of saveRanges(m.g)) put(a, n); // [WF] MAIN 0x1EC4E8..0x1EC54F
  return saves(ctx).write(slot, out, savePath(slot)); // [WF] MAIN 0x1EC4B4..0x1EC4D2 open 0x222 (creat 0x1C0, binary), write 0x1CF1B0
}
// Providers. memorySaves: Map slot -> bytes. storageSaves: any {getItem,setItem}
// (browser localStorage / an IndexedDB-backed shim), base64 of the exact bytes.
export function memorySaves(map = new Map()) {
  return { map, read: (slot) => map.get(slot) ?? null, write: (slot, bytes) => { map.set(slot, Uint8Array.from(bytes)); return true; } };
}
const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i] << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    s += B64[n >> 18] + B64[(n >> 12) & 63] + (i + 1 < bytes.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? B64[n & 63] : "=");
  }
  return s;
}
function unb64(s) {
  const clean = s.replace(/=+$/, "");
  const out = new Uint8Array(Math.trunc((clean.length * 3) / 4));
  let o = 0, acc = 0, bits = 0;
  for (const ch of clean) { acc = (acc << 6) | B64.indexOf(ch); bits += 6; if (bits >= 8) { bits -= 8; out[o++] = (acc >> bits) & 0xff; } }
  return out;
}
export function storageSaves(storage, prefix = "synd-save/") {
  return {
    read: (slot, path) => { const v = storage.getItem(prefix + (path ?? savePath(slot))); return v === null || v === undefined ? null : unb64(v); },
    write: (slot, bytes, path) => { storage.setItem(prefix + (path ?? savePath(slot)), b64(bytes)); return true; }, // path: the build's file name (DD c:/synd/save2/NN.gam, ddsave.js)
  };
}

// ------------------------------------------------------------ configure company 0x1CB5F0
// Locals ([ESP+k], stack: dead-stack exclusion) live in session.configure.
function configureEnter(m, ctx) {
  const r = recOf(m);
  const L = {
    mode: 0, pos1: 0, act1: 0, pos2: 0, act2: 0, frame: 0, // [WF] MAIN 0x1CB605..0x1CB62E [E0],[B4],[BC],[B8],[C0],[D0]
    saved7C: m.u8(m.g.x214b7c), // [WF] MAIN 0x1CB5FA / 0x1CB642 [C4]
    colour0: m.u8(r + 0xf), // [WF] MAIN 0x1CB668..0x1CB673 [C8]
    colour: m.u8(r + 0xf), colourEdit: m.u8(r + 0xf), // [WF] MAIN 0x1CB6D4..0x1CB6E1 [DC],[CC]
    logo: m.u8(r + 0x10), logoEdit: m.u8(r + 0x10), // [WF] MAIN 0x1CB6E8 / 0x1CB704..0x1CB70B [D8],[D4]
    name: bufFrom(m, r + 0x11), nameEdit: bufFrom(m, r + 0x11), // [WF] MAIN 0x1CB6F6..0x1CB750 [A0],[8C] sprintf "%s"
    company: bufFrom(m, r + 0x23), companyEdit: bufFrom(m, r + 0x23), // [WF] MAIN 0x1CB77D..0x1CB7C9 [78],[64]
    exit: false, draw: null,
  };
  m.setU8(m.g.x214b7c, 1); // [WF] MAIN 0x1CB635 (INT 9 chains to the BIOS)
  // [WF] MAIN 0x1CB662..0x1CB6B1 open/read data/mconscr.dat (0xFA00 raw bytes) into [0x2093A0]: background (heap)
  fe(ctx).session.configure = L;
}
const inBox = (x, y, x0, x1, y0, y1) => x > x0 && x < x1 && y > y0 && y < y1; // CMP / JNA / JNC chains
// One iteration from 0x1CB7D9 to the next. Returns true when the loop exits
// (call configureExit next), else null.
export function configureFrame(m, ctx, events = []) {
  gate(m, 0x1cb5f0); // [WF] build verdict (verdicts.js)
  const L = fe(ctx).session.configure;
  if (!L) throw new Unported(0x1cb5f0, "configure locals missing (enter through enterState(1))");
  applyEvents(m, ctx, events);
  let bl = L.mode; // [WF] MAIN 0x1CB80B
  const draw = { mode: L.mode, colour: L.colour, logo: L.logo, colourEdit: L.colourEdit, logoEdit: L.logoEdit,
    company: bufText(L.company), name: bufText(L.name), field: null };
  // [WF] MAIN 0x1CB7D9..0x1CB8D5 drawing (render.js configureFrame)
  if (L.mode === 2 || L.mode === 3) { // [WF] MAIN 0x1CB8DD..0x1CB9F9 text field at (0x136, 0x52)
    const two = L.mode === 2;
    const before = two ? L.act1 : L.act2; // SI = active word before the call
    const r = textField1ED0F0(m, ctx, {
      str: bufferString(two ? L.nameEdit : L.companyEdit), pos: localWord(L, two ? "pos1" : "pos2"), active: localWord(L, two ? "act1" : "act2"),
      window: 0x10, maxLen: 0x10, upper: 1,
    }, L.frame);
    draw.field = r.view;
    if (before === 1 && (two ? L.act1 : L.act2) === 0) { // [WF] MAIN 0x1CB93C..0x1CB967 / 0x1CB9CC..0x1CB9F1 ENTER in the field
      if (two) bufCopy(L.name, L.nameEdit); else bufCopy(L.company, L.companyEdit);
      bl = 0;
    }
  }
  // [WF] MAIN 0x1CB9FE..0x1CBC33 hover sprites/texts (drawing)
  L.mode = bl; // [WF] MAIN 0x1CBC36..0x1CBC3F
  L.draw = draw;
  cursorDraw(m); // [WF] MAIN 0x1CBC46
  cursorDone(m); // [WF] MAIN 0x1CBC50
  if (m.u8(m.g.x2122d0) !== 0 && L.mode === 1) { // [WF] MAIN 0x1CBC55..0x1CBC8C ENTER in COLOUR AND LOGO
    L.logo = L.logoEdit; L.colour = L.colourEdit;
    m.setU8(m.g.x2122d0, 0);
    L.mode = 0;
  }
  const lx = () => m.u16(m.g.x214b52), ly = () => m.u16(m.g.x214b54);
  if ((m.u8(m.g.x214b6f) !== 0 && inBox(lx(), ly(), 0x2e, 0x90, 0x15a, 0x172)) || m.u8(m.g.x2122d0) !== 0) { // [WF] MAIN 0x1CBC93..0x1CBCCE ACCEPT
    if (L.act2 !== 0 || L.act1 !== 0) m.setU8(m.g.x2122d0, 0); // [WF] MAIN 0x1CBCD4..0x1CBCEC / 0x1CBE25
    else { // [WF] MAIN 0x1CBCF2..0x1CBE21 commit to the player record
      const p = m.u16(m.g.x214b46), r = recOf(m);
      m.setU8(r + 0xf, L.colour); // [WF] MAIN 0x1CBD19 0x2124DB
      m.setU8(r + 0x10, L.logo); // [WF] MAIN 0x1CBD26 0x2124DC
      bufToRegion(m, r + 0x23, L.company); // [WF] MAIN 0x1CBD2C..0x1CBD3A company
      bufToRegion(m, r + 0x11, L.name); // [WF] MAIN 0x1CBD3F..0x1CBD73 name
      if (L.colour0 !== m.u8(r + 0xf)) // [WF] MAIN 0x1CBD9B..0x1CBDA8 colour changed: give the old one to its owner
        for (let c = 0; c < 8; c++) { // [WF] MAIN 0x1CBDB0..0x1CBE1F
          if (c === p) continue; // CMP AX,DX (16-bit)
          // BUILD: stride
          if (m.u8(m.g.x2124cc + REC_SIZE(m) * c + 0xf) === m.u8(r + 0xf)) { m.setU8(m.g.x2124cc + REC_SIZE(m) * c + 0xf, L.colour0); break; } // [WF] MAIN 0x1CBE12
        }
      L.exit = true; // [WF] MAIN 0x1CBE21 BH = 1
    }
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1CBE2F
  }
  if ((m.u8(m.g.x214b6f) !== 0 && inBox(lx(), ly(), 0x1f4, 0x256, 0x15a, 0x172)) || m.u8(m.g.x2122b5) !== 0) { // [WF] MAIN 0x1CBE35..0x1CBE71 MENU / ESC
    L.exit = true; // [WF] MAIN 0x1CBE73 (ESC key byte is left set)
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1CBE77
  }
  if (m.u8(m.g.x214b6f) !== 0) { // [WF] MAIN 0x1CBE7C
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1CBE8B
    const x = lx(), y = ly();
    let dl = L.mode; // [WF] MAIN 0x1CBE91; table 0x1CB5E0
    if (L.mode === 0) { // [WF] MAIN 0x1CBEAD..0x1CBF38
      if (x > 0x144 && x < 0x242) {
        if (y > 0x40 && y < 0x56) dl = 1;
        else if (y > 0x58 && y < 0x6e) { dl = 3; L.act2 = 1; }
        else if (y > 0x70 && y < 0x86) { dl = 2; L.act1 = 1; }
      }
    } else if (L.mode === 1) { // [WF] MAIN 0x1CBF3D..0x1CC073 arrows
      if (inBox(x, y, 0x198, 0x1b4, 0x38, 0x4c)) L.colourEdit = L.colourEdit === 0 ? 7 : L.colourEdit - 1;
      if (inBox(x, y, 0x1b6, 0x1d2, 0x38, 0x4c)) { L.colourEdit = (L.colourEdit + 1) & 0xff; if (L.colourEdit > 7) L.colourEdit = 0; }
      if (inBox(x, y, 0x198, 0x1b4, 0x5a, 0x6e)) L.logoEdit = L.logoEdit === 0 ? 0x27 : L.logoEdit - 1;
      if (inBox(x, y, 0x1b4, 0x1d2, 0x5a, 0x6e)) { L.logoEdit = (L.logoEdit + 1) & 0xff; if (L.logoEdit > 0x27) L.logoEdit = 0; }
    } else if (L.mode === 2) { if (inBox(x, y, 0x14c, 0x234, 0x4a, 0xc4)) L.act1 = 1; } // [WF] MAIN 0x1CC078..0x1CC0A7
    else if (L.mode === 3) { if (inBox(x, y, 0x14c, 0x234, 0x4a, 0xc4)) L.act2 = 1; } // [WF] MAIN 0x1CC0B4..0x1CC0DF
    if (L.mode !== 0) { // [WF] MAIN 0x1CC0EA..0x1CC1E9
      if (inBox(x, y, 0x122, 0x1a2, 0x78, 0x90)) { // OK
        if (L.mode === 1) { L.logo = L.logoEdit; L.colour = L.colourEdit; } // [WF] MAIN 0x1CC147..0x1CC15C
        else if (L.mode === 3) bufCopy(L.company, L.companyEdit); // [WF] MAIN 0x1CC165..0x1CC180
        else if (L.mode === 2) bufCopy(L.name, L.nameEdit); // [WF] MAIN 0x1CC170..0x1CC180
        L.mode = 0; L.act2 = 0; L.act1 = 0; // [WF] MAIN 0x1CC188..0x1CC19C
      }
      if (inBox(x, y, 0x1da, 0x25a, 0x78, 0x90)) { L.mode = 0; L.act2 = 0; L.act1 = 0; } // [WF] MAIN 0x1CC1A3..0x1CC1E2 CANCEL
    } else L.mode = dl; // [WF] MAIN 0x1CC1EB
  }
  L.frame = (L.frame + 1) & 0xff; // [WF] MAIN 0x1CC1F2
  return L.exit ? true : null; // [WF] MAIN 0x1CC1F9
}
// 0x1CC201..0x1CC266, then the dispatcher: returns 0 (main menu; 0x1EBB50,
// 0x1EBC1D: prev 1 != 0 -> 0x1EBF20(0), i.e. enterState(m, ctx, 0)).
export function configureExit(m, ctx) {
  gate(m, 0x1cb5f0); // [WF] build verdict (verdicts.js)
  const L = fe(ctx).session.configure;
  if (m.build.id === "dd") { // [WF] DD 0x1CD912..0x1CD97C: player record -> record 8 (0x21D634): colour, logo, company, name
    const r = recOf(m), r8 = m.g.x2124cc + 8 * REC_SIZE(m);
    m.setU8(r8 + 0xf, m.u8(r + 0xf)); // [WF] DD 0x1CD925 [0x21D643]
    m.setU8(r8 + 0x10, m.u8(r + 0x10)); // [WF] DD 0x1CD93F [0x21D644]
    strcpy(m, r8 + 0x23, r + 0x23); // [WF] DD 0x1CD939..0x1CD945 strcpy 0x1F419F (= base 0x1F11BF) to 0x21D657
    strcpy(m, r8 + 0x11, r + 0x11); // [WF] DD 0x1CD962..0x1CD977 to 0x21D645
  }
  m.setU8(m.g.x214b7c, L.saved7C); // [WF] MAIN 0x1CC214; DD 0x1CD994
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1CC224
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1CC22B
  outFlic(m, ctx, m.g.x20408c, 18); // [WF] MAIN 0x1CC208..0x1CC242 "data/mconfout.dat"
  // [WF] MAIN 0x1CC24A 0x1EBE70
  setU32(m, m.g.x20909c, 0); // [WF] MAIN 0x1CC251
  cheats1D7F40(m, ctx); // [WF] MAIN 0x1CC257
  fe(ctx).session.configure = null;
  return 0;
}

// ------------------------------------------------------------ load / save 0x1DAF20
// LS_BUTTONS = g.x20f7ac // 13 records + end id 0xD: 0..9 slots, 10 MENU (ESC), 11 LOAD, 12 SAVE
const SLOT = (m, s) => m.g.x208c78 + 8 * s; // +0 u16 cursor, +2 u16 active, +4 u32 name pointer (0x208CC8 + 25 s)
// DD 0x1DD720: same locals and writes (button 0xD, exit flag, return 2, counter; slot words
// 0x20C4B4/6, latches, [0x21DB5E] saved and set 1, 0x1EF4E0 per slot); DD keeps a per-slot flag
// array on its stack (0x1DD77F, 0x1DD7B5, 0x1DDB38) that no data byte depends on.
function loadSaveEnter(m, ctx) {
  const L = { btn: 0xd, exit: 0, ret: 2, counter: 0, saved7C: m.u8(m.g.x214b7c), draw: null }; // [WF] MAIN 0x1DAF27..0x1DAF3A
  for (let i = 0; i < 10; i++) { m.setU16(SLOT(m, i) + 2, 0); m.setU16(SLOT(m, i), 0); } // [WF] MAIN 0x1DAF40..0x1DAF61
  m.setU8(m.g.x214b6f, 0); m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1DAF65..0x1DAF6D
  m.setU8(m.g.x214b7c, 1); // [WF] MAIN 0x1DAF7E
  for (let i = 0; i < 10; i++) slotName1EC570(m, ctx, u32(m, SLOT(m, i) + 4), i); // [WF] MAIN 0x1DAF90..0x1DAFAB
  // [WF] MAIN 0x1DAFAD..0x1DAFBC title "LOAD-SAVE GAME" into the background (0x1ECA90)
  fe(ctx).session.loadSave = L;
}
// One iteration 0x1DAFD4..0x1DB2F1. Returns true when the loop exits.
// [WF] DD 0x1DD800..0x1DDB6E: counter, drawing (0x1EFAA0/0x1EFF30, no data writes), name field
// 0x1F00C0 (= 0x1ED0F0, same arguments), hit tests 0x1D90B0 on 0x218014 (= g.x20f7ac), slot select
// 0x1DDAAF, MENU 0x1DDAE9 (exit, return 0), LOAD 0x1DDAF6 / SAVE 0x1DDB19 (load1EC380 / save1EC450
// throw on DD), button reset 0x1DDB4F, cursor 0x1F870E/0x1F8789.
export function loadSaveFrame(m, ctx, events = []) {
  gate(m, 0x1daf20); // [WF] build verdict (verdicts.js)
  const L = fe(ctx).session.loadSave;
  if (!L) throw new Unported(0x1daf20, "load/save locals missing (enter through enterState(3))");
  applyEvents(m, ctx, events);
  L.counter = (L.counter + 1) & 0xffff; // [WF] MAIN 0x1DAFD4
  // [WF] MAIN 0x1DAFD8..0x1DB178 drawing: background, LOAD/SAVE labels, MENU, 10 slot names
  const draw = { names: Array.from({ length: 10 }, (_, i) => cstring(m, u32(m, SLOT(m, i) + 4))), slot: m.u8(m.g.x208dc2), field: null };
  const slot = m.u8(m.g.x208dc2);
  if (slot < 10) { // [WF] MAIN 0x1DB17A..0x1DB1EE name field
    const r = textField1ED0F0(m, ctx, {
      str: regionString(m, u32(m, SLOT(m, slot) + 4)), pos: regionWord(m, SLOT(m, slot)), active: regionWord(m, SLOT(m, slot) + 2),
      window: 0x14, maxLen: 0x14, upper: 1,
    }, L.counter & 0xff);
    draw.field = r.view;
  }
  L.draw = draw;
  if (m.u8(m.g.x214b6f) !== 0) { m.setU8(m.g.x214b6f, 0); L.btn = hit1D6E50(m, m.g.x20f7ac, 1, 0xd); } // [WF] MAIN 0x1DB1F6..0x1DB218
  if (L.btn === 0xd) L.btn = hit1D6E50(m, m.g.x20f7ac, 0, 0xd); // [WF] MAIN 0x1DB21C..0x1DB234 (ESC -> 10)
  const b = L.btn; // jump table 0x1DAEE0
  if (b < 10) { // [WF] MAIN 0x1DB251..0x1DB283 select a slot
    const old = m.u8(m.g.x208dc2);
    if (old < 10) m.setU16(SLOT(m, old) + 2, 0);
    m.setU8(m.g.x208dc2, b);
    m.setU16(SLOT(m, b) + 2, 1);
  } else if (b === 10) { L.exit = 1; L.ret = 0; } // [WF] MAIN 0x1DB285..0x1DB289 MENU / ESC
  else if (b === 11) { // [WF] MAIN 0x1DB28F..0x1DB2AE LOAD
    if (m.u8(m.g.x208dc2) < 10) { load1EC380(m, ctx, m.u8(m.g.x208dc2)); L.exit = 1; }
    L.ret = 0; // [WF] MAIN 0x1DB2D6
  } else if (b === 12) { // [WF] MAIN 0x1DB2B0..0x1DB2D2 SAVE
    const s = m.u8(m.g.x208dc2);
    if (s < 10) { save1EC450(m, ctx, u32(m, SLOT(m, s) + 4), s); L.exit = 1; }
    L.ret = 0;
  }
  L.btn = 0xd; // [WF] MAIN 0x1DB2D8
  cursorDraw(m); // [WF] MAIN 0x1DB2DD
  cursorDone(m); // [WF] MAIN 0x1DB2E7
  return L.exit ? true : null; // [WF] MAIN 0x1DB2EC
}
// 0x1DB2F7..0x1DB38C; returns the screen's EAX (always 0: every exit path
// clears EBP). Dispatcher 0x1EBBC8: prev 3 -> 0x1EBF20(0).
// [WF] DD 0x1DDB74..0x1DDC0E: same writes ([0x20C8E0] = 1, [0x20C8D8] = 0, [0x21DB5E] restored,
// "data/mlosaout.dat" from 0x20AEFC = g.x207578, latch, 0x1EF810(2), FLIC, [0x20C8E0] = 0), cheats 0x1DA210.
export function loadSaveExit(m, ctx) {
  gate(m, 0x1daf20); // [WF] build verdict (verdicts.js)
  const L = fe(ctx).session.loadSave;
  for (let i = 0; i < 10; i++) { m.setU16(SLOT(m, i) + 2, 0); m.setU16(SLOT(m, i), 0); } // [WF] MAIN 0x1DB300..0x1DB321
  m.setU8(m.g.x214b7c, L.saved7C); // [WF] MAIN 0x1DB335
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1DB33A
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1DB34B
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1DB352
  outFlic(m, ctx, m.g.x207578, 18); // [WF] MAIN 0x1DB327..0x1DB369 "data/mlosaout.dat"
  // [WF] MAIN 0x1DB373 0x1EBE70
  setU32(m, m.g.x20909c, 0); // [WF] MAIN 0x1DB378
  cheats1D7F40(m, ctx); // [WF] MAIN 0x1DB37E
  fe(ctx).session.loadSave = null;
  return L.ret;
}

// ------------------------------------------------------------ multiplayer map screen (DD only)
// [STATIC] DD 0x1E00B0 (dispatcher state 12, CALL at 0x1EEA6B): entered after team ACCEPT in a
// network game. Rows 0..9 pick a level (mission number [0x214B5E] from the DD table 0x217DA8,
// 6-byte rows), buttons 10 / 11 step the player count [0x20C8A6] (2..8, wrapping), 12 ACCEPT (only
// once a level is picked: returns 10), 13 MENU (returns 0). Hit tests 0x1D90B0 = hit1D6E50 on the
// DD-only table 0x217F7E (end code 0xE); jump table 0x1E0070. Drawing (title 0x1EFA40, rows and
// counts 0x1EFF30, logo 0x1CDE90, highlights 0x204030) writes no region bytes.
export function multiEntry(m, ctx) {
  if (m.build.id !== "dd") throw new Unported(0x1e00b0, "multiplayer map screen (DD only)");
  m.setU16(m.g.x214b5e, 0x5a); // [STATIC] DD 0x1E00CA..0x1E00D6
  m.setU8(m.g.x214b6f, 0); // [STATIC] DD 0x1E00DD
  m.setU8(m.g.x214b6e, 0); // [STATIC] DD 0x1E00E3
  m.setU8(m.g.x214b75, 1); // [STATIC] DD 0x1E00F7..0x1E00FA
  fe(ctx).session.multi = { btn: 0xe, exit: 0, ret: 7 }; // [STATIC] DD 0x1E00BA..0x1E00CF (EBP = 7, [ESP+0x104] = 0xE, [ESP+0x100] = 0)
}
// One iteration from the loop head 0x1E02D2 to the back edge (0x1E02CC). Returns true when it exits.
export function multiFrame(m, ctx, events = []) {
  const L = fe(ctx).session.multi;
  if (!L) throw new Unported(0x1e00b0, "multiplayer screen locals missing (enter through state 12)");
  applyEvents(m, ctx, events); // 0x1EED10 / 0x1EFB30 / 0x1EFBD0 (input; drawing)
  const T = m.dg.d217f7e;
  if (m.u8(m.g.x214b6f) !== 0) { m.setU8(m.g.x214b6f, 0); L.btn = hit1D6E50(m, T, 1, 0xe); } // [STATIC] DD 0x1E01B0..0x1E01D2
  if (L.btn === 0xe) L.btn = hit1D6E50(m, T, 0, 0xe); // [STATIC] DD 0x1E01D9..0x1E01F4 (keys)
  const b = L.btn;
  if (b <= 9) { // [STATIC] DD 0x1E021A..0x1E0248 level row
    m.setU8(m.dg.d20c8a4, (b + 1) & 0xff);
    m.setU16(m.g.x214b5e, m.u16(m.dg.d217da8 + 6 * b));
  } else if (b === 10) { // [STATIC] DD 0x1E024A..0x1E0268 players + 1, above 8 -> 2
    const n = (m.u16(m.dg.d20c8a6) + 1) & 0xffff;
    m.setU16(m.dg.d20c8a6, (n << 16 >> 16) > 8 ? 2 : n);
  } else if (b === 11) { // [STATIC] DD 0x1E026A..0x1E0286 players - 1, below 2 -> 8
    const n = (m.u16(m.dg.d20c8a6) - 1) & 0xffff;
    m.setU16(m.dg.d20c8a6, (n << 16 >> 16) < 2 ? 8 : n);
  } else if (b === 12) { // [STATIC] DD 0x1E0295..0x1E02A5 ACCEPT
    if (m.u8(m.dg.d20c8a4) !== 0) { L.exit = 1; L.ret = 10; }
  } else if (b === 13) { L.exit = 1; L.ret = 0; } // [STATIC] DD 0x1E0288..0x1E028C MENU
  cursorDraw(m); // [STATIC] DD 0x1E02AC (0x1F870E); 0x1E02B1 0x1EEDB0 present
  cursorDone(m); // [STATIC] DD 0x1E02B8 (0x1F8789)
  L.btn = 0xe; // [STATIC] DD 0x1E02B6 / 0x1E02BD
  return L.exit ? true : null; // [STATIC] DD 0x1E02C4..0x1E02CC
}
// 0x1E0452..0x1E04D5: the player count to the network layer (0x1E11B0: [0x20C8C2] = n), exit FLIC
// "data/mmultout.dat" (0x20B034, 18 bytes), mission number from the picked level, network flag.
export function multiExit(m, ctx) {
  const L = fe(ctx).session.multi;
  m.setU16(m.dg.d20c8c2, m.u16(m.dg.d20c8a6)); // [STATIC] DD 0x1E0452..0x1E0461 -> 0x1E11B4
  setU32(m, m.g.x20909c, 1); // [STATIC] DD 0x1E0466
  setU32(m, m.g.x209094, 0); // [STATIC] DD 0x1E046C
  m.setU8(m.g.x214b6f, 0); // [STATIC] DD 0x1E0489
  outFlic(m, ctx, m.dg.d20b034, 18); // [STATIC] DD 0x1E0472..0x1E04A0 (copy, 0x1EF810(2), FLIC 0x1F3568)
  // [STATIC] DD 0x1E04A8 0x1EED60 (background copy)
  const lv = m.u8(m.dg.d20c8a4);
  m.setU16(m.g.x214b5e, m.u16(m.dg.d217da8 + 6 * ((lv - 1) | 0))); // [STATIC] DD 0x1E04AD..0x1E04C8
  m.setU8(m.g.x214b75, 1); // [STATIC] DD 0x1E04CE
  fe(ctx).session.multi = null;
  return L.ret; // [STATIC] DD 0x1E04D5 (EAX = EBP)
}

// ------------------------------------------------------------ debrief 0x1CD020
// DEBRIEF_BUTTONS = g.x20f838 // 0 REPLAY 'R', 1 ACCEPT ENTER, 2 MENU ESC, end 3
// Entry up to the loop sync 0x1CD7D0: button-release wait, latch clears,
// weapon submission to research, x4 time conversion, title.
export function debriefStart(m, ctx, events = []) {
  gate(m, 0x1cd020); // [WF] build verdict (verdicts.js)
  const queue = [...events];
  while (m.u8(m.g.x214b71) === 1 || m.u8(m.g.x214b70) === 1) { // [WF] MAIN 0x1CD03E..0x1CD04E busy wait
    if (!queue.length) throw new Unported(0x1cd040, "debrief entry: button still held, no release event");
    applyEvent(m, ctx, queue.shift());
  }
  const L = { exit: false, ret: 0, submitted: false, btn: 3, days: 0, hours: 0, draw: null }; // [WF] MAIN 0x1CD02C..0x1CD03B
  m.setU8(m.g.x214b6f, 0); m.setU8(m.g.x214b6e, 0); m.setU8(m.g.x2122b5, 0); m.setU8(m.g.x2122d0, 0); // [WF] MAIN 0x1CD052..0x1CD064
  const p = Math.imul(m.i16(m.g.x214b46), m.build.player.stride); // MOVSX; [WF] DD 0x1CE734 IMUL 0x42D
  for (let i = 0; i < 4; i++) { // [WF] MAIN 0x1CD06A / 0x1CD728..0x1CD733 team slots
    const s = () => p + 40 * m.u8(m.g.x214ad4 + i);
    // BUILD: stride
    if (m.u8((m.g.x2124cc + 0x124) + s()) === 0 || m.i16((m.g.x2124cc + 0x11e) + s()) <= 0) continue; // [WF] MAIN 0x1CD0B0..0x1CD0C5
    for (let k = 0; k < 8; k = (k + 1) & 0xff) { // [WF] MAIN 0x1CD0CB / 0x1CD717..0x1CD722 (byte counter)
      // BUILD: stride
      const t = m.u16((m.g.x2124cc + 0x127) + s() + 4 * k); // [WF] MAIN 0x1CD11D
      if (t === 0) continue;
      const e = Math.imul(t - 1, 0x1f5); // [WF] MAIN 0x1CD12D..0x1CD136
      if (m.i16(m.g.x20bc35 + e) !== -1 && m.u16(m.g.x20bc35 + e) !== 0) continue; // [WF] MAIN 0x1CD13C..0x1CD150
      if (i32(m, m.g.x20bc25 + e) >= 0) continue; // [WF] MAIN 0x1CD1BB..0x1CD1C3
      // [WF] DD 0x1CE848..0x1CECF4: the same writes as base modulo addresses/stride (graph 0x20CE1D/0x20F487 = g,
      // commit DD 0x1ECFC0 = base 0x1EA1C0, no access to the DD-only backup blocks; ddsave.js submitRecovered)
      submit(m, e, t - 1); // [WF] MAIN 0x1CD1C9..0x1CD620
      L.submitted = true; // [WF] MAIN 0x1CD1EC
      const a = s() + 4 * k; // [WF] MAIN 0x1CD625..0x1CD681 remove the weapon, revisit this slot index
      // BUILD: stride
      m.setU16((m.g.x2124cc + 0x127) + a, 0); m.setU16((m.g.x2124cc + 0x125) + a, 0);
      k = (k - 1) & 0xff;
      for (let c = 0; c < 7; c++) { // [WF] MAIN 0x1CD686..0x1CD711 shift the empty slot towards the end
        const b = s() + 4 * c;
        // BUILD: stride
        const id = m.u16((m.g.x2124cc + 0x127) + b);
        if (id !== 0) continue;
        // BUILD: stride
        m.setU16((m.g.x2124cc + 0x127) + b, m.u16((m.g.x2124cc + 0x12b) + b)); m.setU16((m.g.x2124cc + 0x12b) + b, id);
        // BUILD: stride
        m.setU16((m.g.x2124cc + 0x125) + b, m.u16((m.g.x2124cc + 0x129) + b)); m.setU16((m.g.x2124cc + 0x129) + b, id);
      }
    }
  }
  // BUILD: stride
  const tick = (m.g.x2124cc + 0x4) + p;
  setU32(m, tick, Math.imul(u32(m, tick), 4)); // [WF] MAIN 0x1CD764..0x1CD77A
  const t36 = Math.imul(u32(m, m.g.x214b36), 4) >>> 0; // [WF] MAIN 0x1CD75E..0x1CD76A
  L.days = Math.trunc(t36 / 0xfc0); // [WF] MAIN 0x1CD780..0x1CD784 [EBP-0x18]
  L.hours = Math.trunc(Math.imul(t36 % 0xfc0, 24) / 0xfc1); // [WF] MAIN 0x1CD787..0x1CD7A6 EDI
  setU32(m, m.g.x214b36, t36); // [WF] MAIN 0x1CD7B7
  // [WF] MAIN 0x1CD7BD 0x1ECA90 title "MISSION DEBRIEFING" into the background
  fe(ctx).session.debrief = L;
  return L;
}
// Weapon id t-1 = idx submitted: cost made positive, progress reset, then one
// 600-step of the research graph (the live one in 0x2095CD when idx is the
// item being researched, else the item's own graph at +0x13).
function submit(m, e, idx) {
  setU32(m, m.g.x20bc25 + e, -i32(m, m.g.x20bc25 + e)); // [WF] MAIN 0x1CD1C9..0x1CD1CE
  m.setU16(m.g.x20bc35 + e, 0); // [WF] MAIN 0x1CD1D6
  m.setU8(m.g.x20be18 + e, 0); // [WF] MAIN 0x1CD1DD
  const live = idx === m.u8(m.g.x2095c6); // [WF] MAIN 0x1CD1E7..0x1CD1F1
  const base = live ? m.g.x2095cd : m.g.x20bc37 + e;
  for (let j = 0; j < 10; j++) for (let b = 0; b < 0x18; b++) { // [WF] MAIN 0x1CD1FD..0x1CD37A / 0x1CD38E..0x1CD61F
    const a = base + 48 * j + 2 * b;
    if (m.u16(a) !== 0) continue;
    if (j === 0 && b === 0) m.setU16(base, 0x258); // [WF] MAIN 0x1CD229 / 0x1CD40D
    else if (b !== 0) m.setU16(a, m.u16(a - 2) + 0x258); // [WF] MAIN 0x1CD250..0x1CD25D / 0x1CD4A2..0x1CD4AF
    else m.setU16(a, m.u16(base + 48 * (j - 1) + 46) + 0x258); // [WF] MAIN 0x1CD279..0x1CD296 / 0x1CD52D..0x1CD54D
    if (m.i16(a) >= 0x960) { // [WF] MAIN 0x1CD2B4..0x1CD2BE / 0x1CD5CC..0x1CD5D6 (signed)
      m.setU16(m.g.x20bc35 + e, 0x960); // [WF] MAIN 0x1CD333 / 0x1CD5E3
      const d = m.u8(m.g.x20be17 + e); // dependent item (index, not index-1)
      if (d !== 0 && m.i16(m.g.x20bc35 + Math.imul(d, 0x1f5)) === -1) m.setU16(m.g.x20bc35 + Math.imul(d, 0x1f5), 0); // [WF] MAIN 0x1CD33A..0x1CD359 / 0x1CD5EA..0x1CD606
      if (live) research1EA1C0(m); // [WF] MAIN 0x1CD360
    }
    return;
  }
}
// One loop iteration 0x1CD7D0..0x1CE1AB. Returns null, or the screen's
// return value once an exit button was hit (call debriefExit next).
export function debriefFrame(m, ctx, events = []) {
  gate(m, 0x1cd020); // [WF] build verdict (verdicts.js)
  const L = fe(ctx).session.debrief;
  if (!L) throw new Unported(0x1cd020, "debrief locals missing (debriefStart)");
  applyEvents(m, ctx, events);
  L.draw = { days: L.days, hours: L.hours, submitted: L.submitted }; // [WF] MAIN 0x1CD7D0..0x1CE10B drawing (render.js)
  if (m.u8(m.g.x214b6f) !== 0) { m.setU8(m.g.x214b6f, 0); L.btn = hit1D6E50(m, m.g.x20f838, 1, 3); } // [WF] MAIN 0x1CE10E..0x1CE130
  if (L.btn === 3) L.btn = hit1D6E50(m, m.g.x20f838, 0, 3); // [WF] MAIN 0x1CE133..0x1CE14A
  if (L.btn === 0) { if (m.u8(m.g.x214b78) !== 0 && m.u8(m.g.x214b2c) !== 2) { L.ret = 7; L.exit = true; } } // [WF] MAIN 0x1CE15C..0x1CE17C REPLAY
  else if (L.btn === 1) { L.ret = m.build.id === "dd" ? 4 : 2; L.exit = true; } // [WF] MAIN 0x1CE181..0x1CE18B ACCEPT; DD 0x1CF725 returns 4
  else if (L.btn === 2) L.exit = true; // [WF] MAIN 0x1CE190 MENU (ret 0)
  L.btn = 3; // [WF] MAIN 0x1CE194
  cursorDraw(m); // [WF] MAIN 0x1CE198
  cursorDone(m); // [WF] MAIN 0x1CE1A2
  return L.exit ? L.ret : null; // [WF] MAIN 0x1CE1A7
}
// 0x1CE1B1..0x1CE265 -> the dispatcher's 0x1EBC12: returns the next state
// (0 main menu -> enterState; 2 map / 7 team -> screens.js enterScreen).
export function debriefExit(m, ctx) {
  gate(m, 0x1cd020); // [WF] build verdict (verdicts.js)
  const L = fe(ctx).session.debrief;
  if (m.u8(m.g.x2095c4) === 1) research1EA1C0(m); // [WF] MAIN 0x1CE1B1..0x1CE1BA
  const c = m.u8(m.g.x214b66);
  const kills = m.u8(m.g.x214b24) + m.u8(m.g.x214b25) + m.u8(m.g.x214b26) + m.u8(m.g.x214b27) + m.u8(m.g.x214b29); // [WF] MAIN 0x1CE1D4..0x1CE1FE
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1CE20F
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1CE221
  setU32(m, m.g.x2093d2 + 10 * c, u32(m, m.g.x2093d2 + 10 * c) - Math.imul(kills, 100)); // [WF] MAIN 0x1CE200 / 0x1CE21A..0x1CE22D
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1CE238
  outFlic(m, ctx, m.g.x2040d0, 16); // [WF] MAIN 0x1CE20A..0x1CE24F "data/mdeout.dat"
  // [WF] MAIN 0x1CE257 0x1EBE70
  fe(ctx).session.debrief = null;
  if (L.ret === 10 || L.ret === 8 || L.ret === 6) throw new Unported(0x1ebc16, `debrief returned ${L.ret}`);
  if (m.build.id === "dd" && L.ret === 4) { // [WF] DD dispatcher case 8 0x1EEA26..0x1EEA40: return 4 with [0x21DB57] == 0 -> state 2
    if (m.u8(m.g.x214b75) === 0) return 2;
    m.setU8(m.g.x214b75, 1); // [STATIC] DD 0x1EEA36 JNZ -> 0x1EEA78..0x1EEA85: 4 -> 7, [0x21DB57] = 1
    return 7; // team screen (0x1EEE10(7), prev 8)
  }
  return L.ret;
}
