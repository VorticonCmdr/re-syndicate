// Oracle hook addresses per executable build (live linear addresses at the canonical boot).
// base: game/exe/MAIN.EXE = SYNDICAT/MAIN.EXE, [PROVEN] bases (ledger).
// dd: DATADISK/MAIN.EXE (American Revolt). Bases [PROVEN] 2026-10-14 (obj1 0x1C58B0, obj2
// 0x2078B0, obj4 0x2218B0). Hook sites are the base sites mapped through
// drafts/revolt/addrmap.json (+0x1880 for the proven bases) in routines whose code is
// identical to the base build (world update: CALL 0x1DFB20 at 0x1C5ACD = addrmap 0x1DE2A0+0x1880); the sync point 0x1C5AEC is the return of the pacer call
// 0x1C5AE7 -> 0x1CDFB0 in the live mission loop and [PROVEN] by a breakpoint stop in a mission.
export const BUILDS = {
  base: {
    site: 0x1c428e, decoderRet: 0x1c4256, ail: 0x1ec953, mouse: 0x1df2c6, key: 0x1dbcf9, seq: 0x1efa5c,
    pre: 0x1c4274, post: 0x1c4279, block: 0x218138, data: 0x204030, dataEnd: 0x234662, backPtr: 0x2093a0,
  },
  dd: {
    site: 0x1c5aec, decoderRet: 0x1c5aaa, ail: 0x1ef903, mouse: 0x1e2096, key: 0x1de599, seq: 0x1f2a3c,
    pre: 0x1c5acd, post: 0x1c5ad2, block: 0x2219b8, data: 0x2078b0, dataEnd: 0x23dee2, backPtr: 0x20cbf0 /* x2093a0 */,
  },
};
export function buildFrom(args) {
  const at = args.indexOf("--build");
  const id = at >= 0 ? args.splice(at, 2)[1] : "base";
  if (!BUILDS[id]) throw new Error(`unknown build ${id} (${Object.keys(BUILDS).join(", ")})`);
  return { id, ...BUILDS[id] };
}
