// [WF] Front-end routines per executable build. The front end (this directory) is
// transcribed from the BASE build (SYNDICAT/MAIN.EXE). For any other build each
// routine the runtime enters has a verdict from a static diff against its
// counterpart (drafts/revolt/FRONTEND.md; addrmap.json function pairs, DD = addrmap
// b + 0x1880, aligned by normalized instruction stream):
//   shared  identical modulo addresses/strides; runs as is (globals through m.g)
//   branch  small difference, transcribed as a guarded branch in the routine
//   unported  differs; gate() throws Unported at the build's address
// A routine with no verdict throws too, so base code never runs silently on
// another build. Base is never gated. All DD addresses here are [WF].
export class Unported extends Error {
  constructor(address, what = "") {
    super(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
    this.name = "Unported";
    this.address = address;
  }
}

// base entry -> { dd, v, what }. Key = the base address the JS routine transcribes.
export const FRONTEND = Object.freeze({
  0x1db4d0: { dd: 0x1ddd60, v: "branch", what: "main/boot 0x1DB4D0: DD frame 0x84 (mode byte +0x80, option counter in SI), network probe 0x1E11D0 (no-network outcome only), return 0x1DE217 (boot.js); callees 0x1DE530/0x1DE4C0/0x1DE630/0x1E2240/0x1DE3C0/0x1D01C0 identical" },
  0x1c4210: { dd: 0x1c5a60, v: "branch", what: "mission-loop entry 0x1C4210: DD pushes EBX/EDI (base EBX/EBP), return address 0x1DE21C (boot.js enterGame)" },
  0x1d78b0: { dd: 0x1d9af0, v: "branch", what: "new game 0x1D78B0: DD 0x1D9AF0 transcribed separately (newgame.js newGameDD: 9 players, second research copy, 0x1D9A80); name picker 0x1D9780 identical modulo stride" },
  0x1eb630: { dd: 0x1ee430, v: "shared", what: "front-end dispatcher prologue 0x1EB630..0x1EB88E (title.js: loads, sprite fix-ups, buffer pointers, title case 3, mscrenup, 0x1EBF20(0)): DD 0x1EE430..0x1EE69A identical modulo addresses (frame 0x14 vs 0x10: only the stack-local quit flag moves; DD 0x1EE522..0x1EE52E stores [0x21DB46] := [0x2219B5] before loading CH = 1, the same two writes as base 0x1EB71E..0x1EB72C, x214b65 := x218135, x218135 := 1); callees 0x1D01C0/0x1EF6E0/0x203257/0x1F3568/0x1EF810 identical. The loop after 0x1EB88E is 0x1eb8d7, the campaign re-entry case 0x1ebfb0" },
  0x1eb8d7: { dd: 0x1ee6e2, v: "branch", what: "front-end dispatcher loop 0x1EB88E..0x1EBC60 = DD 0x1EE68B..0x1EEADB: main menu (state 0) iterations and the F-key/row exit to states 1/2/3/5/6 transcribed (menus.js mainMenuIterationDD: 6 rows, no 4->5/5->6 remap, multiout.dat); restart case 5 0x1EE9CD (0x1D9AF0, [0x20CB94] := 2), debrief case 8 0x1EEA21, F10 0x1EE6CE and the quit exit 0x1EEAE1..0x1EED0C (same writes as base 0x1EBC66..0x1EBE16) as base; the multiplayer row/F4 (0x1E0520, state 4) throws Unported(DD)" },
  0x1cb5f0: { dd: 0x1ccdd0, v: "branch", what: "configure company 0x1CB5F0 -> DD 0x1CCDD0: the 81 hunks are stack-local layout, register allocation and the 0x42D stride (same locals and rules); DD exit 0x1CD912..0x1CD97C also copies colour/logo/company/name into player record 8 (menus.js configureExit); dispatcher case 1 0x1EE93E as base" },
  0x1daf20: { dd: 0x1dd720, v: "branch", what: "load/save 0x1DAF20 -> DD 0x1DD720 (48 hunks: stack layout, a per-slot flag array on the stack, register allocation): entry, iteration, MENU exit and the exit 0x1DDB74 make the base writes; slot names 0x1EF4E0 add a 4-byte read into a stack flag (empty slots only compared); LOAD 0x1EF270 / SAVE 0x1EF390 / slot names 0x1EF4E0 with the DD save layout (c:/synd/save2, [0x20CB94], 9 player records, the DD-only backup blocks; ddsave.js)" },
  0x1dbe30: { dd: 0x1de6d0, v: "branch", what: "world map 0x1DBE30 (31 hunks): DD 0x1DE6D0 entry block [0x20CB94] == 1 Unported; frame/exit hunks are strides in drawing callees (0x1CE640, 0x1DF3E0, 0x1DEF20, 0x1DEE90) and register allocation; dispatcher case 2 0x1EE94E identical" },
  0x1c4e90: { dd: 0x1c6790, v: "branch", what: "brief 0x1C4E90: the 92 hunks are stack-local layout, register allocation and the player stride 0x42D (IMUL at DD 0x1C6909/0x1C6B0B/0x1C6B76/0x1C7039/0x1C705E/0x1C70D3/0x1C7246); callees identical or stride-only (0x1D9800 = 0x1D7600, 0x1CE640 = 0x1CCF60); dispatcher case 9 DD 0x1EEA42 clears [0x21DB57] as base" },
  0x1d3bf0: { dd: 0x1d6190, v: "branch", what: "team/equip 0x1D3BF0 -> DD 0x1D6190 (324 hunks, mostly the 0x42D stride): entry, iteration, left-click hit test, switch cases 0..8/0x16/0x17, ACCEPT 0x1D830C (stop 0x1D8357), exit and the dispatcher exit 0x1EEAAE..0x1EED0C compared; list area / buy / sell / reload (case 0x15, DD 0x1D8392..0x1D89E6) and weapon slots 0xB..0x12 (0x1D89EB) are base modulo stack locals and stride; buy 0x1D95E0, mods 0x1D93B0, free slot 0x1D9690 same writes as base, list 0x1D8B60 identical (dd-menu2 GAUSS GUN + LEGS V1 purchases exact); drag/drop DD 0x1D7BD9..0x1D7EA2 and right click DD 0x1D7F06..0x1D822F are base 0x1D57DA..0x1D5EB1 modulo locals and stride (team.js, static only)" },
  0x1e8b00: { dd: 0x1eb950, v: "shared", what: "research 0x1E8B00 -> DD 0x1EB950: the 86 hunks are stack-local layout (entry 0x1EB962..0x1EB97F makes the same initial values; item stays uninitialised as base), register allocation and the player stride 0x42D in the money display (0x1EBC54/0x1EBC8A, no writes); 162 data operands agree with g (the one BAD row, x20bc37 at 0x1ECAF6, is a reordered MODS/EQUIP block: 0x20D00A = g.x2097ba); no reference to the DD-only second research copy (0x211F84 / 0x2143F0); callees 0x1ECFC0/0x1ED180/0x1D8B60/0x1D90B0/0x206E7B/0x1EFA40/0x1D8CA0/0x1EFC70 identical; dispatcher case 11 DD 0x1EEA64 and post-switch 0x1EEA74..0x1EEAA6 as base for returns 7/0" },
  0x1cd020: { dd: 0x1ce6e0, v: "branch", what: "debrief 0x1CD020 -> DD 0x1CE6E0 (79 hunks: stride 0x42D, stack-local layout, register allocation); ACCEPT returns 4 (DD 0x1CF725), which dispatcher case 8 0x1EEA21..0x1EEA40 turns into state 2 with the net flag clear (menus.js); entry 0x1EE68B..0x1EE6F2 and exit commit 0x1ECFC0 as base" },
  0x1d7f40: { dd: 0x1da210, v: "branch", what: "cheats 0x1D7F40 -> DD 0x1DA210: same six name tests and flags (third name JOLLY WOLLY via g), each also clears the DD-only [0x20CB94]; COOPER TEAM kit 6,6,1,0xC,3,3,3,3 (menus.js cheats1D7F40)" },
  0x1ebf20: { dd: 0x1eee10, v: "shared", what: "screen entry 0x1EBF20: identical (36/36); each screen entered through it is gated by its own verdict (screens.js enterScreen)" },
  0x1dbce0: { dd: 0x1de580, v: "shared", what: "keyboard ISR 0x1DBCE0: identical, 8/8 data operands agree with g" },
  0x1d77e0: { dd: 0x1d99b0, v: "shared", what: "per-mission reset 0x1D77E0: identical, 24/24 data operands agree with g" },
  0x1d9720: { dd: 0x1dba90, v: "branch", what: "player selection 0x1D9720: DD single-player path 0x1DBACE..0x1DBAED transcribed (brackets.js)" },
  0x1c4319: { dd: 0x1c5b72, v: "shared", what: "mission exit tail 0x1C4319..0x1C432C, 0x1EF970, 0x1D9010, 0x1CECD0: identical" },
  0x1c432c: { dd: 0x1c5b85, v: "shared", what: "0x1C432C..0x1C4348 -> 0x1D8700: identical" },
  0x1d92e0: { dd: 0x1db620, v: "branch", what: "mission start: load 0x1DB620 (= base 0x1D92E0 + the map relocation 0x1D9800 moved in from 0x1D9140), 0x1DB2F0 (DD tail 0x1DB43D), order code 1 0x1DBD50 (net-flag test), 0x1DADC0 (extra ped fields), 0x1CAEE0 (+0x421, random type 7), 0x1DB1F0 (net flag); 0x1E34D0 and the loaders identical modulo stride (missionstart.js)" },
  0x1d8700: { dd: 0x1da8c0, v: "branch", what: "post-mission persistence 0x1D8700 -> DD 0x1DA8C0: stride 0x42D, the won-bonus ped test without [EBP+0xB]&1 (base 0x1D87BC), the dead-agent stores reordered; the network-flag blocks 0x1DA8CB..0x1DA920 / 0x1DAD52 (exit.js run1D8700, replayed exact by mpexit-8387); won path replayed exact by dd-win1 (130.persist, 131.campaign, 140.enterScreen)" },
  0x1ebfb0: { dd: 0x1eeea0, v: "branch", what: "campaign 0x1EBFB0 -> DD 0x1EEEA0 (10 hunks: register allocation, stride 0x42D at 0x1EF0C7, the network-flag skip of the takeover 0x1EEF59, replayed exact by mpexit-8387) and the front-end re-entry: DD 0x1C5BB6..0x1C5BC2 back to 0x1EE430, prologue as title (0x1eb630), entry-case table 0x1EE3E0 case 1 0x1EE636..0x1EE687 = base 0x1EB830..0x1EB87E (exit.js); won path replayed exact by dd-win1 (130.persist, 131.campaign, 140.enterScreen)" },
});

const idOf = (x) => x?.build?.id ?? x?.id ?? "base";
// Throws unless the routine at base address `base` may run on the build of `x`
// (a Machine, a mainImage or a build descriptor).
export function gate(x, base) {
  const id = idOf(x);
  if (id === "base") return;
  const r = id === "dd" ? FRONTEND[base] : null;
  if (!r) throw new Unported(base, `no ${id} verdict for front-end routine 0x${base.toString(16).toUpperCase()} (base address)`);
  if (r.v !== "shared" && r.v !== "branch") throw new Unported(r.dd, `${id}: ${r.what}`);
}
// Build-specific code address (Unported sites, sync points): base or DD.
export function at(x, base, dd) {
  const id = idOf(x);
  if (id === "base") return base;
  if (id === "dd" && dd !== undefined) return dd;
  throw new Unported(base, `no ${id} address for MAIN 0x${base.toString(16).toUpperCase()}`);
}
