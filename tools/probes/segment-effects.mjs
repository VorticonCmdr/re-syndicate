// Probe (evidence script, see docs/evidence/ledger.md): which mission-loop
// calls change MAIN's data region. Needs a trace recorded with
// tools/oracle-trace.js --points <all call/return points of 0x1C4210>.
//   node tools/probes/segment-effects.mjs game/traces/seg-click
import { readFile, readdir } from "node:fs/promises";
const dir = process.argv[2];
// Execution order of the dump points inside one pass (after the pacer returns).
const order = [
  [0x1c4293, "pacer 0x1CC840 returned"], [0x1c429b, "0x1C4610"], [0x1c42a0, "0x203D1C"], [0x1c42a5, "0x1CF310"],
  [0x1c42aa, "0x1D12F0"], [0x1c42d5, "0x1D2430 #1 (+0x200166 if EBX==2)"], [0x1c42ef, "0x1D2430 #2"], [0x1c42f7, "0x1D1F40"],
  [0x1c42fc, "0x1D1480"], [0x1c4301, "0x1E1110"], [0x1c4306, "0x1C5ED0"], [0x1c4255, "(loop top)"],
  [0x1c425a, "0x1E08B0"], [0x1c426a, "(between)"], [0x1c426f, "0x1D9590"], [0x1c4274, "0x1C9B40"],
  [0x1c4279, "world 0x1DD280"], [0x1c427e, "0x1DBDE0"], [0x1c4288, "0x1EC920 (EBX>2)"], [0x1c428d, "0x1C4040"],
];
const ignore = (a) => (a >= 0x217db8 - 0x1000 && a < 0x217db8) || (a >= 0x20fc20 && a < 0x20fd2a) ||
  (a >= 0x214b08 && a < 0x214b0c) || a === 0x214b80 || a === 0x214b64;
const files = await readdir(dir);
const totals = new Map();
const addrs = new Map();
for (let pass = 1; pass < 100; pass++) {
  const tag = `pass${String(pass).padStart(4, "0")}`;
  const present = order.filter(([a]) => files.includes(`${tag}.${a.toString(16)}.mem`));
  if (present.length < 2) continue;
  let prev = await readFile(`${dir}/${tag}.${present[0][0].toString(16)}.mem`);
  for (const [a, name] of present.slice(1)) {
    const cur = await readFile(`${dir}/${tag}.${a.toString(16)}.mem`);
    let n = 0;
    for (let i = 0; i < cur.length; i++)
      if (cur[i] !== prev[i] && !ignore(0x204030 + i)) {
        n++;
        const set = addrs.get(name) ?? new Set();
        set.add(0x204030 + i);
        addrs.set(name, set);
      }
    totals.set(name, (totals.get(name) ?? 0) + n);
    prev = cur;
  }
}
for (const [, name] of order.slice(1)) {
  if (!totals.has(name)) continue;
  const set = [...(addrs.get(name) ?? [])].sort((x, y) => x - y);
  const inLevel = set.filter((a) => a >= 0x218138).length;
  console.log(`${name.padEnd(36)} bytes changed: ${String(totals.get(name)).padStart(6)}  distinct addrs ${set.length} (level ${inLevel}, globals ${set.length - inLevel})${set.length && set.length - inLevel ? "  e.g. " + set.filter((a) => a < 0x218138).slice(0, 6).map((a) => a.toString(16)).join(",") : ""}`);
}
