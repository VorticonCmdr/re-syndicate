// Find where DOS/4GW loaded an LE executable in a running dosbox-automation
// instance, and prove it: locate object 1 by a fixup-free signature, derive
// every other object's base from the fixup sites that reference it, then
// compare each object with the file relocated to those bases.
//   node tools/le-bases.js game/exe/MAIN.EXE [http://127.0.0.1:8386]
import { readFile } from "node:fs/promises";
import { le, flatten } from "../src/decoders/le.js";
const [input, api = "http://127.0.0.1:8386"] = process.argv.slice(2);
if (!input) {
  console.error("Usage: node tools/le-bases.js <exe> [api-base-url]");
  process.exit(2);
}
const exe = new Uint8Array(await readFile(input));
const image = le(exe);
const linked = flatten(exe);
const hex = (n) => `0x${n.toString(16).toUpperCase()}`;
async function live(address, length) {
  const response = await fetch(`${api}/api/v1/memory/${address}/${length}`);
  if (!response.ok) throw new Error(`Memory read failed: ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}
// Every fixup source byte, so signatures and comparisons can skip them.
const sites = [];
const touched = new Set();
image.objects.forEach((o) => {
  for (let i = 0; i < o.pages; i++)
    for (const f of image.fixups(o.firstPage - 1 + i)) {
      const at = o.base + i * image.pageSize + f.offset;
      sites.push({ at, ...f });
      for (let k = 0; k < 4; k++) touched.add(at + k);
    }
});
const code = image.objects[0];
const at = (address) => linked.memory.subarray(address - linked.low);
let signature;
for (let a = code.base + 0x2000; a < code.base + code.size - 64 && !signature; a += 4) {
  let clean = true;
  for (let k = 0; k < 32 && clean; k++) clean = !touched.has(a + k);
  const bytes = at(a).subarray(0, 32);
  if (clean && new Set(bytes).size >= 14) signature = { address: a, bytes };
}
// Scan guest memory (16 MB) in 1 MB windows overlapping by the signature size.
const matches = [];
for (let start = 0; start < 0x1000000; start += 0x100000) {
  const window = await live(start, Math.min(0x100000 + 32, 0x1000000 - start));
  for (let i = window.indexOf(signature.bytes[0]); i >= 0; i = window.indexOf(signature.bytes[0], i + 1))
    if (i < 0x100000 && signature.bytes.every((b, k) => window[i + k] === b)) matches.push(start + i);
}
if (matches.length !== 1)
  throw new Error(`Signature at ${hex(signature.address)} matched ${matches.length} times`);
const bases = { 1: code.base + matches[0] - signature.address };
const codeLive = await live(bases[1], code.size);
// Each 32-bit offset fixup in object 1 stores destinationBase + target.
for (const o of image.objects.slice(1)) {
  const votes = new Map();
  for (const s of sites)
    if (s.type === 0x07 && s.object === o.number && image.objects[0].base <= s.at && s.at < code.base + code.size) {
      const p = s.at - code.base;
      if (p < 0 || p + 4 > codeLive.length) continue;
      const base = new DataView(codeLive.buffer).getUint32(p, true) - s.target;
      votes.set(base, (votes.get(base) ?? 0) + 1);
    }
  const ranked = [...votes].sort((a, b) => b[1] - a[1]);
  if (!ranked.length) throw new Error(`No fixups in object 1 reference object ${o.number}`);
  bases[o.number] = ranked[0][0];
  console.log(`object ${o.number}: ${hex(ranked[0][0])} (${ranked[0][1]} of ${[...votes.values()].reduce((a, b) => a + b, 0)} sites agree)`);
}
const moved = flatten(exe, bases);
const differences = {};
for (const o of moved.objects) {
  const length = Math.min(o.size, o.pages * image.pageSize);
  if (!length) continue;
  const bytes = o.number === 1 ? codeLive : await live(o.base, length);
  let count = 0;
  for (let i = 0; i < length; i++) if (bytes[i] !== moved.memory[o.base - moved.low + i]) count++;
  differences[o.number] = `${count} of ${length} bytes differ`;
}
console.log(`object 1: ${hex(bases[1])} (signature ${hex(signature.address)})`);
console.log("verification:", differences);
console.log(
  `flatten: node tools/le-flatten.js ${input} <out> ${Object.entries(bases).map(([n, b]) => `${n}=${hex(b)}`).join(" ")}`,
);
