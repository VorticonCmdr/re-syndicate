// Lockstep check of the DD network exchange without the oracle's received records: two (or more)
// port machines, one per recorded instance of the same network session (oracle-trace on 8386 and
// 8387), run pass by pass in one process. Each gets only its own recorded local inputs (mouse, keys,
// driver statuses, ticks, test-input pokes); at the exchange 0x1E04F0 every machine receives the
// other machines' order slots as the port computed them (not the oracle's .1dba07 dumps). Only the
// peer-state table [d21a7c8] (2 = me, 1 = live peer, 0 = gone: NetBIOS session state, an environment
// input) still comes from the recorded exchange dumps. Each machine is diffed against its own trace.
//   node tools/replay-lockstep.js <trace-A> <trace-B> [...] [--must-differ]
// --must-differ: control run, the received slots are zeroed; it must not come out exact.
import "./lib/memgz.js";
import { readFile } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { mainImage } from "../src/engine/exe.js";
import { Machine } from "../src/engine/sim/machine.js";
import { passTail, passHeadPre, passHeadPost, context } from "../src/engine/sim/step.js";
import { Disc } from "../src/disc.js";
import { loadAssets } from "../src/engine/assets.js";
import { ignoreFor } from "./lib/exclusions.js";
import { DefaultEnv } from "../src/game/providers.js";
import { BUILDS } from "../src/engine/builds.js";

const argv = process.argv.slice(2);
const control = argv.includes("--must-differ");
const dirs = argv.filter((a) => a !== "--must-differ");
if (dirs.length < 2) throw new Error("usage: replay-lockstep.js <trace-A> <trace-B> [...]");
const build = BUILDS.dd;
const disc = new Disc(new Uint8Array(await readFile("game/CD/Syndicate.bin")));
const exe = mainImage(new Uint8Array(await readFile("game/exe/builds/DATADISK_MAIN.EXE")), build);
const assets = await loadAssets(disc, "DATADISK/DATA", exe);
const DATA = build.data[0], TICK = build.g.x214b08, O = build.order;
const ignore = ignoreFor(build);
const file = (dir, k, kind = "") => `${dir}/pass${String(k).padStart(4, "0")}${kind}.mem`;
const u16At = (bytes, a) => bytes[a - DATA] | (bytes[a + 1 - DATA] << 8);

// One side: its trace, its machine, its own context (contexts hold per-machine hooks).
const sides = [];
for (const dir of dirs) {
  const meta = JSON.parse(await readFile(`${dir}/build.json`, "utf8"));
  if (meta.build !== "dd") throw new Error(`${dir}: not an American Revolt trace`);
  const rows = JSON.parse(await readFile(`${dir}/trace.json`, "utf8"));
  const ctx = context(exe, assets);
  const env = new DefaultEnv();
  ctx.outsideMain = (a) => env.outsideMain(a);
  const first = new Uint8Array(readFileSync(file(dir, 0)));
  sides.push({ dir, rows, ctx, start: u16At(first, build.g.x21813c), exact: 0, differing: 0, lines: [] });
}
// Align on the mission pass counter [0x21813C]: begin where every trace has a dump.
const common = Math.max(...sides.map((s) => s.start));
for (const s of sides) {
  s.k = common - s.start;
  s.m = new Machine(new Uint8Array(readFileSync(file(s.dir, s.k))), { build });
  s.me = s.m.i16(s.m.g.x214b46);
}

for (let pass = 0; ; pass++) {
  const live = sides.filter((s) => s.k + 1 < s.rows.length && existsSync(file(s.dir, s.k + 1)));
  if (live.length < 2) break; // the exchange needs a peer (the others' traces ended: they left)
  // Per side: recorded local inputs of this pass (as tools/replay-pass.js), then the first part.
  for (const s of live) {
    const { rows, k, m } = s;
    s.expected = new Uint8Array(readFileSync(file(s.dir, k + 1)));
    const statuses = [...(rows[k + 1].ailStatus ?? [])], seqs = [...(rows[k + 1].seqStatus ?? [])];
    s.ail = {
      sampleStatus: () => { if (!statuses.length) throw new Error(`no recorded driver status (pass ${k + 1})`); return statuses.shift(); },
      sequenceStatus: () => { if (!seqs.length) throw new Error(`no recorded sequence status (pass ${k + 1})`); return seqs.shift(); },
      setSampleAddress() {}, startSample() {},
    };
    const tickBefore = m.view.getUint32(TICK - DATA, true);
    const tickAfter = new DataView(s.expected.buffer).getUint32(TICK - DATA, true);
    s.ctx.tickAt = (site) => {
      if (site !== 0x1c4513 && site !== 0x1c4560) return undefined;
      const v = new DataView(s.expected.buffer).getUint32(build.g.x21037c - DATA, true);
      if (v < tickBefore || v > tickAfter) throw new Error(`tick read at 0x${site.toString(16)} = ${v} outside [${tickBefore}, ${tickAfter}]`);
      return v;
    };
    m.view.setUint32(TICK - DATA, tickAfter, true);
    s.opts = { loop: rows[k + 1].ebx, prevLoop: rows[k].ebx, ail: s.ail, mouse: rows[k + 1].mouseEvents ?? [], keys: rows[k + 1].keyEvents ?? [] };
    passTail(m, s.ctx, s.opts);
    passHeadPre(m, s.ctx, s.opts);
  }
  // What each machine sends: its own slot as it stands at the exchange.
  const sent = new Map(live.map((s) => [s.me, s.m.bytes.slice(O.stride * s.me + build.g.x214604 - DATA, O.stride * (s.me + 1) + build.g.x214604 - DATA)]));
  for (const s of live) {
    const net = existsSync(file(s.dir, s.k + 1, ".1dba07")) ? new Uint8Array(readFileSync(file(s.dir, s.k + 1, ".1dba07"))) : null;
    s.ctx.netDD = {
      exchange(m) {
        for (const [p, bytes] of sent) if (p !== s.me) m.bytes.set(control ? new Uint8Array(bytes.length) : bytes, build.g.x214604 + O.stride * p - DATA);
        const t = m.dg.d21a7c8 - DATA; // connection state (environment input)
        if (net) m.bytes.set(net.subarray(t, t + 8), t);
      },
      isPeer: (p) => p !== s.me,
      desync(p) { throw new Error(`desync flash for slot ${p} (record +0x13 differs)`); },
    };
  }
  for (const s of live) {
    passHeadPost(s.m, s.ctx, s.opts);
    for (const w of s.rows[s.k + 1].poke ?? []) w.bytes.forEach((v, j) => s.m.setU8(w.address + j, v));
    const poked = new Set((s.rows[s.k + 1].poke ?? []).flatMap((w) => w.bytes.map((_, j) => w.address + j)));
    let n = 0;
    for (let i = 0; i < s.expected.length; i++) {
      const a = DATA + i;
      if (s.m.bytes[i] === s.expected[i] || ignore(a) || poked.has(a)) continue;
      n++;
      if (s.lines.length < 12) s.lines.push(`pass ${s.k}->${s.k + 1}: 0x${a.toString(16)} js ${s.m.bytes[i]} oracle ${s.expected[i]}`);
    }
    if (n) s.differing++; else s.exact++;
    s.k++;
  }
}
let bad = 0;
for (const s of sides) {
  console.log(`${s.dir} (lockstep with ${sides.filter((o) => o !== s).map((o) => o.dir.split("/").pop()).join(", ")}, from mission pass ${common}): ${s.exact + s.differing} passes, ${s.exact} exact, ${s.differing} differing`);
  for (const l of s.lines) console.log("  " + l);
  bad += s.differing;
}
if (control) console.log(bad ? "control: differs as required" : "control: UNEXPECTEDLY exact");
process.exit(control ? (bad ? 0 : 1) : bad ? 1 : 0);
