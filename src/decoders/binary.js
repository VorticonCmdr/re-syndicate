export function view(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}
export function bounds(bytes, start, length) {
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(length) ||
    start < 0 ||
    length < 0 ||
    start + length > bytes.length
  )
    throw new Error(
      `Truncated asset at byte ${start} (${length} bytes required)`,
    );
}
export function text(bytes) {
  return new TextDecoder("windows-1252").decode(bytes);
}
export function ascii(bytes) {
  return String.fromCharCode(...bytes);
}
export function u16(bytes, offset) {
  bounds(bytes, offset, 2);
  return view(bytes).getUint16(offset, true);
}
export function u32(bytes, offset) {
  bounds(bytes, offset, 4);
  return view(bytes).getUint32(offset, true);
}
export function signed(byte) {
  return byte > 127 ? byte - 256 : byte;
}
export function iffChunks(bytes, start = 12, end = bytes.length) {
  const result = [];
  const data = view(bytes);
  for (let p = start; p < end;) {
    bounds(bytes, p, 8);
    const size = data.getUint32(p + 4);
    bounds(bytes, p + 8, size);
    if (p + 8 + size > end) throw new Error("IFF chunk exceeds its container");
    result.push({ type: ascii(bytes.subarray(p, p + 4)), start: p + 8, size });
    p += 8 + size + (size & 1);
  }
  return result;
}
