// Environment inputs of game/traces/start1 for missionStart (src/engine/sim/missionstart.js):
// values the original took from its allocator, DPMI, leftover heap bytes and the
// mouse during the load. Taken from the recording; not engine logic.
export const START1_INPUTS = {
  alloc: [0x195ee0, 0x28c048, 0x196690, 0x2f1048, 0x340048, 0x27f934, 0x298ee4, 0x2ce048, 0x198914, 0x196894],
  dosAlloc: [{ segment: 0x905, selector: 0x2e8 }],
  heapGlobals: { 0x20fff4: 0x340038, 0x20fff8: 0x191b98, 0x20fffc: 0, 0x210000: 0, 0x210004: 0x196d34, 0x210008: 0x164, 0x21000c: 0xffffffff, 0x210010: 0x22, 0x210014: 0xe, 0x210018: 0, 0x21001c: 0x396d64, 0x210020: 0x192a24 },
  rncTail: [0x0a, 0x0a, 0x00, 0x00],
  mouse: [{ mask: 4, buttons: 0 }], // left release; position = current [0x2093C0]/[0x2093C2]
};
