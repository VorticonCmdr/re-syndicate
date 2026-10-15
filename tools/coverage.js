// Jump-table coverage of the recorded traces: which cases of each code-object dispatch table
// the replays took, per build, and which they never took (ported or not, those paths are not
// verified by any trace).
//   COVERAGE=/tmp/cov.json npm run test:pass   (or replay-pass.js on chosen traces)
//   node tools/coverage.js /tmp/cov.json
import { readFileSync } from "node:fs";
import { mainImage } from "../src/engine/exe.js";
import { BUILDS } from "../src/engine/builds.js";
const cov = JSON.parse(readFileSync(process.argv[2], "utf8"));
const EXE = { base: "game/exe/MAIN.EXE", dd: "game/exe/builds/DATADISK_MAIN.EXE" };
const tables = JSON.parse(readFileSync("tools/data/dd-code-map.json", "utf8")).tables;
for (const id of ["base", "dd"]) {
  const seen = new Set(cov[id] ?? []);
  if (!seen.size) continue;
  const exe = mainImage(new Uint8Array(readFileSync(EXE[id])), BUILDS[id]);
  console.log(`== ${id}`);
  for (const [t, e] of Object.entries(tables)) {
    if (e.kind !== "jump") continue;
    const base = parseInt(t, 16);
    const n = id === "dd" ? (e.ddCount ?? e.count) : e.count;
    const byLabel = new Map();
    for (let i = 0; i < n; i++) {
      const label = (exe.u16(base + 4 * i) | (exe.u16(base + 4 * i + 2) << 16)) >>> 0;
      const r = byLabel.get(label) ?? { idx: [], taken: false };
      r.idx.push(i);
      if (seen.has(base + 4 * i)) r.taken = true;
      byLabel.set(label, r);
    }
    const missing = [...byLabel].filter(([, r]) => !r.taken);
    const taken = byLabel.size - missing.length;
    // Tables decoded in full up front (peds.js decodeJumpTables, the blitter decoder) read every
    // entry regardless of the path taken: their coverage cannot be measured this way.
    if (/decodeJumpTables|peds\.js:1[01][0-9]|blit\.js/.test(`${e.jsRefs?.[0] ?? ""}`)) { console.log(`${t} (${e.jsRefs?.[0] ?? ""}): decoded eagerly, coverage not measurable here`); continue; }
    console.log(`${t} (${e.jsRefs?.[0] ?? ""}): ${taken}/${byLabel.size} case labels taken; never: ${missing.map(([l, r]) => `0x${l.toString(16)}[${r.idx.join(",")}]`).join(" ")}`);
  }
}
