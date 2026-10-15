// Probe: save / restore the current player's record (0x2124CC + (i16)[0x214B46] * 0x417, money,
// agents, weapons, mods; layout per src/engine/frontend/team.js) and the team boxes
// 0x214AD4..0x214AD7. Test input for unattended mission recordings: each recording aborts
// with ESC, which loses the deployed agents, so record-mission.mjs --roster restores a living
// team before selecting the next country. Only these bytes are written (nothing else).
//   node tools/probes/roster.mjs save|restore <file>
import { readFile, writeFile } from "node:fs/promises";
import { BUILDS } from "../../src/engine/builds.js";
const api = "http://127.0.0.1:8386/api/v1";
const argv = process.argv.slice(2);
const buildAt = argv.indexOf("--build");
const B = BUILDS[buildAt >= 0 ? argv.splice(buildAt, 2)[1] : "base"];
const [mode, file] = argv;
const read = async (a, n) => new Uint8Array(await (await fetch(`${api}/memory/${a}/${n}`)).arrayBuffer());
const write = async (a, bytes) => {
  const r = await fetch(`${api}/memory/${a}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data: Buffer.from(bytes).toString("base64") }) });
  if (!r.ok) throw new Error(`write 0x${a.toString(16)}: ${r.status}`);
};
const player = new DataView((await read(B.g.x214b46, 2)).buffer).getInt16(0, true);
const SIZE = B.player.stride; // base 0x417, DD 0x42D
const rec = B.g.x2124cc + player * SIZE;
if (mode === "save") {
  const out = { player, record: Buffer.from(await read(rec, SIZE)).toString("base64"), boxes: [...(await read(B.g.x214ad4, 4))] };
  await writeFile(file, JSON.stringify(out));
  console.log(`saved player ${player} record 0x${rec.toString(16)}, boxes ${out.boxes}`);
} else if (mode === "restore") {
  const s = JSON.parse(await readFile(file, "utf8"));
  if (s.player !== player) throw new Error(`player ${player}, snapshot has ${s.player}`);
  await write(rec, Buffer.from(s.record, "base64"));
  await write(B.g.x214ad4, s.boxes);
  console.log(`restored player ${player} record and boxes`);
} else throw new Error("usage: roster.mjs save|restore <file>");
