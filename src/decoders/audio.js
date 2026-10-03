import { ascii, bounds, u16, u32, view } from "./binary.js";
export function soundTable(bytes, data) {
  if (bytes.length % 32) throw new Error("Invalid sound table");
  if (u32(bytes, 26) !== data.length)
    throw new Error("Sound bank length disagrees with table");
  return Array.from({ length: bytes.length / 32 - 1 }, (_, n) => {
    const p = (n + 1) * 32,
      offset = u32(bytes, p + 18),
      length = u32(bytes, p + 26);
    bounds(data, offset, length);
    return { id: n, offset, length };
  });
}
export function voc(bytes) {
  if (ascii(bytes.subarray(0, 19)) !== "Creative Voice File")
    throw new Error("Not a VOC sample");
  let p = u16(bytes, 20),
    rate = 0,
    channels = 1,
    bits = 8,
    codec = 0,
    repeated = false;
  const parts = [];
  while (p < bytes.length && bytes[p]) {
    bounds(bytes, p, 4);
    const type = bytes[p],
      length = bytes[p + 1] | (bytes[p + 2] << 8) | (bytes[p + 3] << 16);
    p += 4;
    bounds(bytes, p, length);
    const end = p + length;
    if (type === 1) {
      if (length < 2) throw new Error("Truncated VOC format");
      rate = Math.round(1e6 / (256 - bytes[p]));
      codec = bytes[p + 1];
      bits = 8;
      channels = 1;
      p += 2;
    } else if (type === 9) {
      bounds(bytes, p, 12);
      rate = u32(bytes, p);
      bits = bytes[p + 4];
      channels = bytes[p + 5];
      codec = u16(bytes, p + 6);
      p += 12;
    } else if (type === 6 || type === 7) repeated = true;
    if (type === 1 || type === 2 || type === 9) {
      if (
        (codec !== 0 && codec !== 4) ||
        !rate ||
        !channels ||
        (bits !== 8 && bits !== 16)
      )
        throw new Error(`Unsupported VOC codec ${codec}`);
      const samples = new Float32Array((end - p) / (bits / 8));
      const data = view(bytes);
      for (let i = 0; i < samples.length; i++)
        samples[i] =
          bits === 8
            ? (bytes[p + i] - 128) / 128
            : data.getInt16(p + i * 2, true) / 32768;
      parts.push(samples);
    } else if (type === 3) {
      bounds(bytes, p, 3);
      const silenceRate = Math.round(1e6 / (256 - bytes[p + 2]));
      if (rate && rate !== silenceRate)
        throw new Error("VOC changes sample rate");
      rate = silenceRate;
      parts.push(new Float32Array(u16(bytes, p) + 1));
    }
    p = end;
  }
  const samples = new Float32Array(
    parts.reduce((sum, part) => sum + part.length, 0),
  );
  let offset = 0;
  for (const part of parts) {
    samples.set(part, offset);
    offset += part.length;
  }
  return {
    samples,
    rate,
    channels,
    repeated,
    duration: samples.length / channels / rate,
  };
}
export function wav(samples, rate, channels = 1) {
  const bytes = new Uint8Array(44 + samples.length * 2),
    v = view(bytes);
  const write = (p, s) => {
    for (let i = 0; i < s.length; i++) bytes[p + i] = s.charCodeAt(i);
  };
  write(0, "RIFF");
  v.setUint32(4, bytes.length - 8, true);
  write(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, channels, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * channels * 2, true);
  v.setUint16(32, channels * 2, true);
  v.setUint16(34, 16, true);
  write(36, "data");
  v.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++)
    v.setInt16(
      44 + i * 2,
      Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767),
      true,
    );
  return bytes;
}
export function timbres(bytes) {
  const result = [];
  for (let p = 0; p + 6 <= bytes.length; p += 6) {
    if (bytes[p + 1] === 255) break;
    const offset = u32(bytes, p + 2),
      length = u16(bytes, offset);
    bounds(bytes, offset, length);
    if (length !== 14 && length !== 25)
      throw new Error(`Unsupported AIL timbre length ${length}`);
    result.push({
      program: bytes[p],
      bank: bytes[p + 1],
      offset,
      length,
      data: bytes.subarray(offset, offset + length),
    });
  }
  return result;
}
