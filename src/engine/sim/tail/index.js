// Tail of the world update 0x1DD280: 0x1D2BB0 (effects), 0x1DF970 (objects),
// then JMP 0x1ED8C0 (vehicles). [WF] drafts; every outside-block value is read
// from or written to its original address in Machine state.
import { Mem } from "./mem.js";
import { updateEffects } from "./effects.js";
import { updateObjects } from "./objects.js";
import { updateVehicles } from "./vehicles.js";
const words = (g) => ({ "0x214B58": g.x214b58, "0x214B5A": g.x214b5a, "0x214B5C": g.x214b5c });
// Adapter for the drafts' Globals interface (get/set/add by key).
function machineGlobals(machine) {
  const WORDS = words(machine.g);
  return {
    get(key) {
      if (key in WORDS) return machine.i16(WORDS[key]);
      if (key === "0x214B20") return machine.view.getInt32(machine.offset(machine.g.x214b20, 4), true);
      // first agent index of the local player: byte [0x212581 + 1047 * i16 [0x214B46]] [WF] MAIN 0x1ED786..0x1ED7AC
      // BUILD: stride
      if (key === "agentBase") return machine.u8((machine.g.x2124cc + 0xb5) + machine.build.player.stride * machine.i16(machine.g.x214b46));
      throw new Error(`unknown global ${key}`);
    },
    set(key, value) {
      if (!(key in WORDS)) throw new Error(`unknown global ${key}`);
      machine.setU16(WORDS[key], value & 0xffff);
    },
    add(key, delta) {
      if (key !== "0x214B20") throw new Error(`unknown global ${key}`);
      const o = machine.offset(machine.g.x214b20, 4);
      machine.view.setInt32(o, (machine.view.getInt32(o, true) + delta) | 0, true);
    },
  };
}
export function tailContext(exe, fra, sta) {
  const fv = new DataView(fra.buffer, fra.byteOffset, fra.byteLength);
  const sv = new DataView(sta.buffer, sta.byteOffset, sta.byteLength);
  return {
    exe,
    frames: {
      count: fra.length >> 3,
      next: (f) => fv.getUint16(f * 8 + 6, true), // [WF] MAIN 0x1DD2DA
      flags5: (f) => fra[f * 8 + 5], // [WF] MAIN 0x1DD2F1
    },
    animStart: (si) => sv.getUint16(si * 2, true), // [WF] MAIN 0x1E0247
    sqrtGuess: Array.from({ length: 32 }, (_, i) => exe.u16(0x203cb1 + 2 * i)), // [WF] MAIN 0x203C8B
  };
}
// extra: { map, col } for the bullet probes (0x1C6180 uses [0x209388] and
// [0x214AF0]); data: MAIN data object at original addresses (Machine).
export function worldTail(machine, tail, extra = {}) {
  const ctx = tailCtx(machine, tail, extra);
  const m = new Mem(machine.level);
  updateEffects(m, ctx); // 0x1D2BB0
  updateObjects(m, ctx); // 0x1DF970
  updateVehicles(m, ctx); // 0x1ED8C0
}
// The context the world-tail drafts run with (also used by tests/effects.test.js).
export function tailCtx(machine, tail, extra = {}) {
  return {
    ...tail,
    ...extra,
    data: {
      g: machine.g, // global address table (src/engine/builds.js)
      build: machine.build,
      u8: (a) => machine.u8(a),
      i16: (a) => machine.i16(a),
      u32: (a) => machine.view.getUint32(machine.offset(a, 4), true),
      setU32: (a, v) => machine.view.setUint32(machine.offset(a, 4), v >>> 0, true),
      setU8: (a, v) => machine.setU8(a, v & 0xff), // [WF] drafts/missions: 0x1EC810 sound queue 0x215C1C
      u16: (a) => machine.u16(a),
      setU16: (a, v) => machine.setU16(a, v & 0xffff),
      dg: machine.dg, // DD-only globals (tools/data/dd-only-globals.json)
    },
    objectsEnd: machine.view.getUint32(machine.offset(machine.g.x214b1c, 4), true), // [WF] loop end [0x214B1C]
    vehiclesEnd: machine.view.getUint32(machine.offset(machine.g.x214b0c, 4), true), // [WF] loop end [0x214B0C]
    globals: machineGlobals(machine),
  };
}
