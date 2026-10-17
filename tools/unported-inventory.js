// Inventory of the `new Unported(...)` sites in src/: each is classified by what stops there, so the
// count says how much original logic is still missing (category "logic") rather than how many guards exist.
//   node tools/unported-inventory.js [--list category]
// Categories (first match wins, on the site's source line):
//   env        an environment input (heap/DPMI results, recorded values, files) was not supplied
//   wait       a busy wait the live runtime retries on the next tick; a recording without the event stops
//   fault      the original faults, hangs or reads undefined/stale state there (#DE, endless loop, caller's
//              register, memory past the data region): no defined behaviour to port
//   switch     default case of a jump table; `npm run test:jumps` checks that every in-range entry of every
//              table the sim reads (both builds) has a handler, so only an out-of-range index reaches it
//   guard      dispatcher / call-order assertions (a state the caller never passes, locals not set up)
//   base-net   base-build multiplayer (unreachable: the base build needs NetBIOS over a real LAN)
//   wrapper    re-throws another site's Unported with context
//   logic      original code that is reachable and not transcribed
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const RULES = [
  ["wrapper", /new Unported\((e\.address|site|a|address|e\.address, e\.message)\b|unported path at MAIN/],
  ["base-net", /network game persistence"|network path, build|seed\/turn overlay|multiplayer exit text|multiplayer map screen \(DD only\)|network palette name|0x1d9741|multi-player mission start/],
  ["wait", /no (key )?event|no release|spins until|no event or timeout|not supplied \(no transport|no transport|not received|free-running|without a click|desync/],
  ["env", /not supplied|environment input|needs ctx|ctx\.files|recorded skip frame|titleSkipFrame|title-phase|latch already set|title events do not stop|malloc result|keyboard ISR events are not modelled|malloc failure|allocation failed|flag-1|DPMI|'\*' record|already loaded|already allocated|already held|level mode|\/\? help|invalid option|0x214B72 path|unpack error|DOS-memory \(flag 1\)|title skip frame/],
  ["fault", /divide by zero|#DE|faults|loops forever|never terminates|does not terminate|stale|undefined|caller's|not set in this function|past MAIN|overruns|far past|read past|overlaps|odd count|upper half|writes past|FRA\[|`sound \$|HBLK read|not reachable in steps|TAB in a research/],
  ["switch", /jump target|table target|class table|handler|table"|0x1C78A0 object state|0x1C68B0 object state|type-5 state|0x1D0D40 state|jump table 0x1D9950|0x1D9920 state|expected 1/],
  ["guard", /state \$\{|locals missing|use screens\.js|only the main menu|atomic main-menu|returned \$\{|without a transition|exit of \$|after re-entry|after a mission|front-end entry|"quit"|F10 held|function-key menu|load\/save names|verdict|\$\{id\}: \$\{r\.what\}|click outside the rows|outside-level access|outside value|address for MAIN|return 4 -> state 7|mission load 0x1D92E0/],
];
const files = [];
const walk = (d) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith(".js")) files.push(p); } };
walk("src");
const sites = [];
for (const f of files) readFileSync(f, "utf8").split("\n").forEach((line, i) => {
  if (!line.includes("new Unported(")) return;
  const cat = RULES.find(([, re]) => re.test(line))?.[0] ?? "logic";
  sites.push({ at: `${f}:${i + 1}`, cat, line: line.trim() });
});
const by = {};
for (const s of sites) (by[s.cat] ??= []).push(s);
const list = process.argv.includes("--list") ? process.argv[process.argv.indexOf("--list") + 1] : null;
console.log(`${sites.length} Unported sites: ${Object.entries(by).map(([k, v]) => `${k} ${v.length}`).join(", ")}`);
for (const s of by[list ?? "logic"] ?? []) console.log(`  ${s.at}  ${s.line.slice(0, 160)}`);
process.exitCode = 0;
