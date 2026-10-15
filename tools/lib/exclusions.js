// Bytes of MAIN's data region that whole-region conformance checks skip, each
// with its evidence (docs/evidence/ledger.md). Everything else is compared.
export const EXCLUDED = [
  // Dead stack below the caller's ESP (0x217DB8 at the mission loop calls).
  { from: 0x217db8 - 0x1000, to: 0x217db8, why: "dead stack" },
  // Interrupt-owned real-time state written asynchronously by the PIT ISR.
  { from: 0x20fc20, to: 0x20fd2a, why: "timer-service tables (ISR)" },
  { from: 0x214b08, to: 0x214b0c, why: "72 Hz tick counter (ISR)" },
  { from: 0x214b80, to: 0x214b81, why: "72 Hz tick byte (ISR)" },
  // DD: the same ISR (DD 0x1DE2E0: INC [0x21B470]; INC [0x21DB61]; MOV [0x21DB45],1, and its copy at
  // 0x1DE33F..0x1DE353, = base 0x1DBAA0..0x1DBAAC) writes the flag at 0x21DB45; no base-named
  // global lies within 0x20 below it in the DD layout, so the DD address is given ([WF] DD disassembly).
  { from: 0x214b64, to: 0x214b65, why: "tick flag (ISR)", dd: 0x21db45 },
  // Presentation-only cursor drawing state, written by the mouse callback's
  // tick-gated redraw (0x1DF392..) and cursor routines; every raw reference
  // lies in 0x1DF3xx or 0x1F512C..0x1F5D18 ([STATIC] byte sweep, all 4 blocks).
  { from: 0x20908c, to: 0x20908e, why: "cursor draw x (presentation)" },
  { from: 0x209090, to: 0x209092, why: "cursor draw y (presentation)" },
  { from: 0x211f70, to: 0x211f74, why: "cursor screen pointer (presentation)" },
  // Sprite occlusion mask (16 x 20 bytes) built by the sprite blitters when a
  // sprite is drawn behind map blocks; every reference to 0x212174 in the whole
  // flattened image is in the blitters 0x1F6FC9, 0x1F8195, 0x1FC2A8, 0x1FCA71
  // ([STATIC] scan of game/flat/MAIN.canon.bin for 0x2121(6C..B3) dwords).
  { from: 0x212174, to: 0x2122b4, why: "sprite occlusion mask (presentation)" },
];
export const isExcluded = (address) => EXCLUDED.some((r) => address >= r.from && address < r.to);

// Builds other than base (tools/replay-pass.js, tools/check-runtime.js): the base ranges above
// translated through the nearest base-named global at or below each range start (offset < 0x20,
// else fail), or the explicit DD address where given; dead stack per build.
export const ignoreFor = (build) => {
  if (build.id === "base") return isExcluded;
  const named = Object.keys(build.g).map((n) => parseInt(n.slice(1), 16)).sort((x, y) => x - y);
  const shift = (a) => {
    let n = null;
    for (const v of named) { if (v > a) break; n = v; }
    if (n === null || a - n >= 0x20) throw new Error(`exclusion 0x${a.toString(16)}: no base-named global within 0x20 below it`);
    return build.g[`x${n.toString(16)}`] + (a - n);
  };
  const ranges = [
    // DD dead stack below the mission loop's ESP at its calls: base 0x217DB8 is ESP in 0x1C4210
    // at its calls (menu2 frontendExit/bracketA..C stops); DD 0x220DAC is ESP in 0x1C5A60 at the
    // same stops (dd-menu1 485..488; main's frame is 4 bytes smaller, DD 0x1DDD63 SUB ESP,0x84 vs
    // base 0x1DB4D3 SUB ESP,0x88). At the pass sync both builds have the pacer argument pushed below
    // it (base ESP 0x217DB4 at 0x1C428E, DD 0x220DA8 at 0x1C5AEC), which stays excluded as in base.
    { from: 0x220dac - 0x1000, to: 0x220dac },
  ];
  for (const r of EXCLUDED) if (r.why !== "dead stack") {
    const from = build.id === "dd" && r.dd !== undefined ? r.dd : shift(r.from); // explicit DD address where given
    ranges.push({ from, to: from + (r.to - r.from) });
  }
  return (a) => ranges.some((r) => a >= r.from && a < r.to);
};

// Base data address -> the same datum in another build, for tool-side environment
// extraction (tools/check-runtime.js): a g name, else an explicit run below, else throw.
// DD Watcom heap/file-table run 0x20F9B4..0x210024: +0x8868 [WF] (g: x20f9b4, x20fb40,
// x20fd2a, x20fe00, x20fe1c, x20fe28 all +0x8868; operand alignment of the identical
// heap routines: base 0x1F1455/0x1F3037 [0x20FFF4] = DD 0x1F4435/0x1F60CB [0x21885C],
// 0x1F325F [0x20FFF8] = 0x1F62F3 [0x218860], 0x1F32A8 [0x210004] = 0x1F633C [0x21886C],
// 0x1F32B0 [0x210008] = 0x1F6344 [0x218870], 0x1F32D3 [0x21000C] = 0x1F6367 [0x218874],
// 0x1F32DE [0x210010] = 0x1F6372 [0x218878], 0x1F3040 [0x21001C] = 0x1F60D4 [0x218884]).
const RUNS = { dd: [{ from: 0x20f9b4, to: 0x210024, shift: 0x8868 }] };
export function translate(build, a) {
  if (build.id === "base") return a;
  const n = `x${a.toString(16)}`;
  if (Object.prototype.hasOwnProperty.call(build.g, n)) return build.g[n]; // throws for names the build cannot place
  for (const r of RUNS[build.id] ?? []) if (a >= r.from && a < r.to) return a + r.shift;
  throw new Error(`no ${build.id} address for base 0x${a.toString(16)}`);
}
