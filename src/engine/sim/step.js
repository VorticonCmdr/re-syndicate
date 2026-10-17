import { updateWind, windTables } from "./wind.js";
import { updateWeapons } from "./weapons.js";
import { animTables } from "./anim.js";
import { RNG, PASS_COUNTER, WIND_DX, WIND_DY, WIND_DIRECTION } from "./level.js";
import { WEAPONS, WEAPON_SIZE } from "./objects.js";
import { Mem as PedMem, createContext as pedContext, pedUpdate } from "./peds.js";
import { tailContext, worldTail } from "./tail/index.js";
import { run1D9590, run1C9B40 } from "./orders.js";
import { run1D95B0 } from "./net.js";
import { order1D9A40 } from "./orders.js";
import { run1E08B0, run1EC920 } from "./passhead.js";
import { mouseEvent } from "./input.js";
import { keyEvent } from "../frontend/title.js";
import { drawWorld } from "./sprites.js";
import { cursorPick } from "./cursor.js";
import { run1CC840 } from "./pacer.js";
import { run1E1110 } from "./panel.js";
import { run1C4610 } from "./objectives.js";
import { run1D12F0 } from "./refresh.js";
import { run1D2430, run200166 } from "./scroll.js";
import { run1C4040 } from "./missionstart.js";
// One mission pass, sync point to sync point (MAIN 0x1C428E, [PROVEN] sync).
// Ported subsystems write the fields in OWNED; replays check those bytes.
// Weapon cell-list links (+0/+2) are not owned yet: the hybrid replay cannot
// supply the grid heads that the unported 0x1E8140 rewrites when a pedestrian
// changes cell, so a weapon linking behind a moving owner would be judged on
// stale input (seen in trace clickA). Own them once 0x1E8140 is ported.
const weaponFields = [];
for (let i = 0; i < 512; i++) {
  const w = WEAPONS + i * WEAPON_SIZE;
  weaponFields.push(
    { name: `weapon[${i}].pos`, offset: w + 4, length: 6 },
    { name: `weapon[${i}].flags`, offset: w + 0x0a, length: 1 },
    { name: `weapon[${i}].frame`, offset: w + 0x10, length: 2 },
    { name: `weapon[${i}].anim`, offset: w + 0x12, length: 2 },
    { name: `weapon[${i}].dir`, offset: w + 0x1a, length: 2 },
  );
}
export const OWNED = [
  { name: "rng", offset: RNG, length: 2 },
  { name: "passCounter", offset: PASS_COUNTER, length: 2 },
  { name: "wind.dx", offset: WIND_DX, length: 2 },
  { name: "wind.dy", offset: WIND_DY, length: 2 },
  { name: "wind.direction", offset: WIND_DIRECTION, length: 1 },
  ...weaponFields,
];
// exe: mainImage(MAIN.EXE); assets: decoded files of the mission's data root,
// { sta: HSTA-0.ANI, fra: HFRA-0.ANI, sounds: SOUND-0.TAB, col: COL01.DAT,
//   map(id): MAPnn.DAT bytes } ([PROVEN] heap copies, ledger).
export function context(exe, assets) {
  const maps = new Map();
  return {
    exe,
    wind: windTables(exe),
    anim: animTables(assets.sta, assets.fra),
    sounds: assets.sounds,
    fra: assets.fra,
    ele: assets.ele,
    hblk: assets.hblk,
    pointerTab: assets.pointerTab,
    peds: pedContext({ exe, frames: assets.fra, starts: assets.sta, col: assets.col }),
    tail: tailContext(exe, assets.fra, assets.sta),
    mapFor(id) {
      if (!maps.has(id)) maps.set(id, mapTable(assets.map(id)));
      return maps.get(id);
    },
  };
}
// [0x209388] -> u32 per column = heap address of MAPnn.DAT byte 12 + the file's
// column offset ([PROVEN] ledger); modelled as offsets into the file bytes.
function mapTable(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const columns = view.getUint32(0, true) * view.getUint32(4, true);
  return {
    columnPointer(index, at) {
      if (index < 0 || index >= columns) throw new RangeError(`map column ${index} outside the table (MAIN 0x${at.toString(16)})`);
      return 12 + view.getUint32(12 + index * 4, true);
    },
    byte(pointer, at) {
      if (pointer < 0 || pointer >= bytes.length) throw new RangeError(`map byte ${pointer} outside MAP file (MAIN 0x${at.toString(16)})`);
      return bytes[pointer];
    },
  };
}
const MAP_ID = 113960; // level offset, u16 (docs/game-data.md; consistent with all 4 roots)
// 0x1E8140 with its globals loaded from and stored back to their original
// addresses ([WF] list from 0x1E5E20/0x1E5860, see src/engine/sim/peds.js).
// ctx.peds.g key (base address) -> address in this build, for the 0x1EB140 scratch words.
const scratch1EB140 = (g) => [["g214B84", g.x214b84], ["g214B86", g.x214b86], ["g214B88", g.x214b88], ["g214B8A", g.x214b8a], ["g214B8C", g.x214b8c], ["g214B8E", g.x214b8e]];
function runPeds(machine, ctx) {
  const c = ctx.peds;
  c.map = ctx.mapFor(machine.level.u16(MAP_ID));
  c.outside = outside(machine, ctx); // 0x1C4390 sound from the ped scan (0x1E5C12)
  c.data = { g: machine.g, build: machine.build, u8: (a) => machine.u8(a), setU8: (a, v) => machine.setU8(a, v & 0xff) }; // MAIN data object at original addresses (0x1EE0D0 table 0x20E71A); setU8: drafts/ai2 kill counters 0x214B24..
  const g = c.g;
  const links = new Uint16Array(257), flags = new Uint16Array(257);
  for (let i = 0; i < 257; i++) {
    links[i] = machine.u16(machine.g.x2146a4 + 4 * i);
    flags[i] = machine.u16(machine.g.x2146a6 + 4 * i);
  }
  g.list = { links, flags, count: machine.view.getUint32(machine.offset(machine.g.x214b18, 4), true) };
  g.pedEnd = machine.view.getUint32(machine.offset(machine.g.x214b10, 4), true);
  g.g209332 = machine.u8(machine.g.x209332);
  g.g214B7E = machine.u8(machine.g.x214b7e); // [WF] read by state 1 0x1E6008 (read-only here)
  g.g214B58 = machine.i16(machine.g.x214b58);
  g.g214B5A = machine.i16(machine.g.x214b5a);
  g.g214B5C = machine.i16(machine.g.x214b5c);
  g.g209330 = machine.u16(machine.g.x209330);
  g.g21215C = machine.u16(machine.g.x21215c);
  g.g212158 = machine.u16(machine.g.x212158);
  for (const [k, a] of scratch1EB140(machine.g)) g[k] = machine.i16(a); // [WF] 0x1EB140 scratch (drafts/missions)
  pedUpdate(new PedMem(machine.level), c);
  for (let i = 0; i < 257; i++) {
    machine.setU16(machine.g.x2146a4 + 4 * i, g.list.links[i]);
    machine.setU16(machine.g.x2146a6 + 4 * i, g.list.flags[i]);
  }
  machine.view.setUint32(machine.offset(machine.g.x214b18, 4), g.list.count, true);
  machine.setU8(machine.g.x209332, g.g209332 & 0xff);
  machine.setU16(machine.g.x214b58, g.g214B58 & 0xffff);
  machine.setU16(machine.g.x214b5a, g.g214B5A & 0xffff);
  machine.setU16(machine.g.x214b5c, g.g214B5C & 0xffff);
  if (g.g209330 !== undefined) machine.setU16(machine.g.x209330, g.g209330 & 0xffff);
  if (g.g21215C !== undefined) machine.setU16(machine.g.x21215c, g.g21215C & 0xffff);
  if (g.g212158 !== undefined) machine.setU16(machine.g.x212158, g.g212158 & 0xffff);
  for (const [k, a] of scratch1EB140(machine.g)) machine.setU16(a, g[k] & 0xffff); // [WF] drafts/missions
}
// Globals outside the level block, at their original addresses in Machine.
// [WF] addresses from the weapon/sound code (src/engine/sim/weapons.js,
// objects.js); [PROVEN] [0x209380] -> SOUND-0.TAB records of 32 bytes whose
// byte +0x1E is unchanged at runtime (ledger).
function outside(machine, ctx) {
  return {
    player: () => machine.i16(machine.g.x214b46),
    mode214B75: () => machine.u8(machine.g.x214b75),
    viewX: () => machine.u16(machine.g.x218030),
    viewY: () => machine.u16(machine.g.x218032),
    soundEnabled: (id) => {
      if (id * 32 + 0x1f > ctx.sounds.length) throw new RangeError(`sound ${id} outside SOUND-0.TAB`);
      return ctx.sounds[id * 32 + 0x1e];
    },
    get soundQueue() {
      return machine.slice(machine.g.x215c1c, 0x100);
    },
    write214B60: (value) => machine.setU16(machine.g.x214b60, value),
    // DD-only word [0x21EE20] (weapon owner +0x40 latch, read by the DD spawn): [WF] DD 0x1F1A69 / 0x1F1937
    get dd21ee20() { return machine.u16(machine.dg.d21ee20); },
    set dd21ee20(v) { machine.setU16(machine.dg.d21ee20, v & 0xffff); },
    scratch: {
      // words 0x214B58/0x214B5A/0x214B5C
      get x() { return machine.u16(machine.g.x214b58); }, set x(v) { machine.setU16(machine.g.x214b58, v & 0xffff); },
      get y() { return machine.u16(machine.g.x214b5a); }, set y(v) { machine.setU16(machine.g.x214b5a, v & 0xffff); },
      get z() { return machine.u16(machine.g.x214b5c); }, set z(v) { machine.setU16(machine.g.x214b5c, v & 0xffff); },
    },
  };
}
// A step covers the tail of pass k and the head of pass k+1 (up to the sync
// point). options.loop: the mission loop counter EBX at the start of pass k+1
// (0, 1, 2, then saturating at 3; default 3). 0x1E08B0 runs when EBX != 0,
// 0x200166 when EBX == 2, 0x1EC920 when EBX > 2 ([STATIC] 0x1C4210).
// options.mouse: driver events [{mask, buttons, x, y}] delivered to the
// callback 0x1DF2C0 during this step (recorded per pass in traces).
// options.worldHook(machine): called before 0x1D1480 (state after both view scrolls).
// options.panelHook(preBytes, machine): called right after 0x1E1110 with the
// data region as it was before it (the panel renderer draws from both).
// options.prevLoop: EBX of pass k (default: 3 if loop is 3, else loop - 1).
// options.ail: sound-driver hooks for 0x1EC920 (sampleStatus/setSampleAddress/
// startSample); the original's status depends on real-time playback ([PROVEN]). options.unported(name, level): called where a not-yet-ported
// function runs; replays use it to supply that function's oracle result.
export function step(machine, ctx, options = {}) {
  const loop = options.loop ?? 3;
  // EBX of pass k (its tail runs first); EBX goes to min(EBX + 1, 3) at
  // 0x1C4306, so pass k's value is ambiguous when loop == 3: pass prevLoop.
  const prevLoop = options.prevLoop ?? (loop === 3 ? 3 : loop - 1);
  passTail(machine, ctx, { ...options, prevLoop });
  passHead(machine, ctx, { ...options, loop });
}

// Tail of pass k: 0x1C428E (pacer at the sync point) .. 0x1C4301 (cursorPick), EBX = prevLoop.
// The original tests the loop condition between tail and head (0x1C430C
// [0x214B2C] & 1, 0x1C4244 F10): see loopContinues.
export function passTail(machine, ctx, options = {}) {
  const run = { ...ctx, outside: outside(machine, ctx) };
  const prevLoop = options.prevLoop ?? 3;
  // Mouse driver events queued while parked at the sync point fire first. Events the recorder
  // saw only after the pass-head command decoder returned (`late`, tools/oracle-trace.js) are
  // delivered at the end of the head instead: the interrupt arrived after the decoder ran.
  for (const event of options.mouse ?? []) if (!event.late) mouseEvent(machine, event);
  for (const event of options.keys ?? []) if (!event.late) keyEvent(machine, event.key & 0xff); // INT 9 scancodes recorded this pass (oracle-trace keyEvents)
  // No data-region change: 0x203D1C, 0x1CF310, 0x1D1F40 ([PROVEN] segment effects).
  // Base syncs at the pacer call 0x1C428E, so the pacer opens the tail. DD syncs at its return
  // 0x1C5AEC: there it closes the head (pacerAtSync), and the tail starts at 0x1C5AEF.
  if (!pacerEndsHead(machine)) run1CC840(machine, run, 1008); // pacer at the sync point 0x1C428E (real-time wait replaced by the host scheduler)
  run1C4610(machine, ctx); // 0x1C4296 objective check ([WF]; no data-region effect once every record is settled)
  run1D12F0(machine, run); // 0x1C42A5 screen refresh (presentation bookkeeping in the data region)
  if (prevLoop === 2) run200166(machine, run); // 0x1C42B6 palette upload (no data-region effect)
  run1D2430(machine, run); // 0x1C42D0 view scroll (cursor at an edge)
  run1D2430(machine, run); // 0x1C42EA second call, cursor words re-read
  if (options.worldHook) options.worldHook(machine); // renderer: state the world view is drawn from
  drawWorld(machine, run); // 0x1D1480 (sprite pass: hover test, dirty rects, frame sounds)
  const prePanel = options.panelHook ? Uint8Array.from(machine.bytes) : null;
  run1E1110(machine, run); // 0x1C42FC panel (agent markers, buttons, objectives, cursor info)
  if (options.panelHook) options.panelHook(prePanel, machine); // renderer: state around the panel call
  cursorPick(machine, run); // 0x1C5ED0 (world position under the cursor)
}

// 0x1C4306..0x1C4313: EBX = min(EBX + 1, 3); loop while [0x214B2C] & 1; 0x1C4244 F10 ([WF] runtime sequencing).
export const nextLoop = (loop) => (loop >= 3 ? 3 : loop + 1);
export const loopContinues = (m) => (m.u8(m.g.x214b2c) & 1) !== 0 && m.u8(m.g.x2122f8) === 0;

// Head of pass k+1: 0x1C4251..0x1C4288, EBX = loop. Split at the DD network exchange so a live
// transport (or a lockstep harness) can wait for the peers between the two parts: passHeadPre
// writes the local order slot's pass bookkeeping (0x1E08B0), passHeadPost exchanges and continues.
export function passHead(machine, ctx, options = {}) {
  passHeadPre(machine, ctx, options);
  passHeadPost(machine, ctx, options);
}
export function passHeadPre(machine, ctx, options = {}) {
  const run = { ...ctx, outside: outside(machine, ctx) };
  if ((options.loop ?? 3) !== 0) run1E08B0(machine, run); // 0x1C4255
}
export function passHeadPost(machine, ctx, options = {}) {
  const unported = options.unported ?? (() => {});
  const run = { ...ctx, outside: outside(machine, ctx) };
  const loop = options.loop ?? 3;
  // Late interrupts that arrived before the click-latch aging call (oracle-trace `mid`): applied once,
  // after the network exchange or else just before the aging.
  let midDone = false;
  const applyMid = () => {
    if (midDone) return;
    midDone = true;
    for (const event of options.mouse ?? []) if (event.late && event.mid) mouseEvent(machine, event);
    for (const event of options.keys ?? []) if (event.late && event.mid) keyEvent(machine, event.key & 0xff);
  };
  // 0x1C425A..0x1C4274: orders (0x1D9590 unless [0x214B75], else 0x1D95B0), then 0x1C9B40
  if (machine.u8(machine.g.x214b75) === 0) {
    run1D9590(machine, ctx);
    run1C9B40(machine, ctx); // [WF] MAIN 0x1C426F (0x1C4268 JMP skips it after 0x1D95B0)
  } else if (machine.build.id === "dd") {
    // DD network orders 0x1DBA00 ([STATIC] DD 0x1C5AAA..0x1C5AB8: then past 0x1CB360): the exchange
    // 0x1E04F0 (transport: ctx.netDD.exchange writes the peers' received 25-byte records into their
    // slots), a desync check (a peer slot whose word +0x13 differs from mine: white palette flash
    // 0x206DEC, host side), then 0x1DBD50 for all 8 slots ([STATIC] DD 0x1DBA00..0x1DBA86).
    if (!ctx.netDD) unported("0x1DBA00", machine);
    else {
      ctx.netDD.exchange(machine); // [STATIC] DD 0x1DBA02
      applyMid(); // interrupts while the exchange waited for the peers (recorded `mid`)
      const O = machine.build.order, me = machine.i16(machine.g.x214b46);
      const word13 = (p) => machine.u16(machine.g.x214604 + O.stride * p + 0x13);
      for (let p = 0; p < 8; p++) // [STATIC] DD 0x1DBA09..0x1DBA6B
        if (word13(me) !== word13(p) && ctx.netDD.isPeer(p)) ctx.netDD.desync?.(p); // 0x1E0500(p), then 0x206DEC(0, 0x3F, 0x3F, 0x3F)
      for (let p = 0; p < 8; p++) order1D9A40(machine, ctx, p); // [STATIC] DD 0x1DBA6D..0x1DBA82 (0x1DBD50)
    }
  } else if (ctx.net) run1D95B0(machine, ctx); // [WF] MAIN 0x1C4263 network orders (src/engine/sim/net.js); no 0x1C9B40
  else unported("0x1D95B0", machine);
  // World update 0x1DD280 [STATIC]. DD runs it only while [0x214B2C] & 1 still holds after the
  // orders ([WF] DD 0x1C5AC4..0x1C5ACD -> 0x1DFB20).
  if (machine.build.id !== "dd" || (machine.u8(machine.g.x214b2c) & 1) !== 0) worldUpdate(machine, ctx, { ...options, loop });
  applyMid(); // (no exchange: still before the aging call)
  run1DBDE0(machine); // 0x1C4279 click-latch aging
  if (loop > 2) run1EC920(machine, { ...run, ail: options.ail }); // 0x1C4283
  run1C4040(machine, { ...ctx, ail: options.ail }); // 0x1C4288 mission music ([WF] drafts/ai2: song byte 0x20FC1C, mission-end wait [0x210384])
  for (const event of options.mouse ?? []) if (event.late && !event.mid) mouseEvent(machine, event); // interrupt after the decoder (see passTail)
  for (const event of options.keys ?? []) if (event.late && !event.mid) keyEvent(machine, event.key & 0xff);
  pacerAtSync(machine, ctx);
}

// The pass sync point of each build relative to the pacer: base stops at the call 0x1C428E
// (pacer = first call of the tail); DD stops at the return 0x1C5AEC (the DD sync point of
// docs/evidence/ledger.md), after [WF] DD 0x1C5AE6 PUSH EDI (0x3F0, set at 0x1C5A67) / 0x1C5AE7 CALL 0x1CDFB0,
// so in DD the pacer is the last call of the head (also after the mission start, dd-menu1 492).
const pacerEndsHead = (machine) => machine.build.id === "dd";
export function pacerAtSync(machine, ctx) {
  if (!pacerEndsHead(machine)) return;
  run1CC840(machine, { ...ctx, outside: outside(machine, ctx) }, 1008); // [WF] DD 0x1C5AE6..0x1C5AE7
}

// MAIN 0x1DD280, the world update ([STATIC] call order): wind 0x1DD300,
// pedestrians 0x1E8140, weapons 0x1EE9A0, effects 0x1D2BB0, objects 0x1DF970,
// vehicles 0x1ED8C0. tools/replay-world.js checks it against dumps taken at
// its call and return in the mission loop (0x1C4274 / 0x1C4279).
export function worldUpdate(machine, ctx, options = {}) {
  const level = machine.level;
  const run = { ...ctx, outside: outside(machine, ctx) };
  updateWind(level, ctx.wind);
  if (options.portPeds === false) options.unported?.("0x1E8140", machine);
  else runPeds(machine, ctx);
  updateWeapons(level, run);
  worldTail(machine, ctx.tail, { map: ctx.mapFor(level.u16(MAP_ID)), col: ctx.peds.col, sounds: ctx.sounds, loop: options.loop, ail: options.ail }); // loop: the mission loop EBX (DD effects state 14 reads it) // sounds: drafts/missions (0x1EC810)
}

// MAIN 0x1DBDE0: ages the click latches set by the mouse callback. For the
// left latch 0x214B6F and then the right latch 0x214B6E: a value > 1 becomes
// 0, a value of 1 becomes 2 (ADD [latch], DH/CH with DH/CH = 1). Unconsumed
// clicks therefore survive one more pass as 2, then clear.
export function run1DBDE0(machine) {
  for (const a of [machine.g.x214b6f, machine.g.x214b6e]) { // [WF] MAIN 0x1DBDE0 (0x214B6F), 0x1DBE07 (0x214B6E)
    if (machine.u8(a) > 1) machine.setU8(a, 0); // [WF] MAIN 0x1DBDE0..0x1DBDEB / 0x1DBE07..0x1DBE12 (JBE unsigned)
    if (machine.u8(a) === 1) machine.setU8(a, 2); // [WF] MAIN 0x1DBDF1..0x1DBE01 / 0x1DBE18..0x1DBE28
  }
}
