import test from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { Level, LEVEL_SIZE, RNG, WIND_DIRECTION, WIND_STRENGTH, WIND_DX, WIND_DY } from "../src/engine/sim/level.js";
import { random } from "../src/engine/sim/rng.js";
import { updateWind } from "../src/engine/sim/wind.js";
const blank = () => new Level(new Uint8Array(LEVEL_SIZE));
test("RNG is the 16-bit LCG from MAIN 0x1C4E50", () => {
  const level = blank();
  level.setU16(RNG, 61371);
  random(level, 1);
  random(level, 1);
  assert.equal(level.u16(RNG), 61081); // two steps, observed live
  level.setU16(RNG, 65535);
  assert.equal(random(level, 1000), ((65535 * 9377 + 9439) % 65536) % 1000);
  assert.throws(() => random(level, 0), RangeError);
});
test("wind drifts by random(9) - 2 and scales signed table entries", () => {
  const level = blank();
  level.setU16(RNG, 0); // next state 9439, 9439 % 9 = 7, so direction += 5
  level.setU8(WIND_DIRECTION, 254);
  level.setU8(WIND_STRENGTH, 128);
  const x = new Int16Array(256), y = new Int16Array(256);
  x[3] = -300;
  y[3] = 301;
  updateWind(level, { x, y });
  assert.equal(level.u8(WIND_DIRECTION), 3); // wraps as a byte
  assert.equal(level.view.getInt16(WIND_DX, true), -150);
  assert.equal(level.view.getInt16(WIND_DY, true), 150); // arithmetic shift floors
});
test("simulation code stays integer-only and deterministic", async () => {
  const names = [];
  for (const sub of ["sim/", "render/", "frontend/"]) {
    const dir = new URL(`../src/engine/${sub}`, import.meta.url);
    for (const name of await readdir(dir, { recursive: true })) if (name.endsWith(".js")) names.push(new URL(name, dir));
  }
  assert.ok(names.length > 5);
  for (const name of names) {
    const source = (await readFile(name, "utf8")).replace(/\/\/.*$/gm, "");
    assert.doesNotMatch(source, /Math\.random|Date\.now|performance\.now/, String(name));
    assert.doesNotMatch(source, /oracles\/x86|x86\.js/, String(name)); // no original machine code at runtime
    assert.doesNotMatch(source, /\b\d+\.\d+\b|Math\.(sin|cos|sqrt|pow|round|floor|ceil)\b/, String(name));
  }
});
