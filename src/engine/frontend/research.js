// [WF] DRAFT (subagent, drafts/team2 research fork; integrated in drafts/integrate2): data effects of the
// research screen 0x1E8B00 (dispatcher state 11) and the research-day commit
// 0x1EA1C0. Static transcription of /flat/MAIN.canon.bin (canonical-boot
// linear addresses); nothing here is confirmed live. DOM-free, integer-only.
// No original machine code is executed.
//
// Sync points: a "frame" runs from the pacer call 0x1E9D5A to the next one
// (same convention as screens.js: events applied right after the pacer).
// researchEntry covers 0x1E8B00..0x1E9D57 (after the dispatcher's 0x1EBF20(11)
// entry FLIC, which the caller runs). The exit runs on to the RET at 0x1E9E4F;
// the dispatcher then only does 0x1EBC16.. (0x1EBF20(new state)), see
// researchExit.
//
// Tables (record layouts as the code reads them; meaning [WF]):
//   0x2097B0 + 0x1EB*i  "mods" list (mode 0, list n = 0x12): +0 name index
//       (0x208A68[3*idx + lang]; 0xFF ends the list), +1 i32 cost, +5 desc
//       index (0x208990[3*idx + lang]), +6 u16 hourly funding unit, +8 i16
//       state (-1 unavailable, 0..0x63 researchable, 0x960 done), +0xA
//       10x24 u16 progress graph, +0x1EA next record to unlock.
//   0x20BC24 + 0x1F5*i  "equip" list (mode 1, list n = 0x14): +0 id (name
//       0x208B40[3*id + lang]; 0xFF ends), +1 i32 cost (negated by 0x1EA1C0
//       while negative), +5 i16 ammo, +7 i32 shot, +0xB i16 range, +0xD u16
//       hourly funding unit (read as a dword at 0x1E937D), +0x11 i16 state,
//       +0x13 10x24 u16 graph, +0x1F4 category (0 = own name, 1..4 =
//       AUTOMATIC/HEAVY/ASSAULT/MISCELLANEOUS).
//   0x2095C4 u8 state (2 idle, 1 = commit pending, 0/3 hourly step on),
//   0x2095C5 u8 kind (0 none, 1 mods table, 2 equip table), 0x2095C6 u8 item,
//   0x2095C7 i32 funding step (-1 none, 0..9; cost factor u16 0x20F98C[step]),
//   0x2095CB u16 funding unit, 0x2095CD 10x24 u16 edit graph.
//
// researchLocals (fe(ctx).session.research; the original's stack frame,
// EBP = entry ESP - 0x86 after `sub ebp,0x82`; inside the dead-stack
// exclusion, so not region bytes):
//   { exit [EBP+0x66] u8, button [EBP+0x76] u8, mode [EBP+0x6E] u8 (1 equip,
//     0 mods), detail [EBP+0x7A] u8 (detail panel shown), detailItem
//     [EBP+0x6A] u8 (1-based), selected [EBP+0x7E] u8 (item picked in the left
//     list), item [EBP+0x72] u8 (0-based; NOT initialised by the entry:
//     UNKNOWN_RESEARCH_ITEM0, taken from env.researchItem or 0), frame
//     [EBP+0x46] u16 (0xFFFF at entry, +1 per pacer call), ret [EBP+0x3E] }
import { gate } from "./verdicts.js";
import { run1CC840 } from "../sim/pacer.js";
import {
  Unported, flic1F0588, fe, applyEvents, cursorDraw, cursorDone, copyBytes, hit1D6E50,
} from "./screens.js";
import { run1EA1C0 } from "./research-commit.js";

export { run1EA1C0 };
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
const cstring = (m, a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; };
const s8 = (v) => (v << 24) >> 24;
const s16 = (v) => (v << 16) >> 16;
const i32 = (m, a) => m.view.getInt32(m.offset(a, 4), true);
export const MODS_SIZE = 0x1eb; // MODS = g.x2097b0
export const EQUIP_SIZE = 0x1f5; // EQUIP = g.x20bc24
// GRAPH = g.x2095cd // 10 rows x 24 u16
// RESEARCH_BUTTONS = g.x20f6d0 // 10-byte records, end id 8

// 0x1EA1C0: research-commit.js (one implementation, shared with screens/exit/menus).

// ------------------------------------------------------------ helpers
// 0x1EA380(i, buf): equip item name. Category 0: if id == 0xE it is first
// rewritten to 0x10 (a data effect inside a drawing call), then the name is
// 0x208B40[3*id + lang]. Categories 1..4: generic names (0x208810..0x208834).
// write = false: pure (renderer).
export function name1EA380(m, i, write = true) {
  const r = m.g.x20bc24 + Math.imul(i & 0xff, EQUIP_SIZE);
  const cat = m.u8(r + 0x1f4); // [WF] MAIN 0x1EA396
  const lang = m.u8(m.g.x20e53d);
  if (cat === 0) {
    if (m.u8(r) === 0xe && write) m.setU8(r, 0x10); // [WF] MAIN 0x1EA3A0..0x1EA3A9
    const id = m.u8(r) === 0xe ? 0x10 : m.u8(r);
    return cstring(m, u32(m, m.g.x208b40 + 4 * (id * 3 + lang))); // [WF] MAIN 0x1EA3BC..0x1EA3D9
  }
  if (((cat - 1) & 0xff) > 3) return null; // [WF] MAIN 0x1EA3EA..0x1EA3EC: buffer left as it was
  return cstring(m, u32(m, [m.g.x208810, m.g.x20881c, m.g.x208828, m.g.x208834][cat - 1] + 4 * lang)); // [WF] MAIN 0x1EA3F3 table 0x1EA364
}
// 0x1D6900(n, mx, my, &row, flag, x0, y0, x1, y1, yb): list pick. Returns
// { k (1-based record, 0 = none), row (or null when the rectangle test failed) }.
// flag 0 counts done records (state 0x960), flag 1 researchable ones (0 <= state < 0x64).
export function pick1D6900(m, n, mx, my, flag, x0, y0, x1, y1, yb) {
  if (!(mx > x0 * 2 && mx < x1 * 2 && my > y0 * 2 && my < y1 * 2)) return { k: 0, row: null }; // [WF] MAIN 0x1D6909..0x1D695A
  const q = Math.trunc((my - yb * 2) / 0xc); // [WF] MAIN 0x1D6960..0x1D6975 IDIV
  const row = q & 0xff; // [WF] MAIN 0x1D6981..0x1D6983 (word, AH = 0)
  let dl = s8(q);
  let k = 0;
  if (dl >= n) return { k: 0, row }; // [WF] MAIN 0x1D6988..0x1D6990
  let base, stride, off;
  if (n === 0x14) { base = m.g.x20bc24; stride = EQUIP_SIZE; off = 0x11; } // [WF] MAIN 0x1D69AC
  else if (n === 0x12) { base = m.g.x2097b0; stride = MODS_SIZE; off = 8; } // [WF] MAIN 0x1D69F1
  else return { k: 0, row }; // [WF] MAIN 0x1D6996..0x1D69A6 -> 0x1D6A2D (k = 0)
  for (let r = base; dl > -1; r += stride) { // [WF] MAIN 0x1D69B5..0x1D69BB / 0x1D69F6..0x1D69FC
    k++;
    if (k > n) break; // [WF] MAIN 0x1D69C2 / 0x1D69FF
    const st = m.i16(r + off);
    if (flag === 0 ? st === 0x960 : st >= 0 && st < 0x64) dl = s8(dl - 1); // [WF] MAIN 0x1D69CB..0x1D69E8
  }
  if (k > n) k = 0; // [WF] MAIN 0x1D6A2D..0x1D6A32
  return { k, row };
}
// 0x203D88(buf, v): decimal without sign (subtract powers of ten, signed tests).
export function udec203D88(v) {
  let eax = v | 0, s = "";
  for (const p of [1000000000, 100000000, 10000000, 1000000, 100000, 10000, 1000, 100, 10, 1]) {
    let d = 0;
    for (;;) { eax = (eax - p) | 0; if (eax < 0) break; d++; } // [WF] MAIN 0x203D9B..0x203DA5
    eax = (eax + p) | 0;
    const c = (d + 0x30) & 0xff;
    if (c === 0x30 && s === "") continue; // [WF] MAIN 0x203DB0..0x203DBA leading zeros
    s += String.fromCharCode(c);
  }
  return s === "" ? "0" : s; // [WF] MAIN 0x203DC4..0x203DCD
}

// ------------------------------------------------------------ locals
export function researchLocals(m, ctx) {
  const s = fe(ctx).session;
  if (!s.research) {
    // [WF] MAIN 0x1E8B12..0x1E8B2F entry values; item: uninitialised stack byte (input)
    s.research = { exit: 0, button: 8, mode: 1, detail: 0, detailItem: 0, selected: 0,
      item: (fe(ctx).env.researchItem ?? 0) & 0xff, frame: 0xffff, ret: 0 };
  }
  return s.research;
}

// ------------------------------------------------------------ entry
// 0x1E8B00..0x1E8B56 (then JMP 0x1E9D52 to the first pacer call).
export function researchEntry(m, ctx) {
  gate(m, 0x1e8b00); // [WF] build verdict (verdicts.js)
  fe(ctx).session.research = null;
  researchLocals(m, ctx); // [WF] MAIN 0x1E8B12..0x1E8B2F
  m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E8B33
  m.setU8(m.g.x214b6e, 0); // [WF] MAIN 0x1E8B39
  // [WF] MAIN 0x1E8B4E 0x1ECA90 title "RESEARCH" into the background (heap)
}

// Data effects of the drawing part 0x1E9D77..0x1E987A: only the 0x1EA380
// calls (id 0xE -> 0x10) and 0x1ECCC0 (TAB -> space in the shown text).
function drawEffects(m, L) {
  const kind = m.u8(m.g.x2095c5);
  if (kind !== 0 && kind !== 1) name1EA380(m, m.u8(m.g.x2095c6)); // [WF] MAIN 0x1E8F96..0x1E8FE5
  if (L.detail !== 0 && L.mode !== 1) { // [WF] MAIN 0x1E9223..0x1E9235 0x1D6A40(1, k) -> 0x1ECCC0
    const r = m.g.x2097b0 + Math.imul(((L.detailItem - 1) & 0xffffffff) | 0, MODS_SIZE);
    const p = u32(m, m.g.x208990 + 12 * m.u8(r + 5) + 4 * m.u8(m.g.x20e53d));
    for (let a = p; m.u8(a) !== 0; a++) if (m.u8(a) === 9) throw new Unported(0x1eccc0, "TAB in a research description (0x1ECCC0 rewrites it)");
  }
  if (L.selected !== 0) { // [WF] MAIN 0x1E92CA
    if (L.mode === 1) name1EA380(m, L.item); // [WF] MAIN 0x1E9355
    return;
  }
  if (L.mode !== 1) return; // [WF] MAIN 0x1E966F (mods list: names from 0x208A68, no writes)
  for (let i = 0; m.u8(m.g.x20bc24 + Math.imul(i, EQUIP_SIZE)) !== 0xff; i++) { // [WF] MAIN 0x1E9677..0x1E96D9
    const st = m.i16(m.g.x20bc24 + Math.imul(i, EQUIP_SIZE) + 0x11);
    if (st >= 0 && st < 0x64) name1EA380(m, i & 0xff); // [WF] MAIN 0x1E96A6
  }
  const { k } = pick1D6900(m, 0x14, m.u16(m.g.x2093c0), m.u16(m.g.x2093c2), 1, 8, 0x28, 0x48, 0x67, 0x2b); // [WF] MAIN 0x1E96FF
  if (k !== 0 && k !== L.item + 1) name1EA380(m, (k - 1) & 0xff); // [WF] MAIN 0x1E9712..0x1E9733
}

// Load the edit graph from item `item` of the current mode (0x1E9BDA..0x1E9CFF).
function startResearch(m, L) {
  const kind = m.u8(m.g.x2095c5);
  if (kind === 1) { // [WF] MAIN 0x1E9B05..0x1E9B70 commit the running edit into its mods record
    for (let i = 0; i < 10; i++) for (let j = 0; j < 24; j++)
      m.setU16(m.g.x2097ba + Math.imul(m.u8(m.g.x2095c6), MODS_SIZE) + i * 48 + j * 2, m.u16(m.g.x2095cd + i * 48 + j * 2)); // [WF] MAIN 0x1E9B5C
  } else if (kind === 2) { // [WF] MAIN 0x1E9B72..0x1E9BD8 (no cost negation here, unlike 0x1EA1C0)
    for (let i = 0; i < 10; i++) for (let j = 0; j < 24; j++)
      m.setU16(m.g.x20bc37 + Math.imul(m.u8(m.g.x2095c6), EQUIP_SIZE) + i * 48 + j * 2, m.u16(m.g.x2095cd + i * 48 + j * 2)); // [WF] MAIN 0x1E9BC6
  }
  m.setU8(m.g.x2095c4, 0); // [WF] MAIN 0x1E9BDC
  m.setU8(m.g.x2095c6, L.item); // [WF] MAIN 0x1E9BE7
  if (L.mode === 1) { // [WF] MAIN 0x1E9BEC
    const r = Math.imul(L.item, EQUIP_SIZE);
    m.setU8(m.g.x2095c5, 2); // [WF] MAIN 0x1E9C10
    m.setU16(m.g.x2095cb, m.u16(m.g.x20bc31 + r)); // [WF] MAIN 0x1E9C09..0x1E9C16
    for (let i = 0; i < 10; i++) for (let j = 0; j < 24; j++) m.setU16(m.g.x2095cd + i * 48 + j * 2, m.u16(m.g.x20bc37 + r + i * 48 + j * 2)); // [WF] MAIN 0x1E9C53..0x1E9C5C
  } else {
    const r = Math.imul(L.item, MODS_SIZE);
    m.setU8(m.g.x2095c5, 1); // [WF] MAIN 0x1E9C91
    m.setU16(m.g.x2095cb, m.u16(m.g.x2097b6 + r)); // [WF] MAIN 0x1E9C8A..0x1E9C97
    for (let i = 0; i < 10; i++) for (let j = 0; j < 24; j++) m.setU16(m.g.x2095cd + i * 48 + j * 2, m.u16(m.g.x2097ba + r + i * 48 + j * 2)); // [WF] MAIN 0x1E9CDA..0x1E9CE2
  }
  setU32(m, m.g.x2095c7, 0); // [WF] MAIN 0x1E9CF6..0x1E9CFA
  L.selected = 0; // [WF] MAIN 0x1E9CFF
}

// ------------------------------------------------------------ one frame
// researchFrame: from the pacer call 0x1E9D5A to the next one. Returns null,
// or the screen's return value (7 ACCEPT, 0 MENU) after its exit (mresout FLIC).
export function researchFrame(m, ctx, events, opts = {}) {
  gate(m, 0x1e8b00); // [WF] build verdict (verdicts.js)
  const L = researchLocals(m, ctx);
  run1CC840(m, ctx, 0xfc0); // [WF] MAIN 0x1E9D5A (return value ignored)
  L.frame = (L.frame + 1) & 0xffff; // [WF] MAIN 0x1E9D57 / 0x1E9D65..0x1E9D69
  applyEvents(m, events);
  if (m.u8(m.g.x2095c4) === 1) run1EA1C0(m, ctx); // [WF] MAIN 0x1E9D5F..0x1E9D72 (every frame, not only at a rollover)
  // 0x1E9D77..0x1E987A drawing (background, buttons, clock, logo, money, graph, lists)
  drawEffects(m, L);
  // ---- input 0x1E987A
  if (m.u8(m.g.x214b6f) !== 0) { // [WF] MAIN 0x1E987A
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E988E
    L.button = hit1D6E50(m, m.g.x20f6d0, 1, 8); // [WF] MAIN 0x1E9894
  }
  if (L.button === 8) L.button = hit1D6E50(m, m.g.x20f6d0, 0, 8); // [WF] MAIN 0x1E989F..0x1E98B6 key shortcuts
  switch (L.button) { // [WF] MAIN 0x1E98C9 table 0x1E8AE0
    case 0: // FUNDING+ 0x1E98D1
      if (L.selected === 0 && m.u8(m.g.x2095c5) !== 0) {
        const f = i32(m, m.g.x2095c7);
        if (f === -1) setU32(m, m.g.x2095c7, 0); // [WF] MAIN 0x1E9914..0x1E9916
        else { setU32(m, m.g.x2095c7, f + 1); if (f + 1 === 10) setU32(m, m.g.x2095c7, 9); } // [WF] MAIN 0x1E98F3..0x1E9905
      }
      break;
    case 1: // FUNDING- 0x1E9921
      if (L.selected === 0 && m.u8(m.g.x2095c5) !== 0) {
        const f = i32(m, m.g.x2095c7);
        if (f !== -1) { setU32(m, m.g.x2095c7, f - 1); if (f - 1 < 0) setU32(m, m.g.x2095c7, 0xffffffff); } // [WF] MAIN 0x1E9938..0x1E9958
      }
      break;
    case 2: L.mode = 0; L.detail = 0; L.selected = 0; break; // [WF] MAIN 0x1E9967 MODS (F1)
    case 3: L.mode = 1; L.detail = 0; L.selected = 0; break; // [WF] MAIN 0x1E9977 EQUIP (key F1 shadowed by button 2)
    case 4: L.ret = 7; L.exit = 1; break; // [WF] MAIN 0x1E998B ACCEPT (ENTER)
    case 5: L.ret = 0; L.exit = 1; break; // [WF] MAIN 0x1E999B MENU (ESC)
    case 6: // detail panel 0x1E99AA
      if (L.detail === 0) {
        const n = L.mode !== 0 ? 0x14 : 0x12; // [WF] MAIN 0x1E99B0..0x1E99BC
        L.detailItem = pick1D6900(m, n, m.u16(m.g.x214b52), m.u16(m.g.x214b54), 0, 0xfa, 0x35, 0x139, 0xab, 0x38).k & 0xff; // [WF] MAIN 0x1E99F0..0x1E99F8
        if (L.detailItem !== 0) L.detail = 1; // [WF] MAIN 0x1E9A03
      } else L.detail = 0; // [WF] MAIN 0x1E9A0C
      break;
    case 7: // left list 0x1E9A16
      if (L.selected === 0) {
        const n = L.mode === 1 ? 0x14 : 0x12; // [WF] MAIN 0x1E9A20
        const k = pick1D6900(m, n, m.u16(m.g.x2093c0), m.u16(m.g.x2093c2), 1, 8, 0x28, 0x48, 0x67, 0x2b).k; // [WF] MAIN 0x1E9A6C (live mouse position)
        if (k !== 0 && k !== L.item + 1) { L.selected = 1; L.item = (k - 1) & 0xff; } // [WF] MAIN 0x1E9A7F..0x1E9A99
      } else {
        const x = m.u16(m.g.x214b52), y = m.u16(m.g.x214b54);
        if (x > 0x10 && x < 0x92 && y > 0x9e && y < 0xb8) startResearch(m, L); // [WF] MAIN 0x1E9AA1..0x1E9AD6 RESEARCH
        const mx = m.u16(m.g.x2093c0), my = m.u16(m.g.x2093c2);
        if (mx > 0x10 && mx < 0x92 && my > 0xb6 && my < 0xd0) { L.selected = 0; L.item = 0; } // [WF] MAIN 0x1E9D02..0x1E9D32 CANCEL (live mouse position)
      }
      break;
    default: break; // 8: nothing
  }
  L.button = 8; // [WF] MAIN 0x1E9D35
  cursorDraw(m); // [WF] MAIN 0x1E9D39
  cursorDone(m); // [WF] MAIN 0x1E9D43 (after 0x1EBEC0)
  if (L.exit !== 0) { // [WF] MAIN 0x1E9D48
    setU32(m, m.g.x20909c, 1); // [WF] MAIN 0x1E9E0D
    setU32(m, m.g.x209094, 0); // [WF] MAIN 0x1E9E13
    copyBytes(m, m.g.x20fe2c, m.g.x207878, 17); // [WF] MAIN 0x1E9E19..0x1E9E1D "data/mresout.dat"
    m.setU8(m.g.x214b6f, 0); // [WF] MAIN 0x1E9E20
    if (m.u8(m.g.x214b7a) && m.u8(m.g.x2093af)) ctx.ail?.playSample?.(2); // [WF] MAIN 0x1E9E26 0x1EC860(2): no region bytes
    flic1F0588(m, ctx, 0, 0, m.g.x20f988); // [WF] MAIN 0x1E9E35
    // 0x1E9E3D 0x1EBE70 save background (heap)
    const ret = L.ret;
    fe(ctx).session.research = null;
    return ret; // [WF] MAIN 0x1E9E42 EAX = [EBP+0x3E]
  }
  applyEvents(m, opts.late);
  return null;
}

// Dispatcher after case 11 returned (0x1EBC12..0x1EBC30): nothing but the
// 0x1EBF20(new) entry, since the screen only returns 7 or 0.
export function researchExit(m, ctx, state) {
  gate(m, 0x1e8b00); // [WF] build verdict (verdicts.js)
  if (state === 11 || state === 6 || state === 10) throw new Unported(0x1ebc28, `research returned ${state}`);
  return "enter";
}
