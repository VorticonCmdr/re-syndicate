// Input module for oracle-trace --input-module: aimed play from the live state (base build). Every 3rd
// pass one action: select a weapon slot (left click), drop one (right click on a slot: order code 10),
// get into / follow a vehicle (left click: codes 0x19/9), pick up an unowned weapon (left click:
// code 5), drag a level slider (codes 12-14), toggle group mode (orders + 32), or fire at a live pedestrian (right click held 1-3 passes: code 8). Targets come from the
// 128x128 thing grid (heads at 0x21813E, things at 0x22013E + handle, next at +0) and are projected
// to the screen like the sprite pass (0x1D1597..: x = ((sx - sy) >> 3) + 0x80,
// y = (((sx + sy) / 2 - z) >> 3) + 0x10 with sx = x - (viewX << 7)). Seeded (AIM_SEED env).
let s = Number(process.env.AIM_SEED ?? 7) >>> 0 || 1;
const rnd = (k) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % k; };
let release = null;
const slot = (k) => [6 + (k & 3) * 30, 212 + (k >> 2) * 22];
const click = (x, y, button) => [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button, pressed: true }, { type: "mouse_button", button, pressed: false, delay_ms: 80 }];
export default function (pass, data, { base, build }) {
  if (build.id === "dd") return null; // base addresses only
  const u8 = (a) => data[a - base], u16 = (a) => data[a - base] | (data[a - base + 1] << 8), i16 = (a) => (u16(a) << 16) >> 16;
  // AIM_BOMB_AT=<pass>: press D (key index 0x20 -> order 0x10, the selected agent's chest bomb, 0x1E166A)
  const bomb = Number(process.env.AIM_BOMB_AT ?? -1);
  if (pass === bomb) return [{ key: "KBD_d", pressed: true }];
  if (pass === bomb + 1) return [{ key: "KBD_d", pressed: false }];
  if (bomb >= 0 && pass > bomb) return null;
  if (release && release.at === pass) { const r = release.ev; release = null; return [r]; }
  if (release || pass < 3 || pass % 3) return null;
  const roll = rnd(24);
  if (roll >= 20) {
    if (roll === 23) return click(64, 93, "left"); // group mode toggle (panel table 0x2091C0: x 0, y 0x5A, 0x80 x 8)
    // level slider of agent i (boxes at 0x209142 + 0x12 i: x/y at +2/+4), bands 0x2E/0x3C/0x4A..+0xE
    // (0x1E2206: codes 12, 14, 13 while the left button is held), held for 1-2 passes
    const i = rnd(4), x0 = u16(0x209144 + 0x12 * i), y0 = u16(0x209146 + 0x12 * i);
    const x = x0 + 4 + rnd(0x38), y = y0 + [0x2e, 0x3c, 0x4a][rnd(3)] + 2 + rnd(10);
    release = { at: pass + 1 + rnd(2), ev: { type: "mouse_button", button: "left", pressed: false } };
    return [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "left", pressed: true }];
  }
  if (roll < 3) { const [x, y] = slot(rnd(8)); return click(x, y, "left"); }
  if (roll < 5) { const [x, y] = slot(rnd(4)); return click(x, y, "right"); }
  const vx = i16(0x218030), vy = i16(0x218032);
  const things = { ped: [], vehicle: [], item: [] };
  for (let cell = 0; cell < 0x4000; cell++) {
    for (let h = u16(0x21813e + 2 * cell), guard = 0; h && guard < 64; h = u16(0x22013e + h), guard++) {
      const t = 0x22013e + h;
      if (u8(t + 0xa) & 1 || u8(t + 0xb) & 1) continue;
      const sx = i16(t + 4) - (vx << 7), sy = i16(t + 6) - (vy << 7);
      const mx = ((sx - sy) >> 3) + 0x80, my = ((Math.trunc((sx + sy) / 2) - i16(t + 8)) >> 3) + 0x10;
      if (!(mx >= 0x90 && mx < 0x270 && my >= 16 && my < 0x180)) continue;
      const type = u8(t + 0x18);
      if (type === 1 && t >= 0x220140 + 8 * 0x5c) things.ped.push([mx, my - 8]);
      else if (type === 2) things.vehicle.push([mx, my - 8]);
      else if (type === 4 && u16(t + 0x20) === 0) things.item.push([mx, my - 2]);
    }
  }
  const pickFrom = (l) => l[rnd(l.length)];
  if (roll < 9 && things.item.length) { const [x, y] = pickFrom(things.item); return click(x, y, "left"); }
  if (roll < 12 && things.vehicle.length) { const [x, y] = pickFrom(things.vehicle); return click(x, y, "left"); }
  if (!things.ped.length) return null;
  const [x, y] = pickFrom(things.ped);
  release = { at: pass + 1 + rnd(3), ev: { type: "mouse_button", button: "right", pressed: false } };
  return [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "right", pressed: true }];
}
