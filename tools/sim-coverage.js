// Which ported code has no replay against the original ever executed? Merges Node's raw V8 block
// coverage (NODE_V8_COVERAGE=<dir> while running the oracle-replay suites) over all processes and
// reports, per file under the given prefix, the code lines whose every character has count 0.
//   NODE_V8_COVERAGE=/tmp/cov npm run test:pass   (and the other replay suites)
//   node tools/sim-coverage.js /tmp/cov [--prefix src/engine/sim] [--cases] [--file peds.js]
// --cases lists only unexecuted `case` labels (handlers that exist but were never replayed).
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { relative } from "node:path";
const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const dir = args[0], prefix = opt("--prefix", "src/engine/sim"), onlyCases = args.includes("--cases"), onlyFile = opt("--file", null);
const hit = new Map(); // file -> Uint8Array (1 = executed at least once in some process)
for (const n of readdirSync(dir).filter((f) => f.endsWith(".json"))) {
  for (const s of JSON.parse(readFileSync(`${dir}/${n}`, "utf8")).result) {
    if (!s.url.startsWith("file://")) continue;
    const file = relative(process.cwd(), fileURLToPath(s.url));
    if (!file.startsWith(prefix)) continue;
    const len = readFileSync(file, "utf8").length;
    const counts = new Int32Array(len).fill(-1);
    for (const f of s.functions) for (const r of f.ranges) counts.fill(r.count, r.startOffset, Math.min(r.endOffset, len)); // nested ranges come after their parents
    let h = hit.get(file);
    if (!h) hit.set(file, (h = new Uint8Array(len)));
    for (let i = 0; i < len; i++) if (counts[i] > 0) h[i] = 1;
  }
}
let total = 0, dead = 0;
for (const [file, h] of [...hit].sort()) {
  if (onlyFile && !file.endsWith(onlyFile)) continue;
  const text = readFileSync(file, "utf8");
  let off = 0, fileCode = 0, fileDead = 0;
  const out = [];
  text.split("\n").forEach((line, i) => {
    const code = line.replace(/\/\/.*$/, "");
    const start = off;
    off += line.length + 1;
    if (!code.trim() || /^\s*[})\]]*[;,]?\s*$/.test(code) || /^\s*(import|export \{)/.test(code)) return;
    fileCode++;
    let any = false;
    for (let k = 0; k < code.length; k++) if (code[k] !== " " && h[start + k]) { any = true; break; }
    if (any) return;
    fileDead++;
    if (!onlyCases || /^\s*(case |default:)/.test(code)) out.push(`  ${file}:${i + 1}  ${line.trim().slice(0, 150)}`);
  });
  total += fileCode; dead += fileDead;
  console.log(`${file}: ${fileCode - fileDead}/${fileCode} code lines executed by a replay`);
  if (onlyCases || onlyFile) for (const l of out) console.log(l);
}
console.log(`total: ${total - dead}/${total} code lines under ${prefix} executed by the replay suites`);
