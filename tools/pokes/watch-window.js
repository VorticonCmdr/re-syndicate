// oracle-trace --poke module: test-coverage aid for ped script commands that follow a state-40 watch
// (0x1E7DF0 scans a 5x6-cell window at +0x2E/+0x30, height +0x32, for an agent). At the first pass ped
// WATCH_PED (default 8, mission 1's target) gets its window moved to cell WINDOW (default 89,38, where
// the agents start in mission 1), a declared test input; the scan, the script (enter the car, drive, then
// command 7 "mission lost", 0x1E60DF) and the mission end run organically.
const ped = Number(process.env.WATCH_PED ?? 8), [wx, wy] = (process.env.WINDOW ?? "89,38").split(",").map(Number);
let done = false;
export default function (pass, d, { build } = {}) {
  if (done) return null;
  done = true;
  const p = 0x220140 + 0x5c * ped; // base build ped records ([WF] MAIN, PED_SIZE 0x5C)
  if (build && build.id !== "base") throw new Error("watch-window.js: base build addresses only");
  return [{ address: p + 0x2e, bytes: [wx & 0xff, wx >> 8], why: `test input: ped ${ped} watch window x -> ${wx}` },
    { address: p + 0x30, bytes: [wy & 0xff, wy >> 8], why: `test input: ped ${ped} watch window y -> ${wy}` }];
}
