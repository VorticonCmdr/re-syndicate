import { bounds, u16, u32, signed } from "./binary.js";
export class Flic {
  constructor(bytes) {
    if (u32(bytes, 0) !== 12 || u16(bytes, 4) !== 0xaf12)
      throw new Error("Not a Bullfrog FLIC");
    this.bytes = bytes;
    this.width = u16(bytes, 8);
    this.height = u16(bytes, 10);
    this.count = u16(bytes, 6);
    if (!this.width || !this.height || this.width * this.height > 4e6)
      throw new Error("Invalid movie dimensions");
    this.frames = [];
    let p = 12;
    while (p < bytes.length) {
      bounds(bytes, p, 6);
      const type = u16(bytes, p + 4);
      if (type === 0xf1fa) {
        bounds(bytes, p, 16);
        this.frames.push({
          chunks: [],
          declaredChunks: u16(bytes, p + 6),
          delay: u16(bytes, p + 8),
        });
        p += 16;
      } else {
        const size = u32(bytes, p);
        if (size < 6 || !this.frames.length)
          throw new Error("Invalid FLIC chunk");
        bounds(bytes, p, size);
        this.frames.at(-1).chunks.push({ start: p + 6, end: p + size, type });
        p += size;
      }
    }
    for (const frame of this.frames.slice(0, this.count))
      if (frame.declaredChunks !== frame.chunks.length)
        throw new Error("Movie frame chunks are missing");
    if (this.frames.length < this.count)
      throw new Error("Movie frames are missing");
    this.reset();
  }
  reset() {
    this.index = -1;
    this.pixels = new Uint8Array(this.width * this.height);
    this.colors = new Uint8ClampedArray(1024);
    for (let i = 0; i < 256; i++) this.colors[i * 4 + 3] = 255;
  }
  seek(index) {
    index = Math.max(0, Math.min(this.count - 1, index));
    if (index < this.index) this.reset();
    while (this.index < index) this.decode(this.frames[++this.index]);
    return {
      width: this.width,
      height: this.height,
      pixels: this.pixels,
      colors: this.colors,
    };
  }
  decode(frame) {
    const b = this.bytes,
      w = this.width,
      h = this.height;
    for (const chunk of frame.chunks) {
      let p = chunk.start;
      const read = () => {
        if (p >= chunk.end) throw new Error("Truncated FLIC packet");
        return b[p++];
      };
      const word = () => read() | (read() << 8);
      if (chunk.type === 4) {
        const packets = word();
        let color = 0;
        for (let n = 0; n < packets; n++) {
          color += read();
          const count = read() || 256;
          if (color + count > 256) throw new Error("Palette overflow");
          for (let i = 0; i < count; i++, color++)
            for (let c = 0; c < 3; c++) this.colors[color * 4 + c] = read();
        }
      } else if (chunk.type === 15) {
        for (let y = 0; y < h; y++) {
          read();
          let x = 0;
          while (x < w) {
            const n = signed(read());
            if (!n || x + Math.abs(n) > w)
              throw new Error("Invalid FLIC byte run");
            if (n > 0) {
              const value = read();
              this.pixels.fill(value, y * w + x, y * w + x + n);
              x += n;
            } else
              for (let k = 0; k < -n; k++) this.pixels[y * w + x++] = read();
          }
        }
      } else if (chunk.type === 7) {
        const lines = word();
        let y = 0;
        for (let line = 0; line < lines; line++, y++) {
          let op = word();
          while (op & 0xc000) {
            if ((op & 0xc000) === 0xc000) y += 65536 - op;
            else if ((op & 0xc000) === 0x8000) {
              if (y >= h) throw new Error("Delta row overflow");
              this.pixels[y * w + w - 1] = op & 255;
            } else throw new Error("Unknown FLIC delta opcode");
            op = word();
          }
          if (y >= h) throw new Error("Delta row overflow");
          let x = 0;
          for (let packet = 0; packet < op; packet++) {
            x += read();
            const n = signed(read());
            if (x + Math.abs(n) * 2 > w)
              throw new Error("Delta packet overflow");
            if (n >= 0)
              for (let k = 0; k < n * 2; k++) this.pixels[y * w + x++] = read();
            else {
              const a = read(),
                c = read();
              for (let k = 0; k < -n; k++) {
                this.pixels[y * w + x++] = a;
                this.pixels[y * w + x++] = c;
              }
            }
          }
        }
      } else if (chunk.type === 13) this.pixels.fill(0);
      else if (chunk.type === 16) {
        bounds(b, p, w * h);
        if (p + w * h > chunk.end) throw new Error("Truncated FLIC image");
        this.pixels.set(b.subarray(p, p + w * h));
      } else throw new Error(`Unsupported FLIC chunk ${chunk.type}`);
    }
  }
}
