// Input module for oracle-trace --input-module: aimed play from the live state (base and DD: base
// addresses are translated through build.g; panel positions come from the panel tables). Every 3rd
// pass one action: select a weapon slot (left click), drop one (right click on a slot: order code 10),
// get into / follow a vehicle (left click: codes 0x19/9), pick up an unowned weapon (left click:
// code 5), drag a level slider (codes 12-14), toggle group mode (orders + 32), or fire at a live pedestrian (right click held 1-3 passes: code 8). Targets come from the
// 128x128 thing grid (heads at 0x21813E, things at 0x22013E + handle, next at +0) and are projected
// to the screen like the sprite pass (0x1D1597..: x = ((sx - sy) >> 3) + 0x80,
// y = (((sx + sy) / 2 - z) >> 3) + 0x10 with sx = x - (viewX << 7)). Seeded (AIM_SEED env).
import { BUILDS } from "../../src/engine/builds.js";
let s = Number(process.env.AIM_SEED ?? 7) >>> 0 || 1;
const rnd = (k) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % k; };
let release = null;
// AIM_*_AT=<pass,...>: forced passes; unset -> none (a bare "".split gave [0] and fired at pass 0)
const at = (v) => (v ?? "").split(",").filter((x) => x.trim() !== "").map(Number);
const objStates = process.env.AIM_OBJ_STATES ? new Set(process.env.AIM_OBJ_STATES.split(",").map(Number)) : null;
const later = new Map(); // pass -> events queued by a multi-pass action
const click = (x, y, button) => [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button, pressed: true }, { type: "mouse_button", button, pressed: false, delay_ms: 80 }];
// A view point at least 24 px from every projected thing (a plain ground click: no hover).
function emptyGround(data, base, A) {
  const u16 = (a) => data[a - base] | (data[a - base + 1] << 8), i16 = (a) => (u16(a) << 16) >> 16;
  const vx = i16(A(0x218030)), vy = i16(A(0x218032)), pts = [];
  for (let cell = 0; cell < 0x4000; cell++)
    for (let h = u16(A(0x21813e) + 2 * cell), k = 0; h && k < 64; h = u16(A(0x22013e) + h), k++) {
      const t = A(0x22013e) + h, sx = i16(t + 4) - (vx << 7), sy = i16(t + 6) - (vy << 7);
      pts.push([((sx - sy) >> 3) + 0x80, ((Math.trunc((sx + sy) / 2) - i16(t + 8)) >> 3) + 0x10]);
    }
  for (let r = 0; r < 12; r++) for (let q = 0; q < 16; q++) {
    const x = 0x170 + Math.round(Math.cos(q * 0.39) * (40 + 12 * r)), y = 0xc0 + Math.round(Math.sin(q * 0.39) * (30 + 9 * r));
    if (x < 0x90 || x >= 0x270 || y < 24 || y >= 0x178) continue;
    if (pts.every(([px, py]) => Math.abs(px - x) > 24 || Math.abs(py - y) > 40)) return [x, y];
  }
  return [0x170 + 150, 0xc0 + 100];
}
export default function (pass, data, { base, build }) {
  const g = (build.g ?? BUILDS[build.id ?? "base"].g); // oracle-trace passes its hook table (no .g)
  const A = (a) => g[`x${a.toString(16)}`] ?? a; // base address -> this build's
  const u8 = (a) => data[a - base], u16 = (a) => data[a - base] | (data[a - base + 1] << 8), i16 = (a) => (u16(a) << 16) >> 16;
  // AIM_BOMB_AT=<pass>: press D (key index 0x20 -> order 0x10, the selected agent's chest bomb, 0x1E166A)
  const bomb = process.env.AIM_BOMB_AT ? Number(process.env.AIM_BOMB_AT) : -2;
  if (pass === bomb) return [{ key: "KBD_d", pressed: true }];
  if (pass === bomb + 1) return [{ key: "KBD_d", pressed: false }];
  if (bomb >= 0 && pass > bomb) return null;
  // AIM_CHORD_AT=<pass,...>: R, E, S one per pass from there, released together 4 passes later (0x1E16D7 -> order 0x17)
  if (at(process.env.AIM_CHORD_AT).includes(pass) && !release) {
    later.set(pass + 1, [{ key: "KBD_e", pressed: true }]);
    later.set(pass + 2, [{ key: "KBD_s", pressed: true }]);
    later.set(pass + 4, [{ key: "KBD_s", pressed: false }]);
    later.set(pass + 5, [{ key: "KBD_e", pressed: false }]);
    later.set(pass + 6, [{ key: "KBD_r", pressed: false }]);
    release = { at: pass + 7, ev: [] };
    return [{ key: "KBD_r", pressed: true }];
  }
  // AIM_GROUP_AT=<pass,...>: click the group-mode toggle (orders + 32)
  if (at(process.env.AIM_GROUP_AT).includes(pass) && !release) {
    const r = A(0x2091c0);
    return click(u16(r + 2) + (u8(r + 6) >> 1), u16(r + 4) + (u8(r + 7) >> 1), "left");
  }
  // AIM_ET_AT=<pass,...> (DD): hold E and T (keys 0x12, 0x14; with [0x21DB59] set DD 0x1E45A7 sets
  // [0x20CB6E]) and left-click the ground meanwhile: order 0x1B instead of 3 (DD 0x1E4D19..0x1E4D35)
  if (at(process.env.AIM_ET_AT).includes(pass) && !release) {
    later.set(pass + 1, [{ key: "KBD_t", pressed: true }]);
    later.set(pass + 3, (d) => { const [x, y] = emptyGround(d, base, A); return [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "left", pressed: true }]; });
    later.set(pass + 4, [{ type: "mouse_button", button: "left", pressed: false }]);
    later.set(pass + 6, [{ key: "KBD_t", pressed: false }]);
    later.set(pass + 7, [{ key: "KBD_e", pressed: false }]);
    release = { at: pass + 8, ev: [] };
    return [{ key: "KBD_e", pressed: true }];
  }
  if (later.has(pass)) { const e = later.get(pass); later.delete(pass); return typeof e === "function" ? e(data) : e; }
  if (release && release.at === pass) { const r = release.ev; release = null; return [r].flat(); }
  if (release || pass < 3 || pass % 3) return null;
  // keep the 6 passes before a forced action (AIM_CHORD_AT / AIM_ET_AT / AIM_BOMB_AT) free of random actions
  const forced = [process.env.AIM_CHORD_AT, process.env.AIM_ET_AT, process.env.AIM_BOMB_AT, process.env.AIM_GROUP_AT].flatMap((v) => (v ?? "").split(",")).filter(Boolean).map(Number);
  if (forced.some((f) => f > pass && f - pass <= 6)) return null;
  // panel table records (0x12 bytes: +0 state, +2 x, +4 y, +6 w, +7 h; 0xFF9D ends): weapon slots
  // 0x209286, mode buttons 0x2091C0 (group toggle first), agent boxes 0x209142
  const rec = (tbl, k) => { const r = A(tbl) + 0x12 * k; return { x: u16(r + 2), y: u16(r + 4), w: u8(r + 6), h: u8(r + 7) }; };
  const centre = ({ x, y, w, h }) => [x + (w >> 1), y + (h >> 1)];
  const slot = (k) => centre(rec(0x209286, k));
  // AIM_CYCLE_SLOTS: every 30 passes select the next weapon slot (0..7), so every carried weapon
  // (area weapons too) is fired at the targets in turn
  if (process.env.AIM_CYCLE_SLOTS && pass % 30 === 0) { const [x, y] = slot((pass / 30) % 8); return click(x, y, "left"); }
  const roll = rnd(24);
  if (roll >= 20) {
    if (roll === 23) { const [x, y] = centre(rec(0x2091c0, 0)); return click(x, y, "left"); } // group mode toggle
    // level slider of agent i (boxes at 0x209142 + 0x12 i: x/y at +2/+4), bands 0x2E/0x3C/0x4A..+0xE
    // (0x1E2206: codes 12, 14, 13 while the left button is held), held for 1-2 passes
    const i = rnd(4), { x: x0, y: y0 } = rec(0x209142, i);
    const x = x0 + 4 + rnd(0x38), y = y0 + [0x2e, 0x3c, 0x4a][rnd(3)] + 2 + rnd(10);
    release = { at: pass + 1 + rnd(2), ev: { type: "mouse_button", button: "left", pressed: false } };
    return [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "left", pressed: true }];
  }
  if (roll < 3) { const [x, y] = slot(rnd(8)); return click(x, y, "left"); }
  if (roll < 5) { const [x, y] = slot(rnd(4)); return click(x, y, "right"); }
  const vx = i16(A(0x218030)), vy = i16(A(0x218032));
  const me = i16(A(0x214b46)), stride = (BUILDS[build.id ?? "base"].player ?? { stride: 0x417 }).stride;
  const myTeam = A(0x220140) + 0x5c * u8(A(0x2124cc) + stride * me + 0xb5);
  const things = { ped: [], vehicle: [], item: [], agent: [], obj: [] };
  for (let cell = 0; cell < 0x4000; cell++) {
    for (let h = u16(A(0x21813e) + 2 * cell), guard = 0; h && guard < 64; h = u16(A(0x22013e) + h), guard++) {
      const t = A(0x22013e) + h;
      if (u8(t + 0xa) & 1 || u8(t + 0xb) & 1) continue;
      const sx = i16(t + 4) - (vx << 7), sy = i16(t + 6) - (vy << 7);
      const mx = ((sx - sy) >> 3) + 0x80, my = ((Math.trunc((sx + sy) / 2) - i16(t + 8)) >> 3) + 0x10;
      if (!(mx >= 0x90 && mx < 0x270 && my >= 16 && my < 0x180)) continue;
      const type = u8(t + 0x18);
      if (type === 1 && t >= A(0x220140) + 8 * 0x5c) things.ped.push([mx, my - 8]);
      // AIM_ENEMY_AGENTS (network game): the other team's agents are targets too (records outside my 4)
      else if (process.env.AIM_ENEMY_AGENTS && type === 1 && (t < myTeam || t >= myTeam + 4 * 0x5c)) things.ped.push([mx, my - 8]);
      else if (type === 1 && t < A(0x220140) + 4 * 0x5c) things.agent.push([mx, my - 8]);
      else if (type === 2) things.vehicle.push([mx, my - 8]);
      else if (type === 4 && u16(t + 0x20) === 0) things.item.push([mx, my - 2]);
      else if (type === 5 && (!objStates || objStates.has(u8(t + 0x19)))) things.obj.push([mx, my - 4]); // AIM_OBJ_STATES=1,26,..: only these
    }
  }
  const pickFrom = (l) => l[rnd(l.length)];
  if (process.env.AIM_EXTRA) { // rarer inputs (order codes 0x11/0x31, 4/0x24, 0x1A/0x3A, 0x16/0x36, 0x17/0x37)
    const extra = rnd(10);
    if (extra === 0 && things.ped.length) { // both buttons in the view (0x1E1D34: 0x214B71 && 0x214B70 -> 0x11)
      const [x, y] = pickFrom(things.ped);
      release = { at: pass + 1, ev: [{ type: "mouse_button", button: "left", pressed: false }, { type: "mouse_button", button: "right", pressed: false }] };
      return [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "left", pressed: true }, { type: "mouse_button", button: "right", pressed: true }];
    }
    if (extra === 1 && things.ped.length) { const [x, y] = pickFrom(things.ped); return click(x, y, "left"); } // follow a pedestrian (4)
    if (extra === 2 && things.agent.length) { const [x, y] = pickFrom(things.agent); return click(x, y, "left"); } // own agent (0x1A)
    if (extra === 3) { // R+E+S chord (0x1E16D7: keys 0x13, 0x12, 0x1F -> 0x17)
      // one key per pass (a burst of three lost S live, aim5; in-batch delays overran the next post: 409)
      later.set(pass + 1, [{ key: "KBD_e", pressed: true }]);
      later.set(pass + 2, [{ key: "KBD_s", pressed: true }]);
      release = { at: pass + 4, ev: ["KBD_r", "KBD_e", "KBD_s"].map((key) => ({ key, pressed: false })) };
      return [{ key: "KBD_r", pressed: true }];
    }
    if (extra === 4 && things.ped.length) { // long burst to empty the weapon (0x16)
      const [x, y] = pickFrom(things.ped);
      release = { at: pass + 12 + rnd(12), ev: { type: "mouse_button", button: "right", pressed: false } };
      return [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "right", pressed: true }];
    }
  }
  if (roll < 9 && things.item.length) { const [x, y] = pickFrom(things.item); return click(x, y, "left"); }
  if (roll < 12 && things.vehicle.length) { const [x, y] = pickFrom(things.vehicle); return click(x, y, "left"); }
  // AIM_OBJ: half of the shots go at map objects (type 5: hits dispatch on their state, 0x1C77EC)
  const targets = process.env.AIM_OBJ && things.obj.length && (rnd(2) === 0 || !things.ped.length) ? things.obj : things.ped;
  if (!targets.length) return null;
  const [x, y] = pickFrom(targets);
  release = { at: pass + 1 + rnd(3), ev: { type: "mouse_button", button: "right", pressed: false } };
  return [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "right", pressed: true }];
}
