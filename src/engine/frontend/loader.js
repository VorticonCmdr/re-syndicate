// [WF] Front-end file loader shared by the title prologue (0x1EB630, title.js)
// and the post-mission sound-1 reload (0x1EC04F, exit.js). Moved out of
// title.js unchanged (drafts/ai4); see title.js's header for the environment inputs.
import { Unported } from "./screens.js";
import { unpack1F0AD4 } from "../sim/rncstate.js";
import { DATA_ADDRESS, DATA_END } from "../sim/machine.js";

const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
const cstring = (m, a) => { let s = ""; for (let c; (c = m.u8(a)) !== 0; a++) s += String.fromCharCode(c); return s; };

export function fe(ctx) {
  ctx.frontend ??= {};
  ctx.frontend.env ??= {};
  ctx.frontend.session ??= { heap: new Map() };
  ctx.frontend.session.heap ??= new Map();
  return ctx.frontend;
}
export function env(ctx, key, at) {
  const v = fe(ctx).env[key];
  if (v === undefined) throw new Unported(at, `environment input ${key} not supplied`);
  return v;
}
export function file(ctx, name) {
  const b = ctx.files?.get(name.toLowerCase());
  if (!b) throw new Unported(0x1cf110, `file ${name} not supplied in ctx.files`);
  return b;
}
// Data region -> machine, every other linear address -> sparse heap pages
// (same page layout as screens.js, so later screens share ctx.frontend.session.heap).
export function bus(m, heap) {
  const page = (a) => { const k = a >>> 12; let p = heap.get(k); if (!p) { p = new Uint8Array(4096); heap.set(k, p); } return p; };
  const [lo, hi] = m.build.data;
  const inRegion = (a) => a >= lo && a < hi;
  const mem = {
    g: m.g, // global address table (src/engine/builds.js)
    u8(a) { return inRegion(a) ? m.u8(a) : page(a)[a & 0xfff]; },
    setU8(a, v) { if (inRegion(a)) m.setU8(a, v & 0xff); else page(a)[a & 0xfff] = v & 0xff; },
    u16(a) { return mem.u8(a) | (mem.u8(a + 1) << 8); },
    setU16(a, v) { mem.setU8(a, v); mem.setU8(a + 1, v >>> 8); },
    u32(a) { return (mem.u16(a) | (mem.u16(a + 2) << 16)) >>> 0; },
    setU32(a, v) { mem.setU16(a, v & 0xffff); mem.setU16(a + 2, (v >>> 16) & 0xffff); },
  };
  return mem;
}

// ------------------------------------------------------------ loaders
const isRnc = (b) => b[0] === 0x52 && b[1] === 0x4e && b[2] === 0x43 && b[3] === 1;
const size1CF240 = (b) => (isRnc(b) ? ((b[4] << 24) | (b[5] << 16) | (b[6] << 8) | b[7]) >>> 0 : b.length); // [WF] MAIN 0x1CF240
// 0x1CF069..0x1CF08E: read(handle, dst, size); short read (packed file) -> unpack in place.
function readAndUnpack(mem, ctx, dst, size, raw) {
  const n = Math.min(size, raw.length);
  for (let i = 0; i < n; i++) mem.setU8(dst + i, raw[i]); // [WF] MAIN 0x1CF06F 0x1CF190
  if (n === size) return; // [WF] MAIN 0x1CF07A
  if (isRnc(raw)) {
    const tail = fe(ctx).env.rncTail ?? [0, 0, 0, 0];
    for (let i = 0; i < tail.length; i++) mem.setU8(dst + size + raw[0x10] + i, tail[i]);
  }
  unpack1F0AD4(mem, dst, dst); // [WF] MAIN 0x1CF08E
}
// 0x1CED40(size): [0x207F20] += size; nmalloc(size + 0x100) (result = input).
function malloc1CED40(m, ctx, st, size, name) {
  setU32(m, m.g.x207f20, u32(m, m.g.x207f20) + size); // [WF] MAIN 0x1CED44..0x1CED52
  const ptr = env(ctx, "alloc", 0x1ced58)[st.alloc++]; // [WF] MAIN 0x1CED58
  if (!ptr) throw new Unported(0x1cef0d, `malloc result for ${name} not supplied (failure path)`);
  st.heapCall = true;
  return ptr >>> 0;
}
// 0x1CEDA0(record): one record of a load table.
function load1CEDA0(m, ctx, st, r) {
  const mem = bus(m, fe(ctx).session.heap);
  const name = cstring(m, r);
  const slot = u32(m, r + 0x1c);
  if (m.u8(r) === 0x2a) { // [WF] MAIN 0x1CEDAB '*': buffer without a file
    if (m.u8(r + 0x28) & 1) throw new Unported(0x1cedbe, "'*' record with DPMI flag");
    if (u32(m, slot) !== 0) throw new Unported(0x1cee9c, "'*' record already allocated (free path)");
    const size = u32(m, r + 0x24); // [WF] MAIN 0x1CEEB2 (preset size, no 0x1CF240)
    const ptr = malloc1CED40(m, ctx, st, size, name); // [WF] MAIN 0x1CEEB6
    setU32(m, slot, ptr); // [WF] MAIN 0x1CEECB
    const end = u32(m, r + 0x20);
    if (end) setU32(m, end, ptr + size); // [WF] MAIN 0x1CEECD..0x1CEED9
    for (let a = ptr; a < ptr + size; a++) mem.setU8(a, 0); // [WF] MAIN 0x1CEEE0..0x1CEEEB zero fill
    return;
  }
  const raw = file(ctx, name); // [WF] MAIN 0x1CEF00 0x1CF110 open (failure -1 not ported)
  if (m.u8(r + 0x28) & 1) { // [WF] MAIN 0x1CEF13 DPMI record
    if (u32(m, slot) !== 0) throw new Unported(0x1cef25, "DPMI record already allocated (0x101 free)");
    const size = size1CF240(raw);
    setU32(m, r + 0x24, size); // [WF] MAIN 0x1CEF53..0x1CEF60
    // [WF] MAIN 0x1CEF63..0x1CEF81 DPMI 0x100, (size + 0x110) >> 4 paragraphs; errors 7/8/0x8011 not ported
    const d = env(ctx, "dosAlloc", 0x1cef81);
    const base = (d.segment << 4) >>> 0;
    setU32(m, slot, base); // [WF] MAIN 0x1CEFC6..0x1CEFCC (segment << 4)
    m.setU16(r + 0x2a, d.selector); // [WF] MAIN 0x1CEFCE..0x1CEFD2
    const end = u32(m, r + 0x20);
    if (end) setU32(m, end, base + size); // [WF] MAIN 0x1CEFD6..0x1CEFE4
    for (let a = base; a < base + size; a++) mem.setU8(a, 0); // [WF] MAIN 0x1CEFE6..0x1CF002 zero fill
    readAndUnpack(mem, ctx, base, size, raw); // [WF] MAIN 0x1CF069..
    return;
  }
  if (u32(m, slot) !== 0) throw new Unported(0x1cf00d, "free of an already loaded file");
  const size = size1CF240(raw);
  setU32(m, r + 0x24, size); // [WF] MAIN 0x1CF02D
  const ptr = malloc1CED40(m, ctx, st, size, name); // [WF] MAIN 0x1CF030
  setU32(m, slot, ptr); // [WF] MAIN 0x1CF03E..0x1CF041
  const end = u32(m, r + 0x20);
  if (end) setU32(m, end, ptr + size); // [WF] MAIN 0x1CF043..0x1CF04F
  readAndUnpack(mem, ctx, ptr, size, raw);
}
// 0x1CEC20(table): every 0x2C-byte record until +0x1C == 0; failures (return <= 0) print and exit: not ported.
export function load1CEC20(m, ctx, st, table) {
  for (let r = table; u32(m, r + 0x1c) !== 0; r += 0x2c) load1CEDA0(m, ctx, st, r); // [WF] MAIN 0x1CEC27..0x1CECA0
}

// ------------------------------------------------------------ prologue helpers
// 0x1EC750: sound-1.tab entries 1.. get their sample address (heap) and are registered with AIL.
export function samples1EC750(m, ctx) {
  const tab = u32(m, m.g.x209380);
  if (tab === 0 || m.u8(m.g.x214b7a) === 0) return; // [WF] MAIN 0x1EC754..0x1EC765
  const mem = bus(m, fe(ctx).session.heap);
  for (let e = tab + 0x20; e < u32(m, m.g.x209384); e += 0x20) { // [WF] MAIN 0x1EC76D..0x1EC7B0
    const a = (mem.u32(e + 0x12) + u32(m, m.g.x20937c)) >>> 0; // [WF] MAIN 0x1EC774..0x1EC77D
    mem.setU32(e + 0xe, a << 12); // [WF] MAIN 0x1EC77F..0x1EC784
    mem.setU32(e + 0x12, a); // [WF] MAIN 0x1EC79D ([ESI-0xE] after ESI += 0x20)
    ctx.ail?.registerSample?.(a); // [WF] MAIN 0x1EC7A0 0x1F03D9 (AIL function 0x85, driver)
  }
}
// 0x1EB6A8..0x1EB70C: sprite tables (pointer += sprite data base, bytes +4/+5 doubled), heap only.
export function fixSprites(m, ctx, tab, end, data, at) {
  const mem = bus(m, fe(ctx).session.heap);
  const t = u32(m, tab), e = u32(m, end), base = u32(m, data);
  if (e < t || (e - t) % 6 !== 0) throw new Unported(at, "sprite table end not reachable in steps of 6");
  for (let a = t; a !== e; a += 6) {
    mem.setU32(a, mem.u32(a) + base);
    mem.setU8(a + 4, mem.u8(a + 4) << 1);
    mem.setU8(a + 5, mem.u8(a + 5) << 1);
  }
}

