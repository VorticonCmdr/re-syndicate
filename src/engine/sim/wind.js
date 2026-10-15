import { random } from "./rng.js";
import { WIND_DX, WIND_DY, WIND_STRENGTH, WIND_DIRECTION } from "./level.js";
// [STATIC] MAIN 0x1DD300, the first call of the world update 0x1DD280:
//   dir = (dir + random(9) - 2) & 0xFF
//   dx  = (tableX[dir] * strength) >> 8   (i16 table 0x20EB90, arithmetic shift)
//   dy  = (tableY[dir] * strength) >> 8   (i16 table 0x20ED90)
// [PROVEN] it is the only RNG consumer in an idle mission-1 pass (return 0x1DD308).
// WIND_TABLE_X = g.x20eb90
// WIND_TABLE_Y = g.x20ed90
export function windTables(exe) {
  return { x: exe.i16Table(exe.g.x20eb90, 256), y: exe.i16Table(exe.g.x20ed90, 256) };
}
export function updateWind(level, tables) {
  const direction = (level.u8(WIND_DIRECTION) + random(level, 9) - 2) & 0xff;
  level.setU8(WIND_DIRECTION, direction);
  const strength = level.u8(WIND_STRENGTH);
  level.setI16(WIND_DX, (tables.x[direction] * strength) >> 8);
  level.setI16(WIND_DY, (tables.y[direction] * strength) >> 8);
}
