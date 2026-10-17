// [WF] DRAFT (subagent, drafts/team2; integrated in drafts/integrate2): data effects of the team screen
// 0x1D3BF0 (dispatcher state 7) in all modes: agent selection, team
// membership (right click on an agent box), cryo chamber roster swaps (TEAM
// mode), cybernetic mods purchase (MODS), weapon buy / sell / reload /
// ammo refill (EQUIP), drag and drop of weapons with the right button, the
// "all agents" toggle, MENU / RESEARCH exits and ACCEPT. Every rule cites the
// disassembly of /flat/MAIN.canon.bin (canonical-boot linear addresses).
// Nothing here has been checked against a recording.
//
// Replaces the minimal screens.js teamFrame (default EQUIP view + ACCEPT);
// screens.js re-exports teamFrame/teamExit from here. The default path was
// replayed exact on menu1-3 (drafts/team2 NOTES); every other branch is
// UNVERIFIED.
//
// Stack locals of 0x1D3BF0 ([EBP-k], EBP = entry ESP after 4 pushes) persist
// across iterations; they live in ctx.frontend.session.team:
//   slot   [EBP-4]   byte  weapon slot (first free slot of the selected agent / slot of the held item)
//   button [EBP-8]   byte  button id of this iteration (0x18 = none)
//   mode   [EBP-0xC] byte  0 = TEAM (cryo), 1 = MODS, 2 = EQUIP (2 on entry)
//   item   [EBP-0x10] byte selected list item (1-based) / weapon id of the held slot
//   owned  [EBP-0x14] byte the selection is a weapon in the agent's slot (sell / reload)
//   exit   [EBP-0x18] byte leave the screen after this iteration
//   drag   [EBP-0x1C] byte a weapon is being dragged (right button)
//   all    [EBP-0x20] byte "apply to all team agents" toggle
//   sel    [EBP-0x24] byte selected agent box 0..3
//   frame  [EBP-0x2C] u16  iteration counter (incremented just before the pacer call)
//   dragId [EBP-0x30], dragAmmo [EBP-0x34] (low words used)
//   ret    [EBP-0x40] dword return value (0 MENU, 10 ACCEPT, 11 RESEARCH)
// Data layout (player record r = 0x2124CC + 1047p; agent a = 0x2125E9 + 1047p + 40a):
//   agent +0 name byte (0xFF = empty), +1 i16 health (-1 = none/dead), +3 u16 mods,
//   +7 team flag (box number 1..4, 0 = not in the team), +8 + 4k {i16 ammo, u16 weapon id} k = 0..7
//   0x214AD4[4]: agent index shown in box 0..3; 0x2095C2: number of team agents
//   weapons: 0x20BC24 + 501(i) (i = id - 1, 20 entries): +1 u32 price, +5 i16 max ammo,
//            +7 u32 price per round, +0x11 i16 research state (0x960 = available)
//   mods:    0x2097B0 + 491(i) (i = item - 1, 18 entries): +1 u32 price, +8 i16 state (0x960 = available)
//   0x20E742 / 0x20E76A: u16 per weapon id (refill price per round / full ammo) used by the right-click refill
import { gate } from "./verdicts.js";
import {
  Unported, flic1F0588, fe, applyEvents, cursorDraw, cursorDone, copyBytes, hit1D6E50, teamAccept as teamAcceptSrc, teamAcceptHead, swap206B89,
} from "./screens.js";
import { run1CC840 } from "../sim/pacer.js";
import { run1EA1C0 } from "./research-commit.js";

const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
const s16 = (v) => (v << 16) >> 16;
// REC = g.x2124cc, stride m.build.player.stride (base 0x417; [WF] DD 0x42D: DD 0x1D6254 / 0x1D8320 IMUL ...,0x42D)
const recOff = (m) => Math.imul(m.i16(m.g.x214b46), m.build.player.stride); // (i16)[0x214B46] * stride
// TEAM_BUTTONS = g.x20f5e0
// AG = g.x2125e9
// BUILD: stride
const agentAt = (m, a) => (m.g.x2124cc + 0x11d) + recOff(m) + 0x28 * (a & 0xff); // agent index a of the current player
const boxAgent = (m, b) => m.u8(m.g.x214ad4 + (b & 0xff)); // [0x214AD4 + box]
const slotId = (m, a, k) => m.u16(agentAt(m, a) + 0xa + 4 * k); // 0x2125F3
const slotAmmo = (m, a, k) => m.i16(agentAt(m, a) + 8 + 4 * k); // 0x2125F1
const setSlot = (m, a, k, id, ammo) => { m.setU16(agentAt(m, a) + 0xa + 4 * k, id & 0xffff); m.setU16(agentAt(m, a) + 8 + 4 * k, ammo & 0xffff); };
// BUILD: stride
const money = (m) => u32(m, m.g.x2124cc + recOff(m));
// BUILD: stride
const setMoney = (m, v) => setU32(m, m.g.x2124cc + recOff(m), v);
const W = (m, id) => m.g.x20bc24 + 0x1f5 * (((id & 0xff) - 1) | 0); // weapon record of id (1-based)
const MOD = (m, item) => m.g.x2097b0 + 0x1eb * (((item & 0xff) - 1) | 0);

// First zero weapon id from slot `from` of agent a, byte counter (the
// original loops are unbounded and read on past slot 7 into the next agent).
function firstFree(m, a, from, at) {
  let k = from & 0xff;
  for (let n = 0; slotId(m, a, k) !== 0; n++) {
    if (n > 255) throw new Unported(at, "unbounded free-slot scan never terminates");
    k = (k + 1) & 0xff;
  }
  return k;
}
// [WF] MAIN 0x1D7460(box): first free slot of agent [0x214AD4+box], counted
// up to 8 (CH), [0x214B46] rewritten with its own value (0x1D74C3).
function run1D7460(m, box) {
  const a = boxAgent(m, box);
  let ch = 0;
  for (let cl = 0; cl < 8; cl++) { if (slotId(m, a, cl) === 0) break; ch++; } // [WF] MAIN 0x1D746D..0x1D74BF
  m.setU16(m.g.x214b46, m.u16(m.g.x214b46)); // [WF] MAIN 0x1D74C3
  return ch;
}
// [WF] MAIN 0x1D74D0(agent): the same without the 0x214AD4 indirection.
function run1D74D0(m, a) {
  let ch = 0;
  for (let cl = 0; cl < 8; cl++) { if (slotId(m, a, cl) === 0) break; ch++; } // [WF] MAIN 0x1D74DD..0x1D7527
  m.setU16(m.g.x214b46, m.u16(m.g.x214b46)); // [WF] MAIN 0x1D752B
  return ch;
}
// [WF] MAIN 0x1D7540(row): 1 if agent row-1 is shown in one of the 4 boxes.
function run1D7540(m, row) {
  for (let b = 0; b < 4; b++) if (boxAgent(m, b) === (((row & 0xff) - 1) | 0)) return 1; // [WF] MAIN 0x1D7549..0x1D7569
  return 0;
}
// [WF] MAIN 0x1D73A0(item, box): buy weapon `item` (= weapon id) into the
// first free slot of the box's agent.
function run1D73A0(m, item, box) {
  const slot = run1D7460(m, box); // [WF] MAIN 0x1D73AB
  const w = W(m, item);
  const price = u32(m, w + 1); // [WF] MAIN 0x1D73E4 [0x20BC25 + 501(item-1)]
  if (price > money(m)) return; // [WF] MAIN 0x1D73EC..0x1D73F2 (unsigned JA)
  if (slot >= 8) return; // [WF] MAIN 0x1D73F4..0x1D73F8
  const a = boxAgent(m, box);
  if (m.i16(agentAt(m, a) + 1) <= -1) return; // [WF] MAIN 0x1D7414..0x1D741E
  setSlot(m, a, slot, item & 0xff, m.u16(w + 5)); // [WF] MAIN 0x1D742E..0x1D7442 id, ammo = [0x20BC29]
  setMoney(m, money(m) - u32(m, w + 1)); // [WF] MAIN 0x1D7449..0x1D744F
}
// [WF] MAIN 0x1D7150(item, box): buy cybernetic mod `item` (1..18) for the
// box's agent. 2-bit fields of the u16 at agent +3: items 1-3 bits 1-2,
// 4-6 bits 3-4, 7-9 bits 5-6, 10-12 bits 7-8, 13-15 bits 11-12, 16-18
// bits 9-10. Buying the version already fitted does nothing; any other
// version replaces it. Items >= 19 charge without changing a field.
function run1D7150(m, item, box) {
  const cl = item & 0xff;
  const price = u32(m, MOD(m, cl) + 1); // [WF] MAIN 0x1D7185 [0x2097B1 + 491(item-1)]
  if (price > money(m)) return; // [WF] MAIN 0x1D718D..0x1D7193 (unsigned JA)
  const a = agentAt(m, boxAgent(m, box));
  if (m.i16(a + 1) <= -1) return; // [WF] MAIN 0x1D71B7..0x1D71C1
  const mods = a + 3; // 0x2125EC
  const set = (mask, v) => { // clear the field, then OR the new value
    if ((m.u16(mods) & mask) === v) return false;
    m.setU16(mods, ((m.u16(mods) & ~mask) | v) & 0xffff);
    return true;
  };
  let changed = true;
  if (cl < 4) changed = set(0x6, cl * 2); // [WF] MAIN 0x1D71C7..0x1D7208
  else if (cl < 7) changed = set(0x18, (cl - 3) << 3); // [WF] MAIN 0x1D7214..0x1D725F
  else if (cl < 10) changed = set(0x60, (cl - 6) << 5); // [WF] MAIN 0x1D726B..0x1D72AC, 0x1D7354
  else if (cl < 13) changed = set(0x180, (cl - 9) << 7); // [WF] MAIN 0x1D72B1..0x1D72FB
  else if (cl < 16) changed = set(0x1800, (cl - 12) << 11); // [WF] MAIN 0x1D7304..0x1D7326, 0x1D7354
  else if (cl < 19) changed = set(0x600, (cl - 15) << 9); // [WF] MAIN 0x1D732F..0x1D734D, 0x1D7354
  if (!changed) return; // [WF] MAIN JZ 0x1D739A in each branch
  setMoney(m, money(m) - u32(m, MOD(m, cl) + 1)); // [WF] MAIN 0x1D735B..0x1D7394
}
// [WF] MAIN 0x1D6900(n, mx, my, rowPtr, flag, 0xFA, 0x35, 0x139, 0xAB, 0x38):
// list row under the click -> 1-based index into the weapon (n = 0x14) or mod
// (n = 0x12) table, counting only available entries (+0x11 / +8 == 0x960;
// with flag != 0: 0 <= state < 100, the research list). 0 = none.
export function run1D6900(m, n, mx, my, flag = 0, box = [0xfa, 0x35, 0x139, 0xab, 0x38]) {
  const [x0, y0, x1, y1, base] = box;
  let bx = 0;
  if (!(mx > x0 * 2 && mx < x1 * 2 && my > y0 * 2 && my < y1 * 2)) return { idx: 0, row: null }; // [WF] MAIN 0x1D6909..0x1D695A
  const v = Math.trunc((my - base * 2) / 0xc); // [WF] MAIN 0x1D6960..0x1D6975 IDIV
  let dl = v & 0xff;
  const row = v & 0xff; // [WF] MAIN 0x1D6981..0x1D6983 (*rowPtr = AL, AH = 0)
  if (s8(dl) >= n) return { idx: 0, row }; // [WF] MAIN 0x1D6986..0x1D6990
  if (n === 0x12 || n === 0x14) {
    const [tab, stride, off] = n === 0x14 ? [m.g.x20bc24, 0x1f5, 0x11] : [m.g.x2097b0, 0x1eb, 8]; // [WF] MAIN 0x1D69AC / 0x1D69F1
    for (let e = tab; s8(dl) > -1; e += stride) {
      bx++;
      if (bx > n) break; // [WF] MAIN 0x1D69C2 / 0x1D69FF
      const st = m.i16(e + off);
      if (flag === 0 ? st === 0x960 : st >= 0 && st < 0x64) dl = (dl - 1) & 0xff; // [WF] MAIN 0x1D69CB..0x1D69E8 / 0x1D6A04..0x1D6A24
    }
  }
  if (bx > n) bx = 0; // [WF] MAIN 0x1D6A2D..0x1D6A32
  return { idx: bx & 0xffff, row };
}
const s8 = (v) => (v << 24) >> 24;

// ------------------------------------------------------------ entry
// 0x1D3BF0 entry (after the dispatcher's 0x1EBF20(7)) up to the first pacer
// call 0x1D3D6E: data writes + the initial stack locals.
export function teamEntry(m, ctx) {
  gate(m, 0x1d3bf0); // [WF] build verdict (verdicts.js)
  // [WF] DD 0x1D619D..0x1D622D: with the network flag [0x21DB57] set and [0x20CB94] == 0 the DD team
  // entry swaps player record 0 / weapons / mods / research state with their backups (0x206B89 x4,
  // as the DD map entry, screens.js swap206B89) and sets [0x20CB94] := 1 ([STATIC] DD 0x1D61BF..0x1D622D).
  if (m.build.id === "dd" && m.u8(m.g.x214b75) !== 0 && u32(m, m.dg.d20cb94) === 0) {
    swap206B89(m, m.g.x2124cc, m.g.x2124cc + 8 * m.build.player.stride, 0x42d); // [STATIC] DD 0x1D61CC..0x1D61DB (0x21B4CC <-> 0x21D634)
    swap206B89(m, m.g.x20bc24, m.dg.d2143f0, 0x2724); // [STATIC] DD 0x1D61E3..0x1D61F2 weapon table
    swap206B89(m, m.g.x2097b0, m.dg.d211f7c, 0x2286); // [STATIC] DD 0x1D61FA..0x1D6209 mods table
    swap206B89(m, m.g.x2095c4, m.dg.d211d90, 0x1e9); // [STATIC] DD 0x1D6211..0x1D6225 research state
    setU32(m, m.dg.d20cb94, 1); // [STATIC] DD 0x1D6220 / 0x1D622D
  }
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1D3C1E
  m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1D3C24
  m.setU8(m.g.x2095c2, 0); // [WF] MAIN 0x1D3C2A
  for (let i = 0; i < 4; i++) // [WF] MAIN 0x1D3C34..0x1D3C87
    if (m.u8(agentAt(m, boxAgent(m, i)) + 7) !== 0) m.setU8(m.g.x2095c2, (m.u8(m.g.x2095c2) + 1) & 0xff);
  const L = teamInitialLocals(m);
  fe(ctx).session.team = L;
  // [WF] MAIN 0x1D3D3F..0x1D3D51 0x1ECA90 title (drawing into [0x2093A0])
  return L;
}
export function teamInitialLocals(m) {
  // [WF] MAIN 0x1D3BF9..0x1D3C1A: button 0x18, mode 2, the rest 0
  const L = { slot: 0, button: 0x18, mode: 2, item: 0, owned: 0, exit: 0, drag: 0, all: 0, sel: 0, frame: 0, dragId: 0, dragAmmo: 0, ret: 0 };
  let sel = 0; // [WF] MAIN 0x1D3C89..0x1D3CE7: first box whose agent is in the team, else 0
  while (sel < 4 && m.u8(agentAt(m, boxAgent(m, sel)) + 7) === 0) sel++;
  if (sel === 4) sel = 0;
  L.sel = sel;
  // [WF] MAIN 0x1D3CEA..0x1D3D3D: first free slot of agent index `sel` (sic: no 0x214AD4 indirection)
  L.slot = firstFree(m, sel, 0, 0x1d3d3d);
  L.frame = 1; // [WF] MAIN 0x1D3D61..0x1D3D6A (frame++ before the first pacer call)
  return L;
}
function locals(m, ctx) {
  const s = fe(ctx).session;
  s.team ??= teamInitialLocals(m); // started from a dump: entry locals (valid only if nothing changed them yet)
  return s.team;
}

// ------------------------------------------------------------ one iteration
// teamFrame: from the pacer call 0x1D3D6E to the next one. Returns null (next
// pacer call reached), "accept" (stopped at 0x1D6010, continue with
// teamAccept), or the screen's return value 0 / 11 after its exit FLIC
// (0x1D6826..0x1D6878).
export function teamFrame(m, ctx, events, opts = {}) {
  gate(m, 0x1d3bf0); // [WF] build verdict (verdicts.js)
  const L = locals(m, ctx);
  const day = run1CC840(m, ctx, 0xfc0); // [WF] MAIN 0x1D3D6E
  applyEvents(m, events);
  if (day && m.u8(m.g.x2095c4) === 1) run1EA1C0(m, ctx); // [WF] MAIN 0x1D3D76..0x1D3D83
  // 0x1D3D88..0x1D57D7: drawing (render.js drawTeam); no data-region writes:
  // sprintf 0x1F0DE2 targets stack buffers; 0x1ECCC0 (item description,
  // 0x1D6E34) turns TABs into spaces in the text, and none of the 120
  // strings of table 0x208990 in the EXE image contains a TAB.
  const sel = () => boxAgent(m, L.sel);
  let toKeys = false; // true: continue at 0x1D5880 (key hit test without the 0x18 check)
  // [WF] DD 0x1D6190: the entry, the pacer iteration, the left-click latch and hit test
  // (DD 0x1D7EA7..0x1D7F03), the switch (table DD 0x1D6120) cases 0..8, 0x16, 0x17 and the
  // end of iteration / exit (DD 0x1D8A6C..0x1D8ADB) were compared with base (same rules,
  // stride 0x42D, g addresses). [WF] DD 0x1D7BD9..0x1D7EA2 (held item drawn / drop: box rectangles,
  // 0x1D96F0 = base 0x1D74D0, slot stores, free-slot scan, back to the key hit test DD 0x1D7C7F) and
  // DD 0x1D7F06..0x1D822F (right click: refill all, pick up slot button-11 + compaction, box toggle
  // with [0x20CE12] = g.x2095c2) are base 0x1D57DA..0x1D5EB1 modulo stack locals, stride 0x42D and g.
  if (m.u8(m.g.x214b70) !== 0 && L.drag !== 0) {
    // [WF] MAIN 0x1D57DA..0x1D5877: held item drawn at the cursor (drawing only)
  } else if (L.drag !== 0) {
    // [WF] MAIN 0x1D58B6..0x1D5ADB: right button released while dragging: drop
    const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2); // live position
    let t = 0x12;
    if (mx > 0x10 && mx < 0x50 && my > 0x50 && my < 0xa2) t = m.u8(m.g.x214ad4); // [WF] MAIN 0x1D58BC..0x1D58EA
    else if (mx > 0x50 && mx < 0x90 && my > 0x50 && my < 0xa2) t = m.u8(m.g.x214ad5); // [WF] MAIN 0x1D58EF..0x1D591E
    else if (mx > 0x10 && mx < 0x50 && my > 0xa2 && my < 0xf6) t = m.u8(m.g.x214ad6); // [WF] MAIN 0x1D5923..0x1D5952
    else if (mx > 0x50 && mx < 0x90 && my > 0xa2 && my < 0xf6) t = m.u8(m.g.x214ad7); // [WF] MAIN 0x1D5954..0x1D597F
    if (t === 0x12 || m.u8(agentAt(m, t)) === 0xff) t = sel(); // [WF] MAIN 0x1D598D..0x1D59D8
    let c = run1D74D0(m, t); // [WF] MAIN 0x1D59E2
    if (c > 7) { t = sel(); c = run1D74D0(m, t); } // [WF] MAIN 0x1D59EE..0x1D5A15 (no second check)
    setSlot(m, t, c, L.dragId, L.dragAmmo); // [WF] MAIN 0x1D5A17..0x1D5A62
    L.slot = firstFree(m, sel(), 0, 0x1d5aca); // [WF] MAIN 0x1D5A6A..0x1D5ACA
    L.item = 0; L.owned = 0; L.drag = 0; // [WF] MAIN 0x1D5ACC..0x1D5AD8
    toKeys = true; // [WF] MAIN 0x1D5ADB JMP 0x1D5880
  } else {
    // [WF] MAIN 0x1D5AE0..: latched clicks
    if (m.u8(m.g.x214b6f) !== 0 || m.u8(m.g.x214b6e) !== 0) {
      m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1D5AF4
      const x = m.u16(m.g.x214b52), y = m.u16(m.g.x214b54);
      if (x > 0x14 && x < 0x8c && y > 0x98 && y < 0x9e) L.button = 0x17; // [WF] MAIN 0x1D5AFA..0x1D5B25
      else L.button = hit1D6E50(m, m.g.x20f5e0, 1, 0x18); // [WF] MAIN 0x1D5B2B..0x1D5B3C
    }
    if (m.u8(m.g.x214b6e) !== 0) toKeys = rightClick(m, L); // [WF] MAIN 0x1D5B3F..0x1D5EB1
  }
  if (toKeys || L.button === 0x18) L.button = hit1D6E50(m, m.g.x20f5e0, 0, 0x18); // [WF] MAIN 0x1D587A..0x1D5891
  const r = dispatch(m, ctx, L);
  if (r === "accept") return r; // stop at 0x1D6010 (screens.js teamAccept continues)
  // [WF] MAIN 0x1D6809..0x1D6817
  L.button = 0x18;
  cursorDraw(m);
  cursorDone(m);
  if (L.exit !== 0) return teamExit(m, ctx, L); // [WF] MAIN 0x1D681C..0x1D6820
  applyEvents(m, opts.late);
  L.frame = (L.frame + 1) & 0xffff; // [WF] MAIN 0x1D3D61..0x1D3D6A
  return null;
}

// [WF] MAIN 0x1D5B4C..0x1D5EB1: right-button click. Returns true when the
// code continues at 0x1D5880 (key hit test overriding the button), false for
// 0x1D587A (switch on the clicked button).
function rightClick(m, L) {
  m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1D5B4E
  const x = m.u16(m.g.x214b52), y = m.u16(m.g.x214b54);
  const a = boxAgent(m, L.sel);
  if (L.button === 0x15 && L.item !== 0 && x > 0x1f4 && x < 0x272 && y > 0x126 && y < 0x13c) {
    // [WF] MAIN 0x1D5BA4..0x1D5C88: refill every slot of the selected agent
    for (let k = 0; k < 8; k++) {
      const id = slotId(m, a, k);
      if (id === 0) continue; // [WF] MAIN 0x1D5C06
      const full = m.u16(m.g.x20e76a + 2 * id), ammo = slotAmmo(m, a, k); // [WF] MAIN 0x1D5C19..0x1D5C20
      const cost = Math.imul(m.u16(m.g.x20e742 + 2 * id), (full - ammo) | 0) >>> 0; // [WF] MAIN 0x1D5C2A..0x1D5C3C
      if (cost > money(m)) continue; // [WF] MAIN 0x1D5C3F..0x1D5C45 (unsigned JA)
      if (!(full > ammo)) continue; // [WF] MAIN 0x1D5C47..0x1D5C4A (signed)
      if (m.i16(W(m, id) + 0x11) !== 0x960) continue; // [WF] MAIN 0x1D5C4C..0x1D5C5C
      setMoney(m, money(m) - cost); // [WF] MAIN 0x1D5C5E
      m.setU16(agentAt(m, a) + 8 + 4 * k, m.u16(m.g.x20e76a + 2 * slotId(m, a, k))); // [WF] MAIN 0x1D5C64..0x1D5C75
    }
    return true; // [WF] MAIN 0x1D5C8E
  }
  if (L.button >= 0xb && L.button <= 0x12 && slotId(m, a, L.button - 0xb) !== 0) {
    // [WF] MAIN 0x1D5CA8..0x1D5DEA: pick up the weapon in slot (button - 11)
    const k = L.button - 0xb;
    L.slot = k; // [WF] MAIN 0x1D5CFE
    L.owned = 1; // [WF] MAIN 0x1D5D15
    L.button = 0x18; // [WF] MAIN 0x1D5D1E
    L.item = slotId(m, a, k) & 0xff; // [WF] MAIN 0x1D5D21
    L.mode = 2; // [WF] MAIN 0x1D5D2B
    L.dragId = slotId(m, a, k); // [WF] MAIN 0x1D5D2E (low word)
    L.dragAmmo = m.u16(agentAt(m, a) + 8 + 4 * k); // [WF] MAIN 0x1D5D3B (low word)
    L.drag = 1; // [WF] MAIN 0x1D5D38
    setSlot(m, a, k, 0, 0); // [WF] MAIN 0x1D5D42..0x1D5D4D
    for (let j = 0; j < 7; j++) { // [WF] MAIN 0x1D5D54..0x1D5DEA one compaction pass
      if (slotId(m, a, j) !== 0) continue;
      const o = agentAt(m, a) + 8 + 4 * j;
      m.setU16(o + 2, m.u16(o + 6)); m.setU16(o + 6, 0); // [WF] MAIN 0x1D5DAE..0x1D5DBC
      m.setU16(o, m.u16(o + 4)); m.setU16(o + 4, 0); // [WF] MAIN 0x1D5DC3..0x1D5DD1
    }
    return false; // [WF] MAIN 0x1D5DE4 JNC 0x1D587A (button = 0x18)
  }
  if (L.button <= 3) {
    // [WF] MAIN 0x1D5E09..0x1D5EB1: toggle the box's agent in / out of the team
    const b = agentAt(m, boxAgent(m, L.button));
    if (m.i16(b + 1) <= -1) return true; // [WF] MAIN 0x1D5E4C..0x1D5E56
    if (m.u8(b + 7) !== 0) {
      const n = (m.u8(m.g.x2095c2) - 1) & 0xff;
      m.setU8(m.g.x2095c2, n); // [WF] MAIN 0x1D5E6B..0x1D5E73
      if (n === 0) { m.setU8(b + 7, L.button + 1); m.setU8(m.g.x2095c2, 1); } // [WF] MAIN 0x1D5E7B..0x1D5E85 (the last one stays)
      else m.setU8(b + 7, 0); // [WF] MAIN 0x1D5E90..0x1D5E92
    } else {
      m.setU8(b + 7, L.button + 1); // [WF] MAIN 0x1D5EA5
      m.setU8(m.g.x2095c2, (m.u8(m.g.x2095c2) + 1) & 0xff); // [WF] MAIN 0x1D5E9D..0x1D5EAB
    }
    return true;
  }
  return false; // [WF] MAIN 0x1D5E03 JNZ 0x1D587A
}

// [WF] MAIN 0x1D5894..0x1D58A4: switch(button) via table 0x1D3B80.
function dispatch(m, ctx, L) {
  const b = L.button;
  const a = () => boxAgent(m, L.sel);
  if (b > 0x18) return null; // [WF] MAIN 0x1D589A
  if (b <= 3) { // [WF] MAIN 0x1D5EB6..0x1D5F1E: select box
    L.sel = b;
    L.slot = firstFree(m, a(), 0, 0x1d5f17);
    L.owned = 0;
  } else if (b === 4 || b === 5) { // [WF] MAIN 0x1D5F23 TEAM (cryo) / 0x1D5F33 MODS
    L.owned = 0; L.item = 0; L.mode = b === 4 ? 0 : 1;
  } else if (b === 6) { // [WF] MAIN 0x1D5F45..0x1D5FAD EQUIP
    L.owned = 0; L.item = 0; L.mode = 2;
    L.slot = firstFree(m, a(), 0, 0x1d5fab);
  } else if (b === 7) { // [WF] MAIN 0x1D5FB2 ACCEPT
    if (m.u8(m.g.x2095c2) !== 0) return "accept"; // [WF] MAIN 0x1D5FB9; stops at 0x1D6010
  } else if (b === 8) { // [WF] MAIN 0x1D603D MENU
    L.exit = 1; L.ret = 0;
  } else if (b >= 0xb && b <= 0x12) { // [WF] MAIN 0x1D676C..0x1D67DE weapon slot; DD 0x1D89EB..0x1D8A4A (same writes, locals [EBP-8/-0x14/-0x18/-0x10])
    const k = b - 0xb;
    if (slotId(m, a(), k) !== 0) { L.slot = k; L.item = slotId(m, a(), k) & 0xff; L.owned = 1; L.mode = 2; }
  } else if (b === 0x15) {
    listArea(m, L); // [WF] MAIN 0x1D604C; DD 0x1D8392..0x1D89E6: base modulo stack locals and the 0x42D stride (fdiff 1d604c@1d8392)
  } else if (b === 0x16) { // [WF] MAIN 0x1D67E0..0x1D67F6 RESEARCH
    // [WF] DD 0x1D8A4C: no network-flag test (base 0x1D67E0 tests [0x214B75])
    if (m.build.id === "dd" || m.u8(m.g.x214b75) === 0) { L.exit = 1; L.ret = 0xb; }
  } else if (b === 0x17) { // [WF] MAIN 0x1D67F8..0x1D6805 all-agents toggle
    L.all = L.all !== 0 ? 0 : 1;
  }
  // 9, 10, 19, 20, 0x18: table entries 0x1D6809 (nothing). Their rectangles
  // lie inside button 0x15's, which follows them in 0x20F5E0, so the mouse
  // hit test never returns them; their key bytes are 0.
  return null;
}

// [WF] MAIN 0x1D604C..0x1D6767: click in the right-hand list / buy column (button 0x15).
function listArea(m, L) {
  const a = () => boxAgent(m, L.sel);
  const x = m.u16(m.g.x214b52), y = m.u16(m.g.x214b54);
  if (L.item === 0) {
    const n = L.mode === 1 ? 0x12 : 0x14; // [WF] MAIN 0x1D6056..0x1D6067
    L.item = run1D6900(m, n, x, y).idx & 0xff; // [WF] MAIN 0x1D606D..0x1D60A8
    if (L.mode === 0) { // [WF] MAIN 0x1D60C4..0x1D61F2 cryo chamber: swap the box's agent
      const row = (Math.trunc(((y >> 1) - 0x3e) / 6) + 1) & 0xff; // [WF] MAIN 0x1D60CC..0x1D60EE (SAR fix-up, IDIV)
      if (row !== 0 && row < 0x13 && run1D7540(m, row) === 0 && m.i16(agentAt(m, row - 1) + 1) > -1) {
        const cur = agentAt(m, a());
        if (m.u8(cur + 7) !== 0) m.setU8(m.g.x2095c2, (m.u8(m.g.x2095c2) - 1) & 0xff); // [WF] MAIN 0x1D6153..0x1D6173
        m.setU8(cur + 7, 0); // [WF] MAIN 0x1D61B1
        m.setU8(m.g.x214ad4 + L.sel, row - 1); // [WF] MAIN 0x1D61B8..0x1D61BF
        m.setU8(m.g.x2095c2, (m.u8(m.g.x2095c2) + 1) & 0xff); // [WF] MAIN 0x1D61CD..0x1D61E0
        m.setU8(agentAt(m, row - 1) + 7, L.sel + 1); // [WF] MAIN 0x1D61E6
      }
      L.item = 0; // [WF] MAIN 0x1D61ED..0x1D61EF
    } else if (L.mode === 1) { if (L.item > 0x12) L.item = 0; } // [WF] MAIN 0x1D61F7..0x1D6201
    else if (L.mode === 2) { if (L.item > 0x14) L.item = 0; } // [WF] MAIN 0x1D6209..0x1D6213
    return;
  }
  if (x > 0x1f4 && x < 0x272 && y > 0x13e && y < 0x156) { // [WF] MAIN 0x1D621B..0x1D6251 BUY / SELL
    if (L.mode === 1) { // [WF] MAIN 0x1D6273..0x1D6307
      if (L.owned === 0) {
        if (L.all === 0) run1D7150(m, L.item, L.sel);
        else for (let k = 0; k < 4; k++) if (m.u8(agentAt(m, boxAgent(m, k)) + 7) !== 0) run1D7150(m, L.item, k);
      }
      L.item = 0;
    } else if (L.mode === 2) {
      if (L.owned === 0) { // [WF] MAIN 0x1D630C..0x1D63BB buy
        if (L.all === 0) run1D73A0(m, L.item, L.sel);
        else for (let k = 0; k < 4; k++) if (m.u8(agentAt(m, boxAgent(m, k)) + 7) !== 0) run1D73A0(m, L.item, k);
        L.slot = run1D7460(m, L.sel); // [WF] MAIN 0x1D63B0..0x1D63B8 (item stays selected)
      } else { // [WF] MAIN 0x1D63C0..0x1D65EB sell the held slot
        const k = L.slot, id = slotId(m, a(), k), ammo = slotAmmo(m, a(), k);
        const price = u32(m, W(m, L.item) + 1) | 0; // [0x20BC25 + 501(item-1)]
        if (ammo < m.u16(m.g.x20e76a + 2 * id)) setMoney(m, money(m) + Math.trunc(Math.imul(price, 25) / 100)); // [WF] MAIN 0x1D6436..0x1D6466 IDIV
        else setMoney(m, money(m) + price); // [WF] MAIN 0x1D646E..0x1D6488
        L.item = 0; // [WF] MAIN 0x1D648E
        setSlot(m, a(), k, 0, 0); // [WF] MAIN 0x1D64D9..0x1D64E1
        for (let j = k; j < 7; j++) { // [WF] MAIN 0x1D64E9..0x1D657F shift every later slot down (unconditional)
          const o = agentAt(m, a()) + 8 + 4 * j;
          m.setU16(o + 2, m.u16(o + 6)); m.setU16(o + 6, 0);
          m.setU16(o, m.u16(o + 4)); m.setU16(o + 4, 0);
        }
        L.slot = firstFree(m, a(), 0, 0x1d65e4); // [WF] MAIN 0x1D6585..0x1D65E4
        L.owned = 0; // [WF] MAIN 0x1D65E8
      }
    }
    return; // mode 0: [WF] MAIN 0x1D6257..0x1D625D nothing
  }
  if (x > 0x1f4 && x < 0x272 && y > 0x126 && y < 0x13c) { // [WF] MAIN 0x1D65F0..0x1D66FE RELOAD the held slot
    if (L.owned === 0) return;
    const ag = agentAt(m, a()) + 8 + 4 * L.slot;
    const w = W(m, L.item);
    const cost = Math.imul((m.i16(w + 5) - m.i16(ag)) | 0, u32(m, w + 7)) >>> 0; // [WF] MAIN 0x1D6692..0x1D66A8
    if (cost > money(m)) return; // [WF] MAIN 0x1D66AB..0x1D66B1 (unsigned)
    const own = W(m, m.u16(ag + 2)); // record of the slot's own id
    if (!(m.i16(ag) < m.i16(own + 5))) return; // [WF] MAIN 0x1D66B7..0x1D66D5
    if (m.i16(own + 0x11) !== 0x960) return; // [WF] MAIN 0x1D66DB..0x1D66E4
    setMoney(m, money(m) - cost); // [WF] MAIN 0x1D66EA
    m.setU16(ag, m.u16(w + 5)); // [WF] MAIN 0x1D66F0..0x1D66F7
    return;
  }
  L.item = 0; L.owned = 0; // [WF] MAIN 0x1D6703..0x1D670B
  L.slot = firstFree(m, a(), 0, 0x1d6765); // [WF] MAIN 0x1D670E..0x1D6765
}

// [WF] MAIN 0x1D6826..0x1D6878: team exit (MENU / RESEARCH): exit FLIC
// mselout, sound 2, 0x1EBE70 (heap), return [EBP-0x40].
export function teamExit(m, ctx, L = fe(ctx).session.team) {
  gate(m, 0x1d3bf0); // [WF] build verdict (verdicts.js)
  setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1D6839
  setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1D683E
  copyBytes(m, m.g.x20fe2c, m.g.x2041b8, 17); // [WF] MAIN 0x1D6844..0x1D6848 "data/mselout.dat"
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1D684B
  if (m.u8(m.g.x214b7a) && m.u8(m.g.x2093af)) ctx.ail?.playSample?.(2); // [WF] MAIN 0x1D6851 0x1EC860(2) (no region bytes)
  flic1F0588(m, ctx, 0, 0, m.g.x20f988); // [WF] MAIN 0x1D6862
  fe(ctx).session.team = null;
  return L.ret; // [WF] MAIN 0x1D686F; the dispatcher then calls 0x1EBF20(ret) (0x1EBC12..0x1EBC30)
}
// ACCEPT from 0x1D6010: screens.js teamAccept (PROVEN on menu1-3). Note: it
// does not call the 0x1EC860(2) audio hook of 0x1D6851.
export function teamAccept(m, ctx, { head = false } = {}) {
  gate(m, 0x1d3bf0); // [WF] build verdict (verdicts.js)
  fe(ctx).session.team = null;
  if (head) return teamAcceptHead(m, ctx); // DD network: up to the team exit FLIC (state 12 follows)
  return teamAcceptSrc(m, ctx);
}
export { s16 };
