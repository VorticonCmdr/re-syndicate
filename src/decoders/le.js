import { ascii, bounds, u16, u32, view } from "./binary.js";
// Linear Executable (LE) reader for DOS/4GW programs such as MAIN.EXE.
// Layout follows the Open Watcom linker documentation (a lead, not a tag).
export function le(bytes) {
  const start = u32(bytes, 0x3c);
  bounds(bytes, start, 0xac);
  if (ascii(bytes.subarray(start, start + 2)) !== "LE")
    throw new Error("Not an LE executable");
  const h = (offset) => u32(bytes, start + offset);
  const pageSize = h(0x28);
  const pageCount = h(0x14);
  const dataPages = h(0x80);
  if (h(0x74) !== 0) throw new Error("LE imports are not supported");
  const objects = [];
  for (let i = 0; i < h(0x44); i++) {
    const o = start + h(0x40) + i * 24;
    bounds(bytes, o, 24);
    objects.push({
      number: i + 1,
      size: u32(bytes, o),
      base: u32(bytes, o + 4),
      flags: u32(bytes, o + 8),
      firstPage: u32(bytes, o + 12),
      pages: u32(bytes, o + 16),
    });
  }
  const pages = [];
  for (let i = 0; i < pageCount; i++) {
    const p = start + h(0x48) + i * 4;
    bounds(bytes, p, 4);
    const number = (bytes[p] << 16) | (bytes[p + 1] << 8) | bytes[p + 2];
    const length = number === pageCount ? h(0x2c) : pageSize;
    const offset = dataPages + (number - 1) * pageSize;
    bounds(bytes, offset, length);
    pages.push({ number, flags: bytes[p + 3], offset, length });
  }
  const fixupPages = [];
  for (let i = 0; i <= pageCount; i++)
    fixupPages.push(u32(bytes, start + h(0x68) + i * 4));
  const records = start + h(0x6c);
  return {
    pageSize,
    entry: { object: h(0x18), offset: h(0x1c) },
    stack: { object: h(0x20), offset: h(0x24) },
    objects,
    pages,
    fixups(pageIndex) {
      return fixups(bytes, records + fixupPages[pageIndex], records + fixupPages[pageIndex + 1]);
    },
  };
}
// Decode the fixup records of one page (internal references only).
export function fixups(bytes, start, end) {
  const result = [];
  const signedWord = (p) => view(bytes).getInt16(p, true);
  for (let p = start; p < end;) {
    bounds(bytes, p, 2);
    const source = bytes[p];
    const flags = bytes[p + 1];
    p += 2;
    if ((flags & 3) !== 0) throw new Error(`Unsupported LE fixup target type ${flags & 3}`);
    let count = 1;
    let offsets;
    if (source & 0x20) count = bytes[p++];
    else {
      offsets = [signedWord(p)];
      p += 2;
    }
    const object = flags & 0x40 ? u16(bytes, p) : bytes[p];
    p += flags & 0x40 ? 2 : 1;
    let target = 0;
    if ((source & 0x0f) !== 0x02) {
      target = flags & 0x10 ? u32(bytes, p) : u16(bytes, p);
      p += flags & 0x10 ? 4 : 2;
    }
    if (flags & 0x04) {
      target += flags & 0x20 ? u32(bytes, p) : u16(bytes, p);
      p += flags & 0x20 ? 4 : 2;
    }
    if (!offsets) {
      offsets = [];
      for (let i = 0; i < count; i++, p += 2) offsets.push(signedWord(p));
    }
    for (const offset of offsets)
      result.push({ type: source & 0x0f, offset, object, target });
  }
  return result;
}
// Load every object at its base (or an override) and apply fixups. Selector
// fixups cannot be resolved statically; they are reported, not written.
export function flatten(bytes, bases = {}) {
  const image = le(bytes);
  const objects = image.objects.map((o) => ({ ...o, base: bases[o.number] ?? o.base }));
  const low = Math.min(...objects.map((o) => o.base));
  const high = Math.max(...objects.map((o) => o.base + Math.max(o.size, o.pages * image.pageSize)));
  const memory = new Uint8Array(high - low);
  const out = view(memory);
  const selectors = [];
  for (const o of objects)
    for (let i = 0; i < o.pages; i++) {
      const page = image.pages[o.firstPage - 1 + i];
      memory.set(bytes.subarray(page.offset, page.offset + page.length), o.base - low + i * image.pageSize);
    }
  for (const o of objects)
    for (let i = 0; i < o.pages; i++)
      for (const f of image.fixups(o.firstPage - 1 + i)) {
        const at = o.base + i * image.pageSize + f.offset;
        const destination = objects[f.object - 1];
        if (!destination) throw new Error(`LE fixup references object ${f.object}`);
        const value = (destination.base + f.target) >>> 0;
        const p = at - low;
        if (p < 0 || p >= memory.length) throw new Error(`LE fixup outside image at ${at}`);
        switch (f.type) {
          case 0x07: out.setUint32(p, value, true); break;
          case 0x08: out.setUint32(p, (value - (at + 4)) >>> 0, true); break;
          case 0x05: out.setUint16(p, value & 0xffff, true); break;
          case 0x02: selectors.push({ at, object: f.object }); break;
          case 0x06: out.setUint32(p, value, true); selectors.push({ at: at + 4, object: f.object }); break;
          default: throw new Error(`Unsupported LE fixup source type ${f.type}`);
        }
      }
  return { low, memory, objects, entry: objects[image.entry.object - 1].base + image.entry.offset, selectors };
}
