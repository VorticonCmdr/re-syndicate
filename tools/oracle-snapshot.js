// Save or restore MAIN's data objects (2 and 4, linear 0x204030..0x234662,
// which include the level block and the stack) while parked at the mission
// pass sync point 0x1C428E. Restoring at the same sync point is only valid if
// the call chain and register-held state match; verify with oracle-trace.
//   node tools/oracle-snapshot.js save game/traces/start.snap
//   node tools/oracle-snapshot.js restore game/traces/start.snap
//   --site 0x1dbe8e: park point other than the mission pass (e.g. the world-map frame,
//   used by record-mission.mjs to restore a living team between recordings)
import { readFile, writeFile } from "node:fs/promises";
const argv = process.argv.slice(2);
const siteAt = argv.indexOf("--site");
const SITE = siteAt >= 0 ? Number(argv.splice(siteAt, 2)[1]) : 0x1c428e;
const [mode, file, api = "http://127.0.0.1:8386"] = argv;
const LO = 0x204030;
const HI = 0x234662;
if (!["save", "restore"].includes(mode) || !file) {
  console.error("Usage: node tools/oracle-snapshot.js save|restore <file>");
  process.exit(2);
}
const status = await (await fetch(`${api}/api/v1/debug/status`)).json();
if (!status.debugging || status.stop?.linear_eip !== SITE)
  throw new Error(`Emulator must be paused at 0x${SITE.toString(16)} (is ${status.stop?.linear_eip?.toString(16)})`);
const registers = status.stop.registers;
if (mode === "save") {
  const data = new Uint8Array(await (await fetch(`${api}/api/v1/memory/${LO}/${HI - LO}`)).arrayBuffer());
  const header = Buffer.from(JSON.stringify({ lo: LO, hi: HI, registers }) + "\n");
  await writeFile(file, Buffer.concat([header, data]));
  console.log(`saved ${data.length} bytes, esp=0x${registers.esp.toString(16)} ebx=${registers.ebx}`);
} else {
  const raw = await readFile(file);
  const newline = raw.indexOf(10);
  const meta = JSON.parse(raw.subarray(0, newline).toString());
  const data = raw.subarray(newline + 1);
  if (meta.registers.esp !== registers.esp)
    throw new Error(`ESP differs (saved 0x${meta.registers.esp.toString(16)}, now 0x${registers.esp.toString(16)}): not the same call chain`);
  // Callee-preserved registers live across the mission loop (EBX = loop
  // counter, EBP = 0x3F0 argument, ESI/EDI): restore them with the data.
  for (const r of ["ebx", "ebp", "esi", "edi"])
    if (meta.registers[r] !== registers[r]) {
      const res = await fetch(`${api}/api/v1/cpu/register`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ register: r, value: meta.registers[r] }),
      });
      if (!res.ok) throw new Error(`Register ${r} restore failed: ${res.status}`);
      console.log(`restored ${r} = 0x${meta.registers[r].toString(16)}`);
    }
  const response = await fetch(`${api}/api/v1/memory/${meta.lo}`, {
    method: "PUT",
    headers: { "Content-Type": "application/octet-stream" },
    body: data,
  });
  if (!response.ok) throw new Error(`Restore failed: ${response.status} ${await response.text()}`);
  console.log(`restored ${data.length} bytes`);
}
