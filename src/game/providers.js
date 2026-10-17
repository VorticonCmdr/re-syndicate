// [WF] DRAFT (subagent): environment / input / audio providers for
// drafts/runtime/runtime.js that need no recording. DOM-free.
//
// Env provider interface (all values are things the original got from
// DOS, DOS/4GW, the Watcom runtime or leftover heap bytes; see defaults.js):
//   boot(game)                  -> { inputs (bootState), regs {ebx, ebp, esp} }
//   segment(kind, game, info)   -> env object of the coming segment:
//     "title" | "campaign"      front-end prologue loads (alloc, dosAlloc, heapGlobals, dosHandle, rncTail)
//     "enter" (info.state)      screen entry (map entry: alloc, heapGlobals, rncTail)
//     "frame" (info.screen), "accept", "mainMenu", "debriefEntry", "debrief"
//                               dosHandle (+ heapGlobals after frees)
//     "brackets" | "exitTail"   { heapAfterFree } (Watcom nfree state)
//     "net"                     DD network login results { me, peers[8], records{p: bytes} } (brackets.js run1DBA90)
//     "startLoad"               { rncTail } (bytes past 0x234662)
//     "missionStart" (info.n)   { alloc, dosAlloc[], heapGlobals, rncTail }
// Input provider interface:
//   segment(kind, game, info)   -> { events, late?, final?, titleSkipFrame?, ail? }
//     events: [{mask, x, y}] mouse driver callbacks (0x1DF2C0, x 0..0x27E,
//             y 0..0x18E) or [{key}] keyboard ISR stores (0x1DBCF9: scancode,
//             | 0x80 on release), in arrival order
//     final:  true when the events are the complete input of the segment
//             (recordings); live providers leave it unset and the runtime
//             accumulates (title, main menu, debrief)
//     ail:    recorded sample statuses for a mission pass (0x1EC953)
// Audio provider: an object of ctx.ail hooks (drafts/audio DigitalDriver /
// MusicDriver hooks()); sampleStatus() is the only value that reaches the
// simulation. Missing hooks are no-ops; missing sampleStatus answers 3.
import { DEFAULTS } from "./defaults.js";
import { DEFAULTS_DD } from "./defaults-dd.js";

// Per executable build (src/engine/builds.js id): base from menu2/menu3 (defaults.js), American
// Revolt from dd-menu1/dd-menu2 (defaults-dd.js, DD addresses). `values` overrides the base set.
// Network boot probe with a driver present (American Revolt, NetBIOS over IPX): the DPMI blocks the
// setup stored in a live network boot ([PROVEN] environment values, game/traces/mpload-8387 boot).
const NET_PRESENT = {
  dosBlock: { offset: 0, selector: 424 }, result: 0,
  buffers: [{ segment: 4235, selector: 432 }, { segment: 4365, selector: 440 }],
  blocks: [448, 456, 464, 472, 480, 488, 496, 504].map((selector) => ({ offset: 0, selector })),
};
export class DefaultEnv {
  // options.network: the boot finds a network driver (American Revolt multiplayer; the game's net transport)
  constructor(values = DEFAULTS, byBuild = { dd: DEFAULTS_DD }, { network = false } = {}) { this.sets = { base: values, ...byBuild }; this.d = values; this.network = network; }
  values(game) {
    const id = game?.build?.id ?? "base";
    const d = this.sets[id];
    if (!d) throw new Error(`DefaultEnv: no default environment for build ${id}`);
    return d;
  }
  // Bytes outside MAIN's data objects that ported code reads (ai.js objByte).
  // [PROVEN] live (mission 19, first 0x1CA246 hits, EDI = 0x234DD3): 0x234DD0..0x234DDF are 0.
  // Bytes past MAIN's data objects read by 0x1CA246 (stale EDI): [PROVEN] 0 in every recorded pass,
  // base 0x234DD0..DF and American Revolt 0x23E650..5F (same obj4-relative offset; ledger).
  outsideMain(a) { return (a >= 0x234dd0 && a < 0x234de0) || (a >= 0x23e650 && a < 0x23e660) ? 0 : undefined; }
  boot(game) {
    const d = this.values(game);
    const inputs = this.network && game?.build?.id === "dd" ? { ...d.boot.inputs, net: NET_PRESENT } : d.boot.inputs;
    return { inputs, regs: d.boot.regs };
  }
  segment(kind, game, info = {}) {
    const d = this.values(game);
    const withHandle = (o) => ({ dosHandle: d.dosHandle, ...o });
    switch (kind) {
      case "title": return d.title;
      case "campaign": return game?.m && (game.m.u8(game.m.g.x214b2c) & 6) && d.campaignOutcome ? d.campaignOutcome : d.campaign; // won/lost: sound-1 reload first (drafts/ai4)
      case "enter": return info.state === 2 ? withHandle(d.mapEntry) : withHandle({});
      case "frame": return withHandle(info.screen === "map" ? d.mapFree : info.screen === "brief" ? d.briefFree : {});
      case "accept": return withHandle(d.acceptFree);
      case "brackets": return d.brackets;
      case "net": return game?.net?.login?.(game) ?? {}; // live transport (none: run1DBA90 stays Unported)
      case "exitTail": return d.exitTail;
      case "startLoad": return d.startLoad;
      case "missionStart": {
        const ms = d.missionStart;
        const selector = (info.n ?? 0) === 0 ? ms.dosAlloc[0].selector : ms.laterSelector;
        return { alloc: ms.alloc, dosAlloc: [{ segment: ms.dosAlloc[0].segment, selector }], heapGlobals: ms.heapGlobals, rncTail: ms.rncTail };
      }
      default: return withHandle({});
    }
  }
}

// Live input: the host pushes driver events as they happen; every segment
// takes what has arrived since the previous one. The runtime applies a
// segment's key stores before the iteration reads the key table, so a tap
// shorter than one iteration (press + release in one batch) would never be
// seen. The batch is therefore cut before a release whose make code is in
// the same batch (with its 0xE0 prefix); the rest waits for the next segment,
// i.e. the key is held for at least one iteration.
export class QueueInput {
  constructor() { this.queue = []; }
  push(event) { this.queue.push(event); }
  // Put a segment's events back in front (the runtime retries a pass that had to wait for input).
  requeue(events) { this.queue.unshift(...events); }
  // A segment ends before the first key or mouse-button release whose press is in the same batch:
  // a browser tap can deliver both within one game pass, but in the original the release comes
  // later than the code that polls the held state (the pass-head decoder fires the weapon only
  // while the right button is still down), so the release is held back to the next segment.
  segment() {
    const q = this.queue;
    const down = new Set();
    const pressed = new Set(); // mouse buttons pressed in this batch (INT 33h masks 2/8 = left/right down)
    for (let i = 0; i < q.length; i++) {
      const mk = q[i].mask;
      if (mk !== undefined) {
        if (mk & 2) pressed.add(1);
        if (mk & 8) pressed.add(2);
        if (((mk & 4) && pressed.has(1)) || ((mk & 16) && pressed.has(2))) { if (i > 0) return { events: q.splice(0, i) }; }
        continue;
      }
      const k = q[i].key;
      if (k === undefined || k === 0xe0) continue;
      if (k < 0x80) { down.add(k); continue; }
      if (down.has(k & 0x7f)) {
        const cut = i > 0 && q[i - 1].key === 0xe0 ? i - 1 : i;
        if (cut > 0) return { events: q.splice(0, cut) };
      }
    }
    return { events: q.splice(0) };
  }
}

// Scripted input for headless smoke runs: actions fire once, in order, when
// the runtime is in the given phase/screen and has spent `after` segments there.
//   { phase: "title" | "mainMenu" | "frame" | "pass" | "debrief", screen?, after?, events }
export class ScriptedInput extends QueueInput {
  constructor(actions) { super(); this.actions = [...actions]; this.where = null; this.count = 0; this.fired = []; }
  segment(kind, game, info) {
    const where = `${game.phase}/${game.screen ?? ""}`;
    if (where !== this.where) { this.where = where; this.count = 0; }
    this.count++;
    const a = this.actions[0];
    if (a && a.phase === game.phase && (a.screen === undefined || a.screen === game.screen) && this.count > (a.after ?? 0)) {
      this.actions.shift();
      this.fired.push({ where, segment: this.count, label: a.label });
      for (const e of a.events) this.push(e);
    }
    return super.segment(kind, game, info);
  }
}

// Mouse helpers in the driver's 640x400 space.
export const move = (x, y) => ({ mask: 1, buttons: 0, x, y });
export const leftDown = (x, y) => ({ mask: 2 | 1, buttons: 1, x, y });
export const leftUp = (x, y) => ({ mask: 4, buttons: 0, x, y });
export const rightDown = (x, y) => ({ mask: 8 | 1, buttons: 2, x, y });
export const rightUp = (x, y) => ({ mask: 16, buttons: 0, x, y });
export const click = (x, y) => [move(x, y), leftDown(x, y), leftUp(x, y)];
