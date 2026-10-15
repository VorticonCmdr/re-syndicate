import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { base, dd, buildOf } from "../src/engine/builds.js";
import { sha256Hex } from "../src/engine/sha256.js";
import { Machine, machineFromLevel } from "../src/engine/sim/machine.js";
import { LEVEL_SIZE } from "../src/engine/sim/level.js";

// MAIN globals are addressed through the per-build table (machine.g.x214b08),
// never as raw literals. Files listed here still hold raw data-region literals
// in code and are not converted yet; remove a file once it is clean.
const NOT_CONVERTED = new Set([]);
const SCANNED = ["engine/sim/", "engine/frontend/", "engine/render/", "game/"];
const EXTRA = ["engine/exe.js"];
const LO = base.data[0], HI = base.data[1];

// Code with comments removed and string/template text blanked (template
// ${...} expressions are kept). Regex literals are recognised after an
// operator or keyword, which is enough for this code base.
function codeOnly(src) {
  let out = "";
  const stack = []; // template nesting: brace depth per open template
  let i = 0, prev = "";
  const regexStart = () => /^$|[(,=:[!&|?{};+\-*%<>~^]$|\b(return|typeof|case|in|of)$/.test(prev);
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") i++; continue; }
    if (c === "/" && n === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? src.length : e + 2; out += " "; continue; }
    if (c === '"' || c === "'") {
      i++;
      while (i < src.length && src[i] !== c) i += src[i] === "\\" ? 2 : 1;
      i++; out += '""'; prev = '"'; continue;
    }
    if (c === "`" || (c === "}" && stack.length && stack[stack.length - 1] === 0)) {
      if (c === "}") stack.pop();
      i++;
      while (i < src.length && src[i] !== "`" && !(src[i] === "$" && src[i + 1] === "{")) i += src[i] === "\\" ? 2 : 1;
      if (src[i] === "`") { i++; out += '""'; prev = '"'; } else { i += 2; stack.push(0); out += "("; prev = "("; }
      continue;
    }
    if (c === "/" && regexStart()) {
      i++;
      let cls = false;
      while (i < src.length && (cls || src[i] !== "/")) { if (src[i] === "\\") i++; else if (src[i] === "[") cls = true; else if (src[i] === "]") cls = false; i++; }
      i++;
      while (/[a-z]/.test(src[i] ?? "")) i++;
      out += "/r/"; prev = "/"; continue;
    }
    if (stack.length && c === "{") stack[stack.length - 1]++;
    if (stack.length && c === "}") stack[stack.length - 1]--;
    out += c;
    if (!/\s/.test(c)) prev = (/\w/.test(c) ? (/\w$/.test(prev) ? prev : "") + c : c);
    i++;
  }
  return out;
}

async function sources() {
  const root = new URL("../src/", import.meta.url);
  const files = [...EXTRA];
  for (const dir of SCANNED)
    for (const name of await readdir(new URL(dir, root), { recursive: true })) if (name.endsWith(".js")) files.push(dir + name);
  return Promise.all(files.map(async (f) => [f, await readFile(new URL(f, root), "utf8")]));
}
const rawLiterals = (code) =>
  [...codeOnly(code).matchAll(/\b0x([0-9a-fA-F]{6})\b/g)].map((m) => parseInt(m[1], 16)).filter((v) => v >= LO && v <= HI);

test("code-only scanner strips comments, strings and regex literals", () => {
  const src = "a(0x214b08); // 0x214b09\n/* 0x214b0a */ const s = \"0x214b0b\", t = `x ${m.u8(0x214b0c)} 0x214b0d`; const r = /0x214b0e/g;";
  assert.deepEqual(rawLiterals(src), [0x214b08, 0x214b0c]);
});

test("simulation globals go through the build table (no raw MAIN data literals)", async () => {
  const offenders = [];
  for (const [file, code] of await sources()) {
    const found = rawLiterals(code);
    if (NOT_CONVERTED.has(file)) assert.ok(found.length > 0, `${file} is clean now: remove it from NOT_CONVERTED`);
    else if (found.length) offenders.push(`${file}: ${found.length} (${[...new Set(found)].slice(0, 5).map((v) => "0x" + v.toString(16)).join(" ")} ...)`);
  }
  assert.deepEqual(offenders, []);
});

test("every g.x name used under src/ exists in the base table, which is the identity", async () => {
  const used = new Set();
  for (const [, code] of await sources()) for (const m of code.matchAll(/\bg\.x([0-9a-f]{6})\b/g)) used.add(`x${m[1]}`);
  for (const name of used) assert.ok(Object.hasOwn(base.g, name), `${name} missing from builds.js (run node tools/gen-builds.js)`);
  for (const [name, value] of Object.entries(base.g)) assert.equal(value, parseInt(name.slice(1), 16), name);
});

test("the DD table covers the same names; level-range names shift by +0x9880, unknowns throw", () => {
  assert.deepEqual(Object.getOwnPropertyNames(dd.g).sort(), Object.keys(base.g).sort());
  for (const name of Object.keys(base.g)) {
    const a = base.g[name];
    const d = Object.getOwnPropertyDescriptor(dd.g, name);
    if (a >= 0x218030) assert.equal(d.value, a + 0x9880, name);
    if (d.get) assert.throws(() => dd.g[name], new RegExp(`UNKNOWN_DD_ADDR ${name}`));
    else assert.ok(d.value >= dd.data[0] && d.value <= dd.data[1], name);
  }
  assert.equal(dd.level, base.level + 0x9880);
});

test("builds are identified by SHA-256", () => {
  assert.equal(sha256Hex(new TextEncoder().encode("abc")), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  assert.equal(sha256Hex(new Uint8Array(0)), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  assert.throws(() => buildOf(new Uint8Array(16)), /unknown MAIN.EXE build/);
});

test("Machine and Level take their region, level address and table from the build", () => {
  const m = new Machine(new Uint8Array(base.data[1] - base.data[0]));
  assert.equal(m.g, base.g);
  assert.equal(m.level.address, 0x218138);
  m.setU8(m.level.address, 7);
  assert.throws(() => m.u8(undefined), /outside MAIN data/);
  assert.equal(m.level.u8(0), 7);
  const d = new Machine(new Uint8Array(dd.data[1] - dd.data[0]), { build: dd });
  assert.equal(d.level.address, 0x2219b8);
  d.setU8(d.g.x218030 + 0x108, 9);
  assert.equal(d.level.u8(0), 9);
  assert.throws(() => new Machine(new Uint8Array(dd.data[1] - dd.data[0])), /Machine state must be 198194 bytes/);
  const l = machineFromLevel(new Uint8Array(LEVEL_SIZE).fill(1), dd);
  assert.equal(l.u8(dd.level), 1);
  assert.throws(() => l.u8(dd.data[0]), /not recorded/);
});
