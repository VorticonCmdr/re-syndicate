// Animation tables MAIN reaches through heap pointers. [PROVEN] (ledger):
// [0x209378] -> exact copy of decoded HSTA-0.ANI (u16 start frame per anim id),
// [0x209368] -> exact copy of decoded HFRA-0.ANI (8-byte frame records).
// Reads past a table end throw instead of returning invented values.
export function animTables(sta, fra) {
  const s = new DataView(sta.buffer, sta.byteOffset, sta.length);
  const f = new DataView(fra.buffer, fra.byteOffset, fra.length);
  const check = (ok, what) => {
    if (!ok) throw new RangeError(`${what} outside the loaded table`);
  };
  return {
    start(anim) {
      check(anim * 2 + 2 <= sta.length, `STA[${anim}]`);
      return s.getUint16(anim * 2, true);
    },
    frameNext(frame) {
      check(frame * 8 + 8 <= fra.length, `FRA[${frame}]`);
      return f.getUint16(frame * 8 + 6, true);
    },
    frameLast(frame) {
      check(frame * 8 + 8 <= fra.length, `FRA[${frame}]`);
      return f.getUint8(frame * 8 + 5) & 1;
    },
  };
}
