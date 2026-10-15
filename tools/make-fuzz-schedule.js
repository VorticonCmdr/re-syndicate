// Seeded random player-input schedule for live recordings (tools/oracle-trace.js --input): the same
// kinds of input as tools/fuzz-missions.js (clicks over the world view and the panel, right clicks,
// number and command keys), as dosbox-automation events keyed by pass. A recording made with it,
// replayed by tools/replay-pass.js, checks the statically ported paths that such input reaches.
//   node tools/make-fuzz-schedule.js <seed> <passes> [every=3] > schedule.json
const [seed = "1", passes = "300", every = "3"] = process.argv.slice(2);
let s = Number(seed) >>> 0 || 1;
const rnd = (k) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % k; };
const KEYS = ["KBD_1", "KBD_2", "KBD_3", "KBD_4", "KBD_5", "KBD_0", "KBD_a", "KBD_c", "KBD_q", "KBD_t", "KBD_up", "KBD_down", "KBD_left", "KBD_right"];
const out = {};
for (let p = 3; p < Number(passes) - 2; p += Number(every)) {
  const r = rnd(100);
  const x = r < 35 ? rnd(128) : 128 + rnd(512), y = rnd(400);
  if (r < 70) {
    const button = rnd(3) === 0 ? "right" : "left";
    out[p] = [{ type: "mouse_move", x_abs: x, y_abs: y }, { type: "mouse_button", button, pressed: true }];
    out[p + 1] = [{ type: "mouse_button", button, pressed: false }]; // released one pass later, as a human click
  } else if (r < 85) out[p] = [{ type: "mouse_move", x_abs: x, y_abs: y }];
  else { const k = KEYS[rnd(KEYS.length)]; out[p] = [{ key: k, pressed: true }]; out[p + 1] = [{ key: k, pressed: false }]; }
}
console.log(JSON.stringify(out));
