// Input module for oracle-trace --input-module: aimed combat from the live state. Every 3rd pass
// either selects a random weapon slot of the selected agent (panel, 2 rows x 4) or right-clicks
// (held 1-3 passes) on a random live non-agent pedestrian that is on screen (inverse of the cursor
// mapping of 0x1C5ED0); every 25th pass the agents walk towards one. Seeded (AIM_SEED env).
let s = Number(process.env.AIM_SEED ?? 7) >>> 0 || 1;
const rnd = (k) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % k; };
let release = null;
export default function (pass, data, { base, build }) {
  const u8 = (a) => data[a - base], i16 = (a) => ((data[a - base] | (data[a - base + 1] << 8)) << 16) >> 16;
  const u32 = (a) => (data[a - base] | (data[a - base + 1] << 8) | (data[a - base + 2] << 16) | (data[a - base + 3] << 24)) >>> 0;
  const g = build.id === "dd" ? null : { view: 0x218030, peds: 0x220140, end: 0x214b10 }; // base only for now
  if (!g) return null;
  if (release && release.at === pass) { const r = release.ev; release = null; return [r]; }
  if (release || pass < 3 || pass % 3) return null;
  if (rnd(5) === 0) { const k = rnd(8), x = 6 + (k & 3) * 30, y = 212 + (k >> 2) * 22;
    return [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button: "left", pressed: true }, { type: "mouse_button", button: "left", pressed: false, delay_ms: 80 }]; }
  const vx = i16(g.view), vy = i16(g.view + 2), end = u32(g.end), c = [];
  const project = (a) => {
    const A = (i16(a + 4) >> 3) - (vx << 4), B = (i16(a + 6) >> 3) - (vy << 4);
    return [0x80 + A - B, ((A + B) >> 1) - (i16(a + 8) >> 4)];
  };
  if (rnd(2) === 0) { // map objects (records 0x2296A0..0x22DEA0, 0x24 bytes; +0x18 kind, +0x19 state): hits take the 0x1C77EC object table
    for (let a = 0x2296a0; a < 0x22dea0; a += 0x24) {
      if (u8(a + 0x18) === 0) continue;
      const [mx, my] = project(a);
      if (mx >= 0x90 && mx < 0x270 && my >= 16 && my < 0x180) c.push([mx, my]);
    }
  }
  // vehicles (+0x18 == 2: left click = get in) and loose items (+0x18 == 4: left click = pick up)
  let leftTarget = false;
  if (!c.length && rnd(3) === 0) {
    const want = rnd(2) === 0 ? 2 : 4;
    for (let a = g.peds; a < end; a += 0x5c) {
      if (u8(a + 0x18) !== want) continue;
      const [mx, my] = project(a);
      if (mx >= 0x90 && mx < 0x270 && my >= 16 && my < 0x180) c.push([mx, my]);
    }
    leftTarget = c.length > 0;
  }
  if (!c.length) for (let a = g.peds + 8 * 0x5c; a < end; a += 0x5c) {
    if (u8(a + 0x18) !== 1 || (u8(a + 0x0b) & 1)) continue;
    const [mx, my] = project(a);
    if (mx >= 0x90 && mx < 0x270 && my >= 16 && my < 0x180) c.push([mx, my]);
  }
  if (!c.length) return null;
  const [x, y] = c[rnd(c.length)];
  const button = leftTarget || pass % 25 === 0 ? "left" : "right";
  release = { at: pass + 1 + rnd(3), ev: { type: "mouse_button", button, pressed: false } };
  return [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button, pressed: true }];
}
