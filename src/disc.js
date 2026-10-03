import { ascii, bounds, u32, view } from "./decoders/binary.js";
import { decompressRnc } from "./vendor/rnc.js";

export class Disc {
  constructor(input, name = "Syndicate CD") {
    this.bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
    this.name = name;
    this.cache = new Map();
    this.files = new Map();
    const raw = this.bytes[0] === 0 && this.bytes[1] === 255;
    this.sectorSize = raw ? 2352 : 2048;
    this.payloadOffset = raw ? 16 : 0;
    if (this.bytes.length % this.sectorSize)
      throw new Error("CD image has an incomplete sector");
    const pvd = this.read(16, 2048);
    if (ascii(pvd.subarray(0, 7)) !== "\x01CD001\x01")
      throw new Error("Expected a Mode 1 ISO 9660 CD image");
    this.walk(this.record(pvd.subarray(156, 190)), "", new Set());
    this.entries = [...this.files.values()].sort((a, b) =>
      a.path.localeCompare(b.path),
    );
  }
  read(lba, length) {
    const count = Math.ceil(length / 2048);
    bounds(this.bytes, lba * this.sectorSize, count * this.sectorSize);
    const output = new Uint8Array(length);
    for (let i = 0; i < count; i++) {
      const p = (lba + i) * this.sectorSize;
      if (this.sectorSize === 2352 && this.bytes[p + 15] !== 1)
        throw new Error("Only single-track Mode 1 images are supported");
      const n = Math.min(2048, length - i * 2048);
      output.set(
        this.bytes.subarray(p + this.payloadOffset, p + this.payloadOffset + n),
        i * 2048,
      );
    }
    return output;
  }
  record(bytes) {
    bounds(bytes, 0, 34);
    const v = view(bytes);
    const lba = u32(bytes, 2),
      size = u32(bytes, 10);
    if (lba !== v.getUint32(6) || size !== v.getUint32(14))
      throw new Error("ISO directory fields disagree");
    if (bytes[25] & 128) throw new Error("Multi-extent files are unsupported");
    bounds(bytes, 33, bytes[32]);
    return {
      name: ascii(bytes.subarray(33, 33 + bytes[32])),
      lba,
      size,
      directory: Boolean(bytes[25] & 2),
    };
  }
  walk(record, prefix, visited) {
    if (visited.has(record.lba)) throw new Error("Cyclic ISO directory");
    visited.add(record.lba);
    const data = this.read(record.lba, record.size);
    for (let p = 0; p < data.length;) {
      if (!data[p]) {
        p = (Math.floor(p / 2048) + 1) * 2048;
        continue;
      }
      const length = data[p];
      bounds(data, p, length);
      const row = this.record(data.subarray(p, p + length));
      p += length;
      if (row.name === "\x00" || row.name === "\x01") continue;
      const path = prefix + row.name.replace(/;\d+$/, "").toUpperCase();
      if (row.directory) this.walk(row, path + "/", visited);
      else
        this.files.set(path, {
          path,
          name: path.split("/").at(-1),
          size: row.size,
          lba: row.lba,
        });
    }
  }
  async raw(path) {
    const row = this.files.get(path.toUpperCase());
    if (!row) throw new Error(`Missing companion: ${path}`);
    return this.read(row.lba, row.size);
  }
  async get(path) {
    path = path.toUpperCase();
    if (!this.cache.has(path))
      this.cache.set(path, this.raw(path).then(decompressRnc));
    return this.cache.get(path);
  }
  has(path) {
    return this.files.has(path.toUpperCase());
  }
}

export class DirectoryAssets {
  constructor(files) {
    this.name = "Local game folder";
    this.cache = new Map();
    this.files = new Map();
    for (const file of files) {
      let path = (file.webkitRelativePath || file.name)
        .split("/")
        .slice(1)
        .join("/")
        .toUpperCase();
      if (!path) path = file.name.toUpperCase();
      this.files.set(path, {
        path,
        name: path.split("/").at(-1),
        size: file.size,
        file,
      });
    }
    this.entries = [...this.files.values()].sort((a, b) =>
      a.path.localeCompare(b.path),
    );
    if (!this.entries.length) throw new Error("The selected folder is empty");
  }
  async raw(path) {
    const row = this.files.get(path.toUpperCase());
    if (!row) throw new Error(`Missing companion: ${path}`);
    return new Uint8Array(await row.file.arrayBuffer());
  }
  async get(path) {
    path = path.toUpperCase();
    if (!this.cache.has(path))
      this.cache.set(path, this.raw(path).then(decompressRnc));
    return this.cache.get(path);
  }
  has(path) {
    return this.files.has(path.toUpperCase());
  }
}
export function family(path) {
  const name = path.split("/").at(-1);
  if (/^(?:HBLK|COL\d|MAP\d|GAME\d)/.test(name)) return "World";
  if (/\.ANI$|^(?:HSPR|HPOINTER|MSPR)/.test(name)) return "Sprites";
  if (/^(?:MFNT|HFNT|HREQ|FONT\.)/.test(name)) return "Fonts";
  if (/\.PAL$|^HPAL/.test(name)) return "Palettes";
  if (/^(?:ISNDS|[G]?SOUND)/.test(name) && /\.(DAT|TAB)$/.test(name))
    return "Sound";
  if (/\.(XMI|AD|OPL)$/.test(name)) return "Music";
  if (/^MISS/.test(name) || /\.(PDF|ALL|1)$/.test(name)) return "Text";
  if (
    /^(?:INTRO|M(?:BRIEF|BRIEOUT|CONFOUT|CONFUP|DEBRIEF|DEOUT|ENDLOSE|ENDWIN|GAMEWIN|LOSA|LOSAOUT|LOSEGAM|MAP|MAPOUT|MULTI|MULTOUT|OPTION|OPTOUT|RESOUT|RESRCH|SCRENUP|SELECT|SELOUT|TITLE)|MULTIOPT|MULTIOUT)\.DAT$/.test(
      name,
    )
  )
    return "Movies";
  if (
    /\.LBM$|^(?:MLOGOS|MMINLOGO|MMAPBLK|MCONSCR)\.DAT$/.test(name) ||
    /(?:^|\/)DATA\/(?:MAIN|MAINS|SELECT|LANGUAGE|SOUNDC|SOUNDIO|SOUNDOF|TITLE)\.DAT$/.test(
      path,
    )
  )
    return "Images";
  return "Other";
}
