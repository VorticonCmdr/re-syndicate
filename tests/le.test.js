import test from "node:test";
import assert from "node:assert/strict";
import { le, flatten } from "../src/decoders/le.js";
// Two objects, one 16-byte page each; page 1 holds a 32-bit offset fixup
// to object 2 + 4 and a self-relative fixup to object 1 + 0.
function sample() {
  const b = new Uint8Array(0x200),
    v = new DataView(b.buffer);
  const h = 0x40;
  v.setUint32(0x3c, h, true);
  b.set([76, 69], h);
  const at = (o, n) => v.setUint32(h + o, n, true);
  at(0x14, 2); // pages
  at(0x18, 1); // entry object
  at(0x1c, 2); // entry offset
  at(0x28, 16); // page size
  at(0x2c, 16); // last page size
  at(0x40, 0xb0); // object table
  at(0x44, 2);
  at(0x48, 0xe0); // object page table
  at(0x68, 0xf0); // fixup page table
  at(0x6c, 0xfc); // fixup records
  at(0x80, 0x180); // data pages (file offset)
  const object = (i, size, base, page) => {
    const o = h + 0xb0 + i * 24;
    v.setUint32(o, size, true);
    v.setUint32(o + 4, base, true);
    v.setUint32(o + 8, 0x2045, true);
    v.setUint32(o + 12, page, true);
    v.setUint32(o + 16, 1, true);
  };
  object(0, 16, 0x10000, 1);
  object(1, 16, 0x20000, 2);
  b.set([0, 0, 1, 0, 0, 0, 2, 0], h + 0xe0);
  const records = [0x07, 0x00, 4, 0, 2, 4, 0, 0x08, 0x00, 8, 0, 1, 0, 0];
  [0, records.length, records.length].forEach((n, i) => v.setUint32(h + 0xf0 + i * 4, n, true));
  b.set(records, h + 0xfc);
  b.fill(0xaa, 0x190, 0x1a0);
  return b;
}
test("LE objects are loaded at chosen bases with fixups applied", () => {
  const image = le(sample());
  assert.equal(image.objects.length, 2);
  assert.deepEqual(image.fixups(0).map((f) => f.type), [7, 8]);
  const linked = flatten(sample());
  const v = new DataView(linked.memory.buffer);
  assert.equal(linked.low, 0x10000);
  assert.equal(linked.entry, 0x10002);
  assert.equal(v.getUint32(4, true), 0x20004);
  assert.equal(v.getInt32(8, true), 0x10000 - (0x10008 + 4));
  assert.equal(linked.memory[0x10000], 0xaa);
  const moved = flatten(sample(), { 1: 0x30000, 2: 0x30010 });
  const m = new DataView(moved.memory.buffer);
  assert.equal(m.getUint32(4, true), 0x30014);
  assert.equal(m.getInt32(8, true), -12);
  assert.equal(moved.memory[0x10], 0xaa);
});
test("LE reader rejects other formats", () => {
  assert.throws(() => le(new Uint8Array(0x100)), /Not an LE/);
});
