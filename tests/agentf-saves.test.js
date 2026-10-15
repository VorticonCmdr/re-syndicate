// [WF] save files (base 0x1EC380/0x1EC450/0x1EC570, DD 0x1EF270/0x1EF390/0x1EF4E0) and the
// debrief's recovered-weapon submission (base 0x1CD1C9, DD 0x1CE848): synthetic machines, no game files.
import test from "node:test";
import assert from "node:assert/strict";
import { Machine } from "../src/engine/sim/machine.js";
import { base, dd } from "../src/engine/builds.js";
import { load1EC380, save1EC450, slotName1EC570, memorySaves, SAVE_SIZE, saveRanges, savePath } from "../src/engine/frontend/menus.js";
import { DD_SAVE_SIZE, ddSaveRanges, ddSavePath, submitRecovered } from "../src/engine/frontend/ddsave.js";

const machine = (build) => {
  const bytes = new Uint8Array(build.data[1] - build.data[0]);
  let x = 12345;
  for (let i = 0; i < bytes.length; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; bytes[i] = x >>> 24; }
  return new Machine(bytes, { build });
};
const u32 = (m, a) => m.view.getUint32(m.offset(a, 4), true);
const setU32 = (m, a, v) => m.view.setUint32(m.offset(a, 4), v >>> 0, true);
const pathSaves = () => { // records the path argument too
  const s = memorySaves();
  const paths = [];
  return { ...s, paths, read: (slot, p) => { paths.push(p); return s.read(slot); }, write: (slot, b, p) => { paths.push(p); return s.write(slot, b); } };
};

for (const build of [base, dd]) {
  test(`${build.id}: save then load restores every saved range`, () => {
    const m = machine(build);
    m.view.setInt16(m.offset(m.g.x214b46, 2), 0, true);
    const rec = m.g.x2124cc;
    setU32(m, rec, 1000); // money below the base threshold
    const name = m.g.x214b90;
    for (let i = 0; i < 20; i++) m.setU8(name + i, i < 6 ? 0x41 + i : 0);
    const ctx = { saves: pathSaves() };
    assert.equal(save1EC450(m, ctx, name, 3), true);
    const file = ctx.saves.map.get(3);
    const dd_ = build.id === "dd";
    assert.equal(file.length, dd_ ? DD_SAVE_SIZE : SAVE_SIZE);
    assert.equal(ctx.saves.paths.at(-1), dd_ ? ddSavePath(3) : savePath(3));
    assert.equal(u32(m, rec), dd_ ? 900 : 1000, "DD always takes 10 % off (0x1EF3A1), base only above 30000");
    const ranges = dd_ ? ddSaveRanges(m) : saveRanges(m.g);
    const before = ranges.map(([a, n]) => m.slice(a, n).slice());
    for (const [a, n] of ranges) for (let i = 0; i < n; i++) m.setU8(a + i, 0);
    assert.equal(load1EC380(m, ctx, 3), true);
    ranges.forEach(([a, n], i) => assert.deepEqual(m.slice(a, n), before[i]));
    // slot names: the saved name, "EMPTY" text for a missing file
    const dst = m.g.x214b90 + 40;
    const flag = slotName1EC570(m, ctx, dst, 3);
    assert.equal(String.fromCharCode(...m.slice(dst, 6)), "ABCDEF");
    if (dd_) assert.equal(flag, u32(m, m.dg.d20cb94), "DD 0x1EF52D: the dword after the name");
    m.setU8(m.g.x20e53d, 0); // language 0
    const txt = m.g.x214b90 + 100;
    [0x45, 0x4d, 0x50, 0x54, 0x59, 0].forEach((c, i) => m.setU8(txt + i, c));
    setU32(m, m.g.x208750, txt);
    const f2 = slotName1EC570(m, ctx, dst, 4);
    assert.equal(String.fromCharCode(...m.slice(dst, 5)), "EMPTY");
    assert.equal(m.u8(dst + 0x13), 0);
    if (dd_) assert.equal(f2, 2, "DD 0x1EF568: empty slot flag");
    assert.equal(load1EC380(m, ctx, 5), false);
  });

  test(`${build.id}: recovered weapon submitted to research`, () => {
    const m = machine(build);
    m.view.setInt16(m.offset(m.g.x214b46, 2), 0, true);
    for (let i = 0; i < 4; i++) m.setU8(m.g.x214ad4 + i, i);
    const P = m.g.x2124cc;
    for (let i = 0; i < 4; i++) { m.setU8(P + 0x124 + 40 * i, i === 0 ? 1 : 0); m.view.setInt16(m.offset(P + 0x11e + 40 * i, 2), 10, true); }
    for (let k = 0; k < 8; k++) { m.setU16(P + 0x127 + 4 * k, 0); m.setU16(P + 0x125 + 4 * k, 0); }
    // weapon type 3 (index 2) in slot 0, type 5 in slot 1
    m.setU16(P + 0x127, 3); m.setU16(P + 0x125, 7); m.setU16(P + 0x127 + 4, 5); m.setU16(P + 0x125 + 4, 9);
    const e = 2 * 0x1f5, e5 = 4 * 0x1f5;
    m.view.setInt16(m.offset(m.g.x20bc35 + e, 2), -1, true);
    setU32(m, m.g.x20bc25 + e, -500);
    m.setU16(m.g.x20bc35 + e5, 5); // researched: kept
    m.setU8(m.g.x2095c6, 9); // not the live item
    for (let j = 0; j < 480; j += 2) m.setU16(m.g.x20bc37 + e + j, 0);
    m.setU16(m.g.x20bc37 + e, 0x100);
    let commits = 0;
    assert.equal(submitRecovered(m, () => commits++), true);
    assert.equal(u32(m, m.g.x20bc25 + e), 500);
    assert.equal(m.u16(m.g.x20bc35 + e), 0);
    assert.equal(m.u16(m.g.x20bc37 + e + 2), 0x358);
    assert.equal(m.u16(P + 0x127), 5, "remaining weapon shifted to slot 0");
    assert.equal(m.u16(P + 0x125), 9);
    assert.equal(m.u16(P + 0x127 + 4), 0);
    assert.equal(commits, 0);
  });
}
