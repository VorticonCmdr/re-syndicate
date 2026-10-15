// Environment input "rncTail" of a loader replay (tools/check-runtime.js): the 4
// uninitialised bytes after an RNC stream that MAIN's unpacker 0x1F0AD4 prefetches
// past the packed body (0x1F0CF6). They are not in any dump; their only trace is the
// unpacker's bit-reader state after the unpack, the words BUF (base 0x20FFEC) and NXT
// (0x20FFEE). The unpack's final BUF/NXT depend only on the packed file and these
// bytes (the reader reloads BUF and discards the old NXT at its start, rncstate.js),
// so the bytes are recovered from a dump taken after that unpack and before the next
// one: each byte's values are tried on the bits it reaches.
// Bytes (or bits) that never reach BUF/NXT have no effect on any state: they are
// reported as 0 (lowest fitting value) and listed in `free` (`ambiguous`).
import { unpack1F0AD4 } from "../../src/engine/sim/rncstate.js";

const STATE = 0x100; // scratch addresses of the unpacker state (only its own bookkeeping)
const G = { x20fe60: STATE + 0x00, x20fee0: STATE + 0x80, x20ff60: STATE + 0x100, x20ffe0: STATE + 0x180, x20ffe4: STATE + 0x184,
  x20ffea: STATE + 0x18a, x20ffec: STATE + 0x18c, x20ffee: STATE + 0x18e, x20fff0: STATE + 0x190, x20fff1: STATE + 0x191 };
const HEAP = 0x10000;

const isRnc = (b) => b[0] === 0x52 && b[1] === 0x4e && b[2] === 0x43 && b[3] === 1;
// Unpack `raw` in place at a heap buffer as the loaders do (size = unpacked size,
// tail at size + leeway) and return [BUF, NXT].
function finalWords(raw, tail) {
  const size = ((raw[4] << 24) | (raw[5] << 16) | (raw[6] << 8) | raw[7]) >>> 0;
  const buf = new Uint8Array(Math.max(size, raw.length) + 0x200);
  buf.set(raw.subarray(0, Math.min(raw.length, size)), 0);
  buf.set(tail, size + raw[0x10]);
  const state = new Uint8Array(0x1000); // covers STATE..STATE + 0x192 and the tables (+0x40 entries)
  const mem = {
    g: G,
    u8: (a) => (a >= HEAP ? buf[a - HEAP] : state[a]),
    setU8: (a, v) => { if (a >= HEAP) buf[a - HEAP] = v & 0xff; else state[a] = v & 0xff; },
    u16: (a) => mem.u8(a) | (mem.u8(a + 1) << 8),
    setU16: (a, v) => { mem.setU8(a, v); mem.setU8(a + 1, v >>> 8); },
  };
  unpack1F0AD4(mem, HEAP, HEAP);
  return [mem.u16(G.x20ffec), mem.u16(G.x20ffee)];
}

export function solveRncTail(raw, buf, nxt) {
  if (!isRnc(raw)) throw new Error("rncTail: not an RNC stream");
  const word = (t) => { const [b, n] = finalWords(raw, t); return ((n << 16) | b) >>> 0; };
  const want = ((nxt << 16) | buf) >>> 0;
  const zero = word([0, 0, 0, 0]);
  // Output bits each tail byte reaches (over all its values, the others 0).
  const masks = [0, 1, 2, 3].map((i) => {
    let mk = 0;
    for (let v = 1; v < 256; v++) { const t = [0, 0, 0, 0]; t[i] = v; mk = (mk | (word(t) ^ zero)) >>> 0; }
    return mk;
  });
  const used = [0, 1, 2, 3].filter((i) => masks[i]);
  const free = [0, 1, 2, 3].filter((i) => !masks[i]);
  for (const i of used) for (const k of used) if (i < k && (masks[i] & masks[k])) throw new Error("rncTail: tail bytes reach overlapping bit-reader bits");
  // Disjoint bits: each byte is solved on its own bits, then the whole tail is checked.
  const tail = [0, 0, 0, 0], ambiguous = [];
  for (const i of used) {
    const sols = [];
    for (let v = 0; v < 256; v++) { const t = [0, 0, 0, 0]; t[i] = v; if (((word(t) ^ want) & masks[i]) === 0) sols.push(v); }
    if (!sols.length) throw new Error(`rncTail: byte ${i}: no value fits BUF 0x${buf.toString(16)} NXT 0x${nxt.toString(16)}`);
    tail[i] = sols[0]; // several values: they differ only in bits that never reach BUF/NXT, i.e. no state at all
    if (sols.length > 1) ambiguous.push(i);
  }
  if (word(tail) !== want) throw new Error(`rncTail: no tail gives BUF 0x${buf.toString(16)} NXT 0x${nxt.toString(16)}`);
  return { tail, free, ambiguous };
}
