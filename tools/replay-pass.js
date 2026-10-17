// Whole-pass, whole-region conformance: for consecutive sync-point dumps
// (passNNNN.mem from tools/oracle-trace.js), run the full JS step on pass k
// and diff MAIN's whole data region against pass k+1. External inputs come
// from the trace: the loop counter (EBX) and the sound driver's sample status
// per pass. Mouse input is already in the data region at the sync point.
// Excluded: dead stack and interrupt-owned timer state (ledger).
//   node tools/replay-pass.js <trace-dir>... [--image <cd>] [--root SYNDICAT/DATA]
import "./lib/memgz.js"; // gzipped trace snapshots (*.mem.gz)
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { mainImage } from "../src/engine/exe.js";
import { Machine } from "../src/engine/sim/machine.js";
import { step, context } from "../src/engine/sim/step.js";
import { Disc } from "../src/disc.js";
import { loadAssets } from "../src/engine/assets.js";
import { ignoreFor } from "./lib/exclusions.js";
import { DefaultEnv } from "../src/game/providers.js";
import { BUILDS } from "../src/engine/builds.js";
const args = process.argv.slice(2);
const option = (name, fallback) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : fallback;
};
const imagePath = option("--image", "game/CD/Syndicate.bin");
const rootOption = option("--root", null);
// --chain: closed loop. Load the original's state once (pass 0), then feed the
// JS step only its own output plus the recorded external inputs (mouse events,
// driver status, loop counter) and compare with the original at every pass.
const chainAt = args.indexOf("--chain");
const chain = chainAt >= 0 && args.splice(chainAt, 1).length > 0;
// COVERAGE=<file>: record every MAIN.EXE byte the sim reads (jump-table cases taken, tables
// used), per build, and write them as JSON at exit (tools/coverage.js reports it).
if (process.env.COVERAGE) {
  globalThis.__exeCoverage = new Map([["base", new Set()], ["dd", new Set()]]);
  process.on("exit", () => {
    const out = Object.fromEntries([...globalThis.__exeCoverage].map(([k, v]) => [k, [...v].sort((a, b) => a - b)]));
    writeFileSync(process.env.COVERAGE, JSON.stringify(out));
  });
}
const disc = new Disc(new Uint8Array(await readFile(imagePath)));
// Per build (trace dir build.json, written by oracle-trace --build): executable, data root, region.
const EXE = { base: "game/exe/MAIN.EXE", dd: "game/exe/builds/DATADISK_MAIN.EXE" };
const ROOT = { base: "SYNDICAT/DATA", dd: "DATADISK/DATA" };
const contexts = new Map();
async function contextFor(id, traceRoot) {
  const root = rootOption ?? traceRoot ?? ROOT[id];
  const key = `${id} ${root}`;
  if (contexts.has(key)) return contexts.get(key);
  const exe = mainImage(new Uint8Array(await readFile(EXE[id])), BUILDS[id]);
  const c = context(exe, await loadAssets(disc, root, exe));
  // Bytes past MAIN's data objects read by ported code (ai.js objByte), same as the runtime ([PROVEN] ledger, 0x1CA246).
  const env = new DefaultEnv();
  c.outsideMain = (a) => env.outsideMain(a);
  contexts.set(key, c);
  return c;
}
// Exclusions: base-build addresses (tools/lib/exclusions.js), translated per build by ignoreFor.
let bad = 0;
const MAXLINES = Number(process.env.LINES ?? 15);
for (const dir of args) {
  const rows = JSON.parse(await readFile(`${dir}/trace.json`, "utf8"));
  const meta = existsSync(`${dir}/build.json`) ? JSON.parse(await readFile(`${dir}/build.json`, "utf8")) : {};
  const buildId = meta.build ?? "base";
  const build = BUILDS[buildId];
  const ctx = await contextFor(buildId, meta.root); // root: e.g. SB16/SYNDICAT/DATA (oracle-trace --root)
  const ignore = ignoreFor(build);
  const DATA_ADDRESS = build.data[0], LEVEL_ADDRESS = build.level, TICK = build.g.x214b08;
  // Other builds: annotate addresses with the nearest base-build global name at or below them.
  const names = build.id === "base" ? null : Object.keys(build.g).flatMap((n) => { try { return [[build.g[n], n]]; } catch { return []; } }).sort((x, y) => x[0] - y[0]);
  const nameOf = (a) => {
    if (!names) return "";
    let best = null;
    for (const [v, n] of names) { if (v > a) break; best = [v, n]; }
    return best && a - best[0] < 0x40 ? ` (${best[1]}+${a - best[0]})` : "";
  };
  let exact = 0, differing = 0, stopped = 0, steps = 0;
  let carried = null;
  const byAddress = new Map();
  const lines = [];
  const focus = process.env.FOCUS ? Number(process.env.FOCUS) : null;
  for (let k = 0; k + 1 < rows.length; k++) {
    const a = `${dir}/pass${String(k).padStart(4, "0")}.mem`;
    const b = `${dir}/pass${String(k + 1).padStart(4, "0")}.mem`;
    if (!existsSync(a) || !existsSync(b)) continue;
    steps++;
    const machine = chain && carried ? carried : new Machine(new Uint8Array(await readFile(a)), { build });
    carried = machine;
    const expected = new Uint8Array(await readFile(b));
    // Bytes injected by oracle-trace --poke before dump k+1 are test input, not engine output.
    const poked = new Set((rows[k + 1].poke ?? []).flatMap((w) => w.bytes.map((_, j) => w.address + j)));
    const statuses = [...(rows[k + 1].ailStatus ?? [])];
    const seqs = [...(rows[k + 1].seqStatus ?? [])];
    const ail = {
      sampleStatus() {
        if (!statuses.length) throw new Error(`trace has no recorded driver status for pass ${k + 1}`);
        return statuses.shift();
      },
      // Music sequence status read at 0x1EFA5C (0x1C4040 mission-end songs), recorded per pass.
      sequenceStatus() {
        if (!seqs.length) throw new Error(`trace has no recorded sequence status for pass ${k + 1}`);
        return seqs.shift();
      },
      setSampleAddress() {},
      startSample() {},
    };
    // FITTED INPUT (drafts/ai2): the 72 Hz tick counter [0x214B08] is ISR-owned (excluded from
    // the diff) and not recorded at the point of use. It is taken from dump k+1, assuming it
    // advances only during the pacer's real-time wait at the sync point. One observation
    // supports this: m19-ai pass 162->163, where 0x1C44F0 copies it to [0x21037C] = 4524 =
    // [0x214B08] at sync 163 (at sync 162 it was 4518).
    // c18 pass 133->134 refutes "only during the wait": the mission-lost copy at 0x1C4513 read 169
    // while dump k+1 held 170. That in-pass read is recorded by the copy itself ([0x21037C] in
    // dump k+1), accepted only if it lies between the tick values of dumps k and k+1.
    const tickOf = (bytes) => new DataView(bytes.buffer, bytes.byteOffset).getUint32(TICK - DATA_ADDRESS, true);
    const tickBefore = machine.view.getUint32(TICK - DATA_ADDRESS, true);
    const tickAfter = tickOf(expected);
    ctx.tickAt = (site) => {
      // 0x1C4513 mission lost, 0x1C4560 mission won (also the DD network won 0x1C5DF5, same copy)
      if (site !== 0x1c4513 && site !== 0x1c4560) return undefined;
      const v = new DataView(expected.buffer, expected.byteOffset).getUint32(build.g.x21037c - DATA_ADDRESS, true);
      if (v < tickBefore || v > tickAfter) throw new Error(`tick read at 0x${site.toString(16).toUpperCase()} = ${v} outside [${tickBefore}, ${tickAfter}]`);
      return v;
    };
    machine.view.setUint32(TICK - DATA_ADDRESS, tickAfter, true);
    // DD multiplayer: the records received by the exchange 0x1E04F0, from the trace's dump right after
    // it (oracle-trace --points 0x1dba07): every slot but mine is copied (test input from the oracle).
    const netDump = `${dir}/pass${String(k + 1).padStart(4, "0")}.1dba07.mem`;
    if (existsSync(netDump)) {
      const nd = new Uint8Array(readFileSync(netDump));
      ctx.netDD = {
        exchange(m) {
          const O = m.build.order, me = m.i16(m.g.x214b46);
          for (let p = 0; p < 8; p++) if (p !== me) {
            const a = m.g.x214604 + O.stride * p - DATA_ADDRESS;
            machine.bytes.set(nd.subarray(a, a + O.stride), a);
          }
          // the peer-state table the exchange rebuilt from the NCB states (0x1E0CA0)
          const t = m.dg.d21a7c8 - DATA_ADDRESS;
          machine.bytes.set(nd.subarray(t, t + 8), t);
        },
        isPeer: (p) => p !== machine.i16(machine.g.x214b46),
        desync(p) { throw new Error(`desync flash for slot ${p} (record +0x13 differs)`); },
      };
    } else delete ctx.netDD;
    try {
      step(machine, ctx, { loop: rows[k + 1].ebx, prevLoop: rows[k].ebx, ail, mouse: rows[k + 1].mouseEvents ?? [], keys: rows[k + 1].keyEvents ?? [] });
    } catch (error) {
      stopped++;
      if (chain) carried = null;
      lines.unshift(`pass ${k}->${k + 1}: STOPPED ${error.message}`);
      continue;
    }
    // Injected input (oracle-trace --poke) was written into memory after this pass, before dump k+1.
    for (const w of rows[k + 1].poke ?? []) w.bytes.forEach((v, j) => machine.setU8(w.address + j, v));
    let n = 0;
    // Recorded driver reads the JS step did not consume (drafts/ai2): a missing read would not show in memory.
    if (statuses.length || seqs.length) {
      n++;
      if (lines.length < MAXLINES) lines.push(`pass ${k}->${k + 1}: unread recorded inputs (ailStatus ${statuses.length}, seqStatus ${seqs.length})`);
    }
    for (let i = 0; i < expected.length; i++) {
      const address = DATA_ADDRESS + i;
      if (machine.bytes[i] === expected[i] || ignore(address) || poked.has(address)) continue;
      n++;
      const key = address >= LEVEL_ADDRESS ? "level" : `0x${(address & ~0xf).toString(16)}`;
      byAddress.set(key, (byAddress.get(key) ?? 0) + 1);
      if (lines.length < MAXLINES && (focus === null || (address & ~0xf) === focus))
        lines.push(`pass ${k}->${k + 1}: ${address >= LEVEL_ADDRESS ? `level+${address - LEVEL_ADDRESS}` : "global"} 0x${address.toString(16)}${address >= LEVEL_ADDRESS ? "" : nameOf(address)} js ${machine.bytes[i]} oracle ${expected[i]}`);
    }
    if (n) differing++;
    else exact++;
  }
  bad += differing + stopped;
  console.log(`${dir}${chain ? " (closed loop from pass 0)" : ""}: ${steps} passes, ${exact} exact over the whole data region, ${differing} differing, ${stopped} stopped`);
  if (byAddress.size) console.log("  differing bytes by 16-byte line:", Object.fromEntries([...byAddress].sort((x, y) => y[1] - x[1]).slice(0, 20)));
  for (const line of lines) console.log("  " + line);
}
process.exit(bad ? 1 : 0);
