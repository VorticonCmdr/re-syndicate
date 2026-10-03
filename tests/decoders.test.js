import test from "node:test";
import assert from "node:assert/strict";
import { Disc } from "../src/disc.js";
import { decompressRnc } from "../src/vendor/rnc.js";
import { map, table, sprite, palette, font } from "../src/decoders/graphics.js";
import { Flic } from "../src/decoders/flic.js";
import { voc, wav, timbres } from "../src/decoders/audio.js";
test("invalid containers and compressed headers fail safely", () => {
  assert.throws(() => new Disc(new Uint8Array(2048)), /Truncated/);
  assert.throws(
    () => decompressRnc(Uint8Array.from([82, 78, 67, 1])),
    /Truncated|Unsupported/i,
  );
  assert.throws(() => table(new Uint8Array(5)), /multiple/);
  assert.throws(
    () => timbres(Uint8Array.from([0, 0, 99, 0, 0, 0])),
    /Truncated/,
  );
});
test("map column offsets are relative to byte twelve", () => {
  const b = new Uint8Array(18),
    v = new DataView(b.buffer);
  v.setUint32(0, 1, true);
  v.setUint32(4, 1, true);
  v.setUint32(8, 2, true);
  v.setUint32(12, 4, true);
  b.set([7, 8], 16);
  assert.deepEqual([...map(b).pixels], [7, 8]);
  v.setUint32(12, 100, true);
  assert.throws(() => map(b), /Truncated/);
});
test("planar sprites reverse rows and preserve the transparency mask", () => {
  const b = Uint8Array.from([0, 128, 0, 0, 0, 128, 0, 128, 0, 0]);
  assert.deepEqual(
    [...sprite(b, { offset: 0, width: 1, height: 2 }).pixels],
    [-1, 1],
  );
});
test("menu run decoding supports transparent spans", () => {
  assert.deepEqual(
    [
      ...sprite(
        Uint8Array.from([255, 2, 3, 4, 0]),
        { offset: 0, width: 3, height: 1 },
        "menu",
      ).pixels,
    ],
    [-1, 3, 4],
  );
});
test("VGA palette expansion and WAV headers retain exact dimensions", () => {
  const b = new Uint8Array(768);
  b.set([63, 0, 31]);
  assert.deepEqual([...palette(b).slice(0, 4)], [255, 0, 125, 255]);
  const w = wav(Float32Array.from([-1, 0, 1]), 22050);
  assert.equal(new DataView(w.buffer).getUint32(24, true), 22050);
  assert.equal(w.length, 50);
});
test("VOC keeps repeat information and original unsigned PCM", () => {
  const b = new Uint8Array(41);
  b.set(new TextEncoder().encode("Creative Voice File"));
  b[19] = 26;
  b[20] = 26;
  b.set([6, 2, 0, 0, 0, 0, 1, 4, 0, 0, 156, 0, 0, 255, 0], 26);
  const a = voc(b);
  assert.equal(a.rate, 10000);
  assert.equal(a.repeated, true);
  assert.deepEqual([...a.samples], [-1, 127 / 128]);
});
test("FLIC accepts a closing ring frame with incomplete declared subchunks", () => {
  const b = new Uint8Array(52),
    v = new DataView(b.buffer);
  v.setUint32(0, 12, true);
  v.setUint16(4, 0xaf12, true);
  v.setUint16(6, 1, true);
  v.setUint16(8, 2, true);
  v.setUint16(10, 1, true);
  v.setUint16(16, 0xf1fa, true);
  v.setUint16(18, 1, true);
  v.setUint32(28, 8, true);
  v.setUint16(32, 16, true);
  b.set([2, 3], 34);
  v.setUint16(40, 0xf1fa, true);
  v.setUint16(42, 2, true);
  const f = new Flic(b);
  assert.deepEqual([...f.seek(0).pixels], [2, 3]);
});

test('eight-pixel font rows use exactly one byte each', () => {
  const bytes = new Uint8Array(642), v = new DataView(bytes.buffer);
  v.setUint16(0, 640, true); bytes[2] = 8; bytes[3] = 2; bytes[640] = 128; bytes[641] = 1;
  const glyph = font(bytes)[0]; assert.equal(glyph.pixels[0], 15); assert.equal(glyph.pixels[15], 15); assert.equal(glyph.pixels[8], -1);
});

test("RNC rejects oversized declared payloads before scanning their CRC", () => {
  const bytes = new Uint8Array(18);
  bytes.set([82, 78, 67, 1]);
  new DataView(bytes.buffer).setUint32(8, 0xffffffff);
  assert.throws(() => decompressRnc(bytes), /Invalid RNC lengths/);
});
