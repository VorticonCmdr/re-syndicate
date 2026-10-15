// [WF] DRAFT (subagent): boot -> main menu, the last unported stretch.
// Segment: from the stop after the new-game call (0x1C4217, oracle-menu
// "newgame") to the first 0x1EBF20 entry (oracle-menu "enterScreen" #1,
// main-menu transition FLIC, state 0). Covers:
//   0x1C4217..0x1C421C  MOV EBP,0x3F0; CALL 0x1EB630 (registers/stack only)
//   0x1EB630 prologue   menu asset load (table 0x20F9B4 incl. the '*' buffer),
//                       sound-1 (table 0x20FB40, DPMI record) + 0x1EC750,
//                       sprite-table fix-ups, mode 13h, buffer pointers
//   case [0x2095C0]=3   title FLIC data/mtitle.dat (skippable), wait loop,
//                       then case 2: data/mscrenup.dat, state 0, 0x1EBF20(0)
// Every rule cites ndisasm of game/flat/MAIN.canon.bin (canonical-boot linear
// addresses). Drawing / VGA / AIL driver calls have no data-region effects
// (see NOTES.md) and are hooks or comments. Unported branches throw.
//
// Environment inputs (ctx.frontend.env), taken from the target dump like
// tools/menu-inputs.js does:
//   alloc        Watcom nmalloc results (0x1CED40 -> 0x1F135C), in call order:
//                mspr-0.dat, mspr-0.tab, mfnt-0.dat, mfnt-0.tab, mlogos.dat,
//                col01.dat, '*', mselect.pal, sound-1.tab
//   dosAlloc     {segment, selector} DPMI 0x100 result for sound-1.dat (flag 1)
//   heapGlobals  Watcom heap words 0x20FFF4..0x210023 after the last nmalloc
//   dosHandle    DOS handle from open() in the FLIC player (0x1F05CF)
//   rncTail      heap bytes after the moved packed body of every RNC load
//                (bit-reader prefetch); only the last unpack (sound-1.tab)
//                leaves them in the state (0x20FFEE)
// Timing inputs (opts):
//   titleSkipFrame  frame number at whose skip check (0x1F06C2) the title FLIC
//                   stops, or null = the FLIC plays to its end
// Event phases (each event may carry `phase`; default "wait"):
//   "load"      before the latch clear 0x1EB769 (a click here is swallowed)
//   "preflic"   after 0x1EB769, before the title FLIC starts (0x1F059A then
//               resets the scancode byte; key-array bytes and latches persist)
//   "title"     between the skip checks of frames titleSkipFrame-1 and
//               titleSkipFrame (must make the skip condition true)
//   "wait"      in the wait loop 0x1EB7BE..0x1EB7E0, one at a time; events
//               left after the loop exits move to "mscrenup"
//   "mscrenup"  while mscrenup plays (after its 0x1F059A reset; it reads no input)
// Events: {mask, x, y} mouse callback (src/engine/sim/input.js) or {key: sc}
// keyboard ISR store (sc = the AL the ISR stores at 0x1DBCF9, i.e. the
// recorded EAX & 0xFF, not oracle-menu's `scancode`, which is read before the store).
import { gate } from "./verdicts.js";
import { flic1F0588, Unported } from "./screens.js";
import { mouseEvent } from "../sim/input.js";
import { fe, env, file, load1CEC20, samples1EC750, fixSprites } from "./loader.js";

const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
const cstring = (m, a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; };
const copyBytes = (m, dst, src, n) => { for (let i = 0; i < n; i++) m.setU8(dst + i, m.u8(src + i)); };

// ------------------------------------------------------------ input
// Keyboard ISR 0x1DBCE0, data part 0x1DBCF9..0x1DBD24.
export function keyEvent(m, sc) {
  gate(m, 0x1dbce0); // [WF] build verdict (verdicts.js)
  m.setU8(m.g.x2093ae, sc); // [WF] MAIN 0x1DBCF9
  const k = sc & 0x7f; // [WF] MAIN 0x1DBD03
  m.setU8(m.g.x2122b4 + k, sc > 0x7f ? 0 : 1); // [WF] MAIN 0x1DBD07..0x1DBD24
  // [WF] MAIN 0x1DBD56..0x1DBD73: chain to the old INT 9 handler if [0x214B7C] (BIOS, outside the region)
}
function apply(m, e) {
  if (e.key !== undefined) keyEvent(m, e.key & 0xff);
  else mouseEvent(m, e);
}

// ------------------------------------------------------------ the segment
// FLIC_CUES = g.x20f988 // first entry frame 0xFFFF: no cue ever fires on these FLICs
// title(m, ctx, events, opts): 0x1C4217 -> entry of 0x1EBF20(0). Returns the state passed (0).
export function title(m, ctx, events = [], opts = {}) {
  gate(m, 0x1eb630); // [WF] build verdict (verdicts.js)
  const f = fe(ctx);
  const st = { alloc: 0, heapCall: false };
  const phase = (p) => events.filter((e) => (e.phase ?? "wait") === p);
  // 0x1C4217 MOV EBP,0x3F0; 0x1C421C CALL 0x1EB630 (return address on the dead stack)
  // 0x1EB630..0x1EB640 pushes, local quit flag [ESP+0x10] = 0 (dead stack)
  setU32(m, m.g.x215c00, 0); // [WF] MAIN 0x1EB644
  setU32(m, m.g.x215c14, 0); // [WF] MAIN 0x1EB64A
  setU32(m, m.g.x215bf8, 0); // [WF] MAIN 0x1EB650
  load1CEC20(m, ctx, st, m.g.x20f9b4); // [WF] MAIN 0x1EB656
  if (m.u8(m.g.x214b7a) !== 0 && u32(m, u32(m, m.g.x20fb5c)) === 0) { // [WF] MAIN 0x1EB65B..0x1EB670
    load1CEC20(m, ctx, st, m.g.x20fb40); // [WF] MAIN 0x1EB677
    samples1EC750(m, ctx); // [WF] MAIN 0x1EB67F
  }
  if (st.heapCall) for (const [a, v] of Object.entries(env(ctx, "heapGlobals", 0x1f135c))) setU32(m, Number(a), v);
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1EB692
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1EB69D
  setU32(m, m.g.x209354, u32(m, m.g.x215c14) + 0x17a); // [WF] MAIN 0x1EB689..0x1EB6A3
  fixSprites(m, ctx, m.g.x215c14, m.g.x215bf8, m.g.x215c00, 0x1eb6aa); // [WF] MAIN 0x1EB6A8..0x1EB6D8
  fixSprites(m, ctx, m.g.x215c08, m.g.x215c04, m.g.x215bfc, 0x1eb6de); // [WF] MAIN 0x1EB6DA..0x1EB70C
  const mode = m.u8(m.g.x2095c0);
  if (mode === 2 || mode === 3) { // [WF] MAIN 0x1EB70E..0x1EB71C
    m.setU8(m.g.x214b65, m.u8(m.g.x218135)); // [WF] MAIN 0x1EB71E..0x1EB723
    m.setU8(m.g.x218135, 1); // [WF] MAIN 0x1EB72C
    // [WF] MAIN 0x1EB731 0x2001D7(0x13): INT 10h mode 13h, INT 33h ranges 0..0x27E / 0..0x18E (no region bytes)
  }
  const back = u32(m, m.g.x209398);
  setU32(m, m.g.x2093a0, back + 0xfa00); // [WF] MAIN 0x1EB739..0x1EB743
  setU32(m, m.g.x214ae0, back + 0x1f400); // [WF] MAIN 0x1EB748..0x1EB752
  setU32(m, m.g.x20939c, 0xa0000); // [WF] MAIN 0x1EB74D / 0x1EB75C
  setU32(m, m.g.x214ad8, back + 0x20400); // [WF] MAIN 0x1EB757 / 0x1EB762
  for (const e of phase("load")) apply(m, e); // anywhere before the clear below (loads read no input)
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1EB767..0x1EB769
  setU32(m, m.g.x20fe28, 5); // [WF] MAIN 0x1EB76F / 0x1EB77A
  if (mode !== 3) throw new Unported(m.build.id === "dd" ? 0x1ee585 : 0x1eb78c, `front-end entry with [0x2095C0] = ${mode}`); // jump table 0x1EB5F0; DD 0x1EE582..0x1EE592 (table 0x1EE3E0)
  // ---- case 3: title
  setU32(m, m.g.x20fe28, 0xf); // [WF] MAIN 0x1EB799 / 0x1EB7AA
  copyBytes(m, m.g.x20fe2c, m.g.x207c58, 16); // [WF] MAIN 0x1EB79E..0x1EB7B5 "data/mtitle.dat"
  for (const e of phase("preflic")) apply(m, e);
  const skipNow = () => m.u8(m.g.x214b6f) !== 0 || ((m.u8(m.g.x2093ae) << 24) >> 24) > -128; // [WF] MAIN 0x1F06C8..0x1F06D8 (JG, signed vs 0x80)
  const k = opts.titleSkipFrame ?? null;
  const frames = (() => { const b = file(ctx, cstring(m, m.g.x20fe2c)); return b[6] | (b[7] << 8); })(); // FLIC header frame count (u16 at +6)
  if (k !== null && !(k >= 1 && k < frames)) throw new Unported(0x1f06c2, `title skip frame ${k} outside 1..${frames - 1}`);
  if (k === null && phase("title").length) throw new Unported(0x1f06c2, "title-phase events without titleSkipFrame");
  // Skip condition before the title FLIC's first check (0x1F059A resets the scancode byte to 0x80 first).
  m.setU8(m.g.x2093ae, 0x80);
  const early = skipNow();
  if (early && k !== 1) throw new Unported(0x1f06c8, "latch already set before the title FLIC: it stops at frame 1");
  flic1F0588(m, ctx, 1, 1, m.g.x20f988, k ?? 0x10000); // [WF] MAIN 0x1EB7B6
  if (k !== null) {
    for (const e of phase("title")) apply(m, e); // arrived after check k-1 and before check k (FLIC writes nothing after the check)
    if (!skipNow()) throw new Unported(0x1f06c8, `title events do not stop the FLIC at frame ${k}`);
  }
  // ---- wait loop 0x1EB7BE..0x1EB7E0 (busy loop, no writes)
  const waitDone = () => m.u8(m.g.x214b6f) !== 0 || m.u8(m.g.x214b71) !== 0 || m.u8(m.g.x2093ae) <= 0x7f; // [WF] MAIN 0x1EB7BE / 0x1EB7C7 / 0x1EB7D0 (JNA)
  const wait = phase("wait"), later = [];
  while (!waitDone()) {
    if (!wait.length) throw new Unported(0x1eb7c7, "title wait loop: no event ends it");
    apply(m, wait.shift());
  }
  later.push(...wait);
  m.setU8(m.g.x2095c1, 1); // [WF] MAIN 0x1EB7E2 / 0x1EB7E9
  setU32(m, m.g.x20fe28, 5); // [WF] MAIN 0x1EB7E4 / 0x1EB7EF
  // ---- case 2: mscrenup
  copyBytes(m, m.g.x20fe2c, m.g.x207c68, 18); // [WF] MAIN 0x1EB7F5..0x1EB805 "data/mscrenup.dat"
  if (m.u8(m.g.x214b7a) !== 0 && m.u8(m.g.x2093af) !== 0) ctx.ail?.playSample?.(1); // [WF] MAIN 0x1EB807 0x1EC860(1): AIL 0x7B/0x7D, no region bytes
  flic1F0588(m, ctx, 0, 1, m.g.x20f988); // [WF] MAIN 0x1EB818
  for (const e of [...later, ...phase("mscrenup")]) apply(m, e);
  m.setU8(m.g.x2095c1, 1); // [WF] MAIN 0x1EB81D / 0x1EB822
  const state = 0; // [WF] MAIN 0x1EB828..0x1EB82A [ESP+4] = 0 (stack local)
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1EB882..0x1EB884
  // [WF] MAIN 0x1EB889..0x1EB88E PUSH state; CALL 0x1EBF20 -> stop at its entry
  f.titleFrames = frames;
  return state;
}
