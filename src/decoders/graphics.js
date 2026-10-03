import { bounds, u16, u32, view, signed, iffChunks } from "./binary.js";
export function palette(bytes, sixBit = true) {
  bounds(bytes, 0, 768);
  const out = new Uint8ClampedArray(1024);
  for (let i = 0; i < 256; i++) {
    for (let c = 0; c < 3; c++)
      out[i * 4 + c] = sixBit
        ? Math.round((bytes[i * 3 + c] * 255) / 63)
        : bytes[i * 3 + c];
    out[i * 4 + 3] = 255;
  }
  return out;
}
export function rgba(image, colors) {
  const out = new Uint8ClampedArray(image.width * image.height * 4);
  for (let i = 0; i < image.pixels.length; i++) {
    const n = image.pixels[i];
    if (n >= 0) out.set(colors.subarray(n * 4, n * 4 + 4), i * 4);
  }
  return out;
}
export function table(bytes) {
  if (bytes.length % 6)
    throw new Error("Sprite table is not a multiple of six bytes");
  return Array.from({ length: bytes.length / 6 }, (_, i) => ({
    offset: u32(bytes, i * 6),
    width: bytes[i * 6 + 4],
    height: bytes[i * 6 + 5],
  }));
}
export function sprite(bytes, row, kind = "planar") {
  const { width, height, offset } = row;
  const pixels = new Int16Array(width * height).fill(-1);
  let p = offset;
  if (kind === "planar") {
    const blocks = Math.ceil(width / 8);
    bounds(bytes, p, blocks * 5 * height);
    for (let y = height - 1; y >= 0; y--)
      for (let b = 0; b < blocks; b++, p += 5)
        for (let k = 0; k < 8 && b * 8 + k < width; k++) {
          const bit = 128 >> k;
          if (!(bytes[p] & bit))
            pixels[y * width + b * 8 + k] =
              (bytes[p + 1] & bit ? 1 : 0) |
              (bytes[p + 2] & bit ? 2 : 0) |
              (bytes[p + 3] & bit ? 4 : 0) |
              (bytes[p + 4] & bit ? 8 : 0);
        }
  } else {
    for (let y = 0; y < height; y++) {
      let x = 0;
      let commands = 0;
      while (true) {
        bounds(bytes, p, 1);
        if (++commands > 1024) throw new Error("Invalid sprite row");
        let control = bytes[p++];
        if (!control) break;
        if (kind === "font") {
          if (control === 254) {
            bounds(bytes, p, 1);
            x += bytes[p++] - 1;
            continue;
          }
          if (control === 255) {
            bounds(bytes, p, 1);
            control = bytes[p++];
          } else if (control > 127) {
            if (x < width && control !== 252) pixels[y * width + x] = control;
            x++;
            continue;
          }
        } else if (signed(control) < 0) {
          x -= signed(control);
          continue;
        }
        bounds(bytes, p, control);
        for (let n = 0; n < control; n++) {
          const color = bytes[p++];
          if (x < width && !(kind === "font" && color === 252))
            pixels[y * width + x] = color;
          x++;
        }
      }
    }
  }
  return { width, height, pixels };
}
export function tiles(bytes) {
  bounds(bytes, 0, 6144);
  return Array.from({ length: 256 }, (_, t) => {
    const pixels = new Int16Array(64 * 48).fill(-1);
    for (let col = 0; col < 2; col++)
      for (let row = 0; row < 3; row++) {
        let p = u32(bytes, (t * 6 + col * 3 + row) * 4);
        if (p < 6144) continue;
        bounds(bytes, p, 320);
        for (let y = 15; y >= 0; y--, p += 20)
          for (let x = 0; x < 32; x++) {
            const b = x >> 3,
              bit = 128 >> (x & 7);
            if (bytes[p + b] & bit) continue;
            let color = 0;
            for (let plane = 0; plane < 4; plane++)
              if (bytes[p + 4 + plane * 4 + b] & bit) color |= 1 << plane;
            pixels[((2 - row) * 16 + y) * 64 + col * 32 + x] = color;
          }
      }
    return { width: 64, height: 48, pixels };
  });
}
export function map(bytes) {
  const width = u32(bytes, 0),
    height = u32(bytes, 4),
    depth = u32(bytes, 8);
  if (!width || !height || !depth || width * height * depth > 4e6)
    throw new Error("Invalid map dimensions");
  bounds(bytes, 12, width * height * 4);
  const pixels = new Uint8Array(width * height * depth);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const p = 12 + u32(bytes, 12 + (y * width + x) * 4);
      bounds(bytes, p, depth);
      pixels.set(bytes.subarray(p, p + depth), (y * width + x) * depth);
    }
  return { width, height, depth, pixels };
}
export function font(bytes) {
  bounds(bytes, 0, 640);
  return Array.from({ length: 128 }, (_, i) => {
    const p = i * 5,
      offset = u16(bytes, p),
      width = bytes[p + 2],
      height = bytes[p + 3],
      pixels = new Int16Array(width * height).fill(-1);
    if (offset !== 0 && offset !== 65535) {
      const stride = width < 9 ? 1 : 2;
      bounds(bytes, offset, height * stride);
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++)
          if (bytes[offset + y * stride + (x >> 3)] & (128 >> (x & 7)))
            pixels[y * width + x] = 15;
    }
    return { width, height, pixels };
  });
}
export function lbm(bytes) {
  const chunks = iffChunks(bytes),
    header = chunks.find((c) => c.type === "BMHD"),
    cmap = chunks.find((c) => c.type === "CMAP"),
    body = chunks.find((c) => c.type === "BODY");
  if (!header || !cmap || !body) throw new Error("Incomplete LBM");
  const v = view(bytes),
    width = v.getUint16(header.start),
    height = v.getUint16(header.start + 2),
    stride = (width + 1) & ~1;
  if (bytes[header.start + 8] !== 8 || width * height > 4e6)
    throw new Error("Expected eight-bit PBM");
  const output = new Uint8Array(stride * height);
  let p = body.start,
    q = 0;
  if (!bytes[header.start + 10]) {
    bounds(bytes, p, output.length);
    output.set(bytes.subarray(p, p + output.length));
  } else
    while (q < output.length) {
      bounds(bytes, p, 1);
      const n = signed(bytes[p++]);
      if (n === -128) continue;
      const count = n >= 0 ? n + 1 : 1 - n;
      if (q + count > output.length) throw new Error("LBM run exceeds image");
      bounds(bytes, p, n >= 0 ? count : 1);
      if (n >= 0) {
        output.set(bytes.subarray(p, p + count), q);
        p += count;
      } else output.fill(bytes[p++], q, q + count);
      q += count;
    }
  if (p > body.start + body.size) throw new Error("LBM run exceeds chunk");
  const pixels = new Int16Array(width * height);
  for (let y = 0; y < height; y++)
    pixels.set(output.subarray(y * stride, y * stride + width), y * width);
  return {
    width,
    height,
    pixels,
    colors: palette(bytes.subarray(cmap.start, cmap.start + cmap.size), false),
  };
}
export function animations(starts, frames, elements) {
  if (starts.length % 2 || frames.length % 8 || elements.length % 10)
    throw new Error("Invalid animation tables");
  return {
    starts: Array.from({ length: starts.length / 2 }, (_, i) =>
      u16(starts, i * 2),
    ),
    frames: Array.from({ length: frames.length / 8 }, (_, i) => ({
      element: u16(frames, i * 8),
      width: frames[i * 8 + 2],
      height: frames[i * 8 + 3],
      flags: u16(frames, i * 8 + 4),
      next: u16(frames, i * 8 + 6),
    })),
    elements: Array.from({ length: elements.length / 10 }, (_, i) => ({
      sprite: u16(elements, i * 10) / 6,
      x: view(elements).getInt16(i * 10 + 2, true),
      y: view(elements).getInt16(i * 10 + 4, true),
      flip: u16(elements, i * 10 + 6),
      next: u16(elements, i * 10 + 8),
    })),
  };
}
export function frameElements(data, index) {
  const f = data.frames[index];
  if (!f) throw new Error("Animation frame index out of range");
  const result = [],
    visited = new Set();
  let n = f.element;
  while (n) {
    if (visited.has(n) || !data.elements[n])
      throw new Error("Invalid animation element chain");
    visited.add(n);
    result.push(data.elements[n]);
    n = data.elements[n].next;
  }
  return result;
}
