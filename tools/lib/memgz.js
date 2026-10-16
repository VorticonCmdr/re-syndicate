// Trace snapshots may be stored gzipped (`*.mem.gz`, `tools/compress-traces.js`): reading, testing or
// listing a `*.mem` path falls back to the `.gz` file, so every tool keeps using plain `.mem` names.
// Loaded for all npm scripts through .npmrc (node-options) and imported by the main replay tools.
import fs from "node:fs";
import { gunzipSync } from "node:zlib";
import { syncBuiltinESMExports } from "node:module";
if (!globalThis.__memgz) {
  globalThis.__memgz = true;
  const isMem = (p) => typeof p === "string" && /\.(mem|bin)$/.test(p); // snapshots and level-block dumps
  const { readFileSync, existsSync, readdirSync, statSync } = fs;
  const { readFile, readdir, stat } = fs.promises;
  const gz = (p) => isMem(p) && !existsSync(p) && existsSync(`${p}.gz`);
  const unz = (names) => (Array.isArray(names) ? names.map((n) => (typeof n === "string" && /\.(mem|bin)\.gz$/.test(n) ? n.slice(0, -3) : n)) : names);
  fs.readFileSync = function (p, ...rest) { return gz(p) ? gunzipSync(readFileSync(`${p}.gz`)) : readFileSync.call(fs, p, ...rest); };
  fs.existsSync = function (p) { return existsSync(p) || (isMem(p) && existsSync(`${p}.gz`)); };
  fs.statSync = function (p, ...rest) { return gz(p) ? statSync(`${p}.gz`, ...rest) : statSync.call(fs, p, ...rest); };
  fs.readdirSync = function (p, o) { const r = readdirSync.call(fs, p, o); return o?.withFileTypes ? r : unz(r); };
  fs.promises.readFile = async function (p, ...rest) { return gz(p) ? gunzipSync(await readFile(`${p}.gz`)) : readFile.call(fs.promises, p, ...rest); };
  fs.promises.stat = async function (p, ...rest) { return gz(p) ? stat(`${p}.gz`, ...rest) : stat.call(fs.promises, p, ...rest); };
  fs.promises.readdir = async function (p, o) { const r = await readdir.call(fs.promises, p, o); return o?.withFileTypes ? r : unz(r); };
  syncBuiltinESMExports(); // named imports ({ readFileSync } from "node:fs") see the patched functions
}
