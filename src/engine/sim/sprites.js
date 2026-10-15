// Port of MAIN 0x1D1480 (mission-loop call at 0x1C42F7): world sprite pass.
// Drafted by a subagent ([WF] tags), integrated by the main session; its
// data-region effects on exercised paths are [PROVEN] by tools/replay-segment.js.
//
// Data-region effects only (pixels go to the heap screen buffer and are not
// modelled). Not modelled either: the sprite occlusion mask 0x212174..0x2122B3
// that the blitters build (presentation-only, [STATIC]; excluded from
// conformance checks in tools/lib/exclusions.js, needed later by the renderer).
//   0x2093B0..0x2093BF  clip rect = (0,0,0x280,0x190) via 0x1CF3A0
//   0x214B3A/40/42/44/4A cleared, then hover hits (sim-relevant: read by 0x1E1640)
//   0x21089C..          draw list, 12-byte records {u32 thing, u16 sx, u16 sy, u32 depth}
//   0x211B5C + 16*row + col  dirty cells = 3 via 0x1D1200
//   0x215C1C + 2*id     frame sounds via 0x1EC810(id, 0x7F)
// 0x200F22 (sprite blit) and 0x1F7836 (shadow) are drawing only; no direct
// data-region writes were found in their closures (NOTES.md), so they are not
// called here.
//
// [0x209368] -> HFRA-0.ANI, [0x209370] -> HELE-0.ANI ([PROVEN] ledger, verbatim
// copies); both are read from the CD here because replay-segment's ctx has no
// HELE. [0x209344] (HSPR-0.TAB base) is only compared against, so sprite
// offsets are used relative to it.

// HFRA-0.ANI / HELE-0.ANI copies ([PROVEN] ledger), bound from ctx.fra / ctx.ele per call.
let FRA, ELE, fv, ev;
function bind(ctx) {
  if (FRA === ctx.fra && ELE === ctx.ele) return;
  FRA = ctx.fra;
  ELE = ctx.ele;
  fv = new DataView(FRA.buffer, FRA.byteOffset, FRA.byteLength);
  ev = new DataView(ELE.buffer, ELE.byteOffset, ELE.byteLength);
}
const MAP_ID = 113960;
// THINGS = g.x22013e
const s16 = (v) => (v << 16) >> 16;
const u16 = (v) => v & 0xffff;

function soundQueue(machine, ctx, id, vol) { // 0x1EC810
  if (!ctx.sounds[id * 32 + 0x1e]) return; // byte [[0x209380] + id*32 + 0x1E]
  const a = machine.g.x215c1c + id * 2;
  if (machine.u8(a) && !(vol > machine.u8(a + 1))) return; // 0x1EC82F..0x1EC83E (JBE)
  machine.setU8(a + 1, vol);
  machine.setU8(a, 1);
}

function dirty(machine, a1, a2, a3, a4) { // 0x1D1200(x0, y0, x1, y1)
  const div = (v, n) => Math.trunc(v / n); // Watcom signed division (SAR/SHL/SBB/SAR)
  let c0 = s16(div(s16(a1) - 0x80, 32));
  let c1 = s16(div(s16(a3) - 0x80, 32));
  let r0 = s16(div(s16(a2), 16));
  let r1 = s16(div(s16(a4), 16));
  if (r1 < 0 || r0 >= 0x19 || c0 >= 0x10 || c1 < 0) return;
  if (r0 < 0) r0 = 0;
  if (r1 >= 0x19) r1 = 0x18;
  if (c0 < 0) c0 = 0;
  if (c1 >= 0x10) c1 = 0xf;
  for (let c = c0; c <= c1; c++)
    for (let r = r0; r <= r1; r++) machine.setU8(machine.g.x211b5c + r * 16 + c, 3);
}

// DD 0x1F47D4: the Watcom C library qsort(base, n, size, cmp) linked into the DD MAIN.EXE
// (not stable, so the order of equal keys is the routine's own). Iterative, explicit stack
// of 32 (base, n) pairs at [EBP-0x11C] / [EBP-0x9C]. Transcribed from the disassembly.
function qsort1F47D4(machine, base, n, size, cmp) {
  const swap = (a, b) => { // DD 0x1F47AE (and the inline copy at 0x1F4875): byte-exact swap
    const oa = machine.offset(a, size), ob = machine.offset(b, size), t = machine.bytes.slice(oa, oa + size);
    machine.bytes.copyWithin(oa, ob, ob + size);
    machine.bytes.set(t, ob);
  };
  const stackB = [], stackN = [];
  let sp = 0; // [EBP-0x18] [WF] DD 0x1F47E6
  n >>>= 0;
  for (;;) {
    if (n > 1) { // [WF] DD 0x1F47ED..0x1F47F1 (unsigned)
      let p = (base + size) >>> 0; // [WF] DD 0x1F47F7..0x1F47FD [EBP-4]
      if (n === 2) { // [WF] DD 0x1F4800
        if (cmp(base, p) > 0) swap(base, p); // [WF] DD 0x1F4806..0x1F4821 (JLE skips)
      } else {
        swap(base, (base + (n >>> 1) * size) >>> 0); // [WF] DD 0x1F482B..0x1F483D: middle element to the front (pivot)
        let last = base; // [EBP-8] [WF] DD 0x1F4842..0x1F4845
        let le = 0; // EBX [WF] DD 0x1F4848
        let lastNe = 0; // [EBP-0x10] [WF] DD 0x1F484A
        for (let i = 1; i < n; i++) { // [EBP-0x14] [WF] DD 0x1F484D, 0x1F48B1..0x1F48BA (unsigned)
          const c = cmp(p, base); // [WF] DD 0x1F4856..0x1F4862 [EBP-0xC]
          if (c <= 0) { // [WF] DD 0x1F4867 JG
            last = (last + size) >>> 0; // [WF] DD 0x1F4869..0x1F486C
            le++; // [WF] DD 0x1F486F
            if (le !== i) swap(p, last); // [WF] DD 0x1F4870..0x1F48A1 (inline swap, ESI = p, EDI = last)
          }
          if (c !== 0) lastNe = le; // [WF] DD 0x1F48A2..0x1F48A8
          p = (p + size) >>> 0; // [WF] DD 0x1F48AB..0x1F48AE
        }
        if (!(le === n - 1 && lastNe === 0)) { // [WF] DD 0x1F48BC..0x1F48C8: all equal to the pivot -> done
          if (le !== 0) swap(base, last); // [WF] DD 0x1F48CA..0x1F48D7: pivot into place
          n = (n - le - 1) >>> 0; // [WF] DD 0x1F48DC..0x1F48E2: right part count
          if (le !== lastNe) le = lastNe + 1; // [WF] DD 0x1F48E5..0x1F48ED: left part count
          const right = (last + size) >>> 0; // [WF] DD 0x1F48EE..0x1F48F1
          if (le < n) { stackB[sp] = right; stackN[sp] = n; n = le; } // [WF] DD 0x1F48FA..0x1F4910: push right, sort left
          else { stackB[sp] = base; stackN[sp] = le; base = right; } // [WF] DD 0x1F4915..0x1F4926: push left, sort right
          sp++; // [WF] DD 0x1F4929
          continue; // [WF] DD 0x1F492C
        }
      }
    }
    if (sp === 0) return; // [WF] DD 0x1F4931..0x1F4935
    sp--; // [WF] DD 0x1F4937
    base = stackB[sp]; n = stackN[sp]; // [WF] DD 0x1F493A..0x1F494E
  }
}

export function drawWorld(machine, ctx) {
  bind(ctx);
  const v = machine.view;
  const u32 = (a) => v.getUint32(machine.offset(a, 4), true);
  const setU32 = (a, x) => v.setUint32(machine.offset(a, 4), x >>> 0, true);
  // 0x1CF3A0(0, 0, 0x280, 0x190)
  setU32(machine.g.x2093b0, 0); setU32(machine.g.x2093b4, 0); setU32(machine.g.x2093b8, 0x280); setU32(machine.g.x2093bc, 0x190);
  const viewX = machine.i16(machine.g.x218030), viewY = machine.i16(machine.g.x218032);
  for (const a of [machine.g.x214b40, machine.g.x214b3a, machine.g.x214b4a, machine.g.x214b42, machine.g.x214b44]) machine.setU16(a, 0);
  // ---- 0x1D14A1..0x1D1640: collect things of the visible cells ----
  let cell = (machine.g.x21813e + (((viewX >> 1) + ((viewY >> 1) << 7)) * 2)) >>> 0;
  let tbl = machine.g.x20e8ec;
  let rec = machine.g.x21089c;
  let n = 0;
  collect: for (;;) {
    const step = machine.i16(tbl);
    if (step === -1) break;
    cell = (cell + step * 2) >>> 0;
    tbl += 2;
    if (cell >= machine.g.x21873e && cell < machine.g.x21fb3e) {
      let ebp = cell;
      for (let k = 0; k < machine.i16(tbl); k++, ebp -= 0xfe) {
        let off = machine.u16(ebp);
        while (off) {
          const t = machine.g.x22013e + off;
          if (!(machine.u8(t + 0xa) & 1)) {
            setU32(rec, t);
            const sx = s16(machine.u16(t + 4) - (viewX << 7));
            const sy = s16(machine.u16(t + 6) - (viewY << 7));
            machine.setU16(rec + 4, u16(((sx - sy) >> 3) + 0x80));
            machine.setU16(rec + 6, u16(((Math.trunc((sx + sy) / 2) - machine.i16(t + 8)) >> 3) + 0x10));
            const x = machine.i16(t + 4), y = machine.i16(t + 6);
            if (machine.u8(t + 0x18) === 5) {
              const sub = machine.u8(t + 0x19);
              if (sub <= 0x29) { // jump table 0x1D13C0
                const target = ctx.exe.u16(0x1d13c0 + sub * 4) | (ctx.exe.u16(0x1d13c2 + sub * 4) << 16);
                if (target === 0x1d15ce) setU32(rec + 8, (x - 0x80) + (y - 0x80));
                else if (target === 0x1d15e3) setU32(rec + 8, x + y);
                else throw new Error(`0x1D15C6: unexpected target 0x${target.toString(16)}`);
              } // sub > 0x29: depth left as it was (JA 0x1D15FF)
            } else setU32(rec + 8, x + y);
            n++;
            rec += 0xc;
            if (n > 0x186) break collect;
          }
          off = machine.u16(t);
        }
      }
    }
    tbl += 2;
  }
  setU32(rec, 0); // 0x1D1645
  if (machine.build.id === "dd") {
    // DD replaces the bubble sort with the C library qsort: [WF] DD 0x1D2F36..0x1D2F53
    // qsort(0x219298 (= base 0x21089C), n, 12, 0x1D2CA0); comparator 0x1D2CA0 returns
    // the signed difference of the u32 depths at +8 ([WF] DD 0x1D2CA0..0x1D2CAE).
    qsort1F47D4(machine, machine.g.x21089c, n, 12, (a, b) => (u32(a + 8) - u32(b + 8)) | 0);
  } else if (n > 1) {
    // ---- 0x1D164B..0x1D1742: bubble sort by depth (unsigned, ascending) ----
    let sorted;
    do {
      sorted = true;
      for (let j = 0; j < n - 1; j++) {
        const a = machine.g.x21089c + j * 12, b = a + 12;
        if (u32(b + 8) >= u32(a + 8)) continue;
        const tmp = machine.slice(a, 12).slice();
        machine.bytes.copyWithin(a - machine.g.x204030, b - machine.g.x204030, b - machine.g.x204030 + 12);
        machine.bytes.set(tmp, b - machine.g.x204030);
        sorted = false;
      }
    } while (!sorted);
  }
  // ---- 0x1D1744..0x1D1CCE: per record ----
  const map = ctx.mapFor(machine.level.u16(MAP_ID));
  const mx = machine.u16(machine.g.x2093c0), my = machine.u16(machine.g.x2093c2);
  for (let r = machine.g.x21089c; ; r += 0xc) {
    const t = u32(r);
    if (!t) break;
    const frame = machine.u16(t + 0x10) * 8;
    const w = FRA[frame + 2], h = FRA[frame + 3];
    // DD also skips frame sound 0x12: [WF] DD 0x1D2F7C..0x1D2F86 (base 0x1D176D..0x1D176F tests only != 0)
    if (FRA[frame + 4] && !(machine.build.id === "dd" && FRA[frame + 4] === 0x12)) soundQueue(machine, ctx, FRA[frame + 4], 0x7f);
    let minX = 0xff, minY = 0xff; // EDI, [ESP+0x20] (low 16 bits used)
    const z = machine.i16(t + 8);
    let tile;
    if (z >= 0x600 || z < 0) tile = 3;
    else {
      const ty = Math.trunc((machine.i16(t + 6) % 0x6000) / 256);
      const tx = (machine.i16(t + 4) & 0xff00) >> 8;
      tile = map.byte(map.columnPointer((ty << 7) + tx, 0x1d1807) + Math.trunc(z / 128), 0x1d1809);
    }
    const type = machine.u8(t + 0x18);
    let remap = false;
    if (type === 2 && tile === 3) tile = 0; // 0x1D1813..0x1D1826
    if (tile !== 4 && type === 1 && (machine.u8(t + 0x1c) & 2)) remap = true; // 0x1D1833..0x1D1845
    let e = fv.getUint16(frame, true) * 10;
    while (e > 0) { // CMP EBX,[0x209370]; JBE / JA
      const spr = ev.getUint16(e, true);
      let visible;
      if (remap) {
        const q = u16(Math.trunc(spr / 6) - 0x29);
        visible = q < 8 ? true : spr !== 0; // remapped index*6 + base > base always
      } else visible = spr !== 0;
      if (visible) {
        const ex = ev.getInt16(e + 2, true), ey = ev.getInt16(e + 4, true);
        if (s16(minX) > ex) minX = ex; // CMP DI,DX; JLE
        if (ey < s16(minY)) minY = ey; // CMP DX,CX; JGE
      }
      e = ev.getUint16(e + 8, true) * 10;
    }
    const sx = machine.u16(r + 4), sy = machine.u16(r + 6);
    if (tile !== 4) dirty(machine, s16(sx + minX), s16(sy + minY), s16(sx + minX + w), s16(sy + minY + h)); // 0x1D1A6F..0x1D1A99
    // hover (0x1D1AA1..0x1D1C2B), jump table 0x1D1468 on type-1
    if (!(machine.u8(t + 0xb) & 1) && type >= 1 && type <= 5) {
      const box = [4, 0, -1, 10, -1][type - 1];
      const out = [machine.g.x214b44, machine.g.x214b42, 0, machine.g.x214b4a, 0][type - 1];
      if (box >= 0) {
        const left = s16(minX) + s16(sx), top = s16(minY) + s16(sy);
        if (mx >= left - box && mx < left + w + box && my >= top - box && my < top + h + box) {
          machine.setU16(out, u16(t - machine.g.x22013e));
          machine.setU16(machine.g.x214b40, u16(t - machine.g.x22013e));
        }
      }
    }
    // shadow bookkeeping 0x1D1C31..0x1D1C6E (then 0x1F7836 draws)
    if (!(machine.u8(t + 0xa) & 2) && tile !== 3 && tile !== 4) {
      machine.setU16(r + 4, u16(sx + minX - 0x80));
      machine.setU16(r + 6, u16(sy + minY));
    }
  }
}
