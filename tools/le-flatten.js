// Flatten an LE executable into one fixed-up raw image for Ghidra import
// ("x86:LE:32:default" at the printed base). Optional object bases relocate
// the image so static addresses equal live linear addresses:
//   node tools/le-flatten.js game/exe/MAIN.EXE out.bin [1=0x... 2=0x...]
import { readFile, writeFile } from "node:fs/promises";
import { flatten } from "../src/decoders/le.js";
const [input, output, ...overrides] = process.argv.slice(2);
if (!input || !output) {
  console.error("Usage: node tools/le-flatten.js <exe> <out.bin> [object=base ...]");
  process.exit(2);
}
const bases = Object.fromEntries(
  overrides.map((pair) => pair.split("=").map((value) => Number(value))),
);
const result = flatten(new Uint8Array(await readFile(input)), bases);
await writeFile(output, result.memory);
await writeFile(
  `${output}.json`,
  JSON.stringify(
    {
      input,
      base: result.low,
      entry: result.entry,
      objects: result.objects,
      selectorFixups: result.selectors.length,
    },
    null,
    2,
  ),
);
const hex = (n) => `0x${n.toString(16)}`;
console.log(`base ${hex(result.low)}, ${result.memory.length} bytes, entry ${hex(result.entry)}`);
for (const o of result.objects)
  console.log(`object ${o.number}: ${hex(o.base)} size ${hex(o.size)} flags ${hex(o.flags)}`);
console.log(`${result.selectors.length} selector fixups left unresolved`);
