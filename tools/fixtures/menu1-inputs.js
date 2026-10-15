// [WF] Recorded environment inputs of game/traces/menu1 for drafts/frontend/screens.js
// (values the original took from DOS, the Watcom heap and the event timing;
// not engine logic), keyed by the seq of the segment's source dump.
// Extracted once from the recording, like tools/fixtures/start1-inputs.js.
export const MENU1_INPUTS = {
  dosHandle: 5, // FLIC open() result, 0x20FE00 (constant in every front-end dump)
  segments: {
    10: { // 0x1EBF20(2) -> first map frame: map entry 0x1CEC20(0x208FDC)
      alloc: [0x2ce048, 0x281184], // mmapblk.dat, mminlogo.dat
      heapGlobals: { 0x20fff4: 0x2ce038, 0x20fff8: 0x191b98, 0x20fffc: 0, 0x210000: 0, 0x210004: 0x283a84, 0x210008: 0x6e0, 0x21000c: 0xffffffff, 0x210010: 0x23, 0x210014: 0xc, 0x210018: 0, 0x21001c: 0x2f0748, 0x210020: 0x192a24 },
      rncTail: [0x48, 0x48, 0, 0], // fitted: only bits 2..7 of the 2 bytes reach the state
    },
    187: { // map BRIEF -> 0x1EBF20(9): 0x1CECD0(0x208FDC)
      heapGlobals: { 0x20fff4: 0x2ce038, 0x20fff8: 0x191b98, 0x20fffc: 0, 0x210000: 0, 0x210004: 0x281180, 0x210008: 0x6e0, 0x21000c: 0xffffffff, 0x210010: 0x21, 0x210014: 0xc, 0x210018: 0, 0x21001c: 0x2ce044, 0x210020: 0x192a24 },
    },
    526: { // ACCEPT -> 0x1C4221: frees of 0x20F9B4 and 0x20FB40
      heapGlobals: { 0x20fff4: 0x2ce038, 0x20fff8: 0x191b98, 0x20fffc: 0, 0x210000: 0, 0x210004: 0x27f930, 0x210008: 0x2278, 0x21000c: 0xffffffff, 0x210010: 0x18, 0x210014: 0xc, 0x210018: 0, 0x21001c: 0x2ce044, 0x210020: 0x192a24 },
    },
  },
  // Mouse events (by menu.json seq) that arrived after the frame's latch
  // checks and were consumed one iteration later.
  late: [186],
};
