// Gzip every trace snapshot (`*.mem` -> `*.mem.gz`, lossless; tools/lib/memgz.js reads them back
// transparently). Each file is verified (gunzip == original) before the original is removed.
//   node tools/compress-traces.js [dir ...]   (default: game/traces/*)
import { readdirSync, readFileSync, writeFileSync, unlinkSync, statSync } from "node:fs";
import { gzipSync, gunzipSync } from "node:zlib";
import { join } from "node:path";
const dirs = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync("game/traces").map((d) => join("game/traces", d)).filter((d) => statSync(d).isDirectory());
let before = 0, after = 0, files = 0;
for (const dir of dirs) {
  for (const name of readdirSync(dir)) {
    if (!/\.(mem|bin)$/.test(name)) continue; // snapshots and level-block dumps
    const p = join(dir, name), raw = readFileSync(p), z = gzipSync(raw, { level: 9 });
    if (Buffer.compare(gunzipSync(z), raw) !== 0) throw new Error(`verify failed: ${p}`);
    writeFileSync(`${p}.gz`, z);
    unlinkSync(p);
    before += raw.length; after += z.length; files++;
  }
}
console.log(`${files} snapshots: ${(before / 2 ** 20).toFixed(0)} MB -> ${(after / 2 ** 20).toFixed(0)} MB`);
