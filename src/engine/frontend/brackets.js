// [WF] DRAFT: mission-loop brackets in 0x1C4210. Subagent draft, not
// integrated; disassembly cited per rule (ndisasm over game/flat/MAIN.canon.bin).
//   run1D77E0        segment 0x1C4229 -> 0x1C422E  per-mission reset
//   run1D9720        segment 0x1C422E -> 0x1C4233  single player: 0x1D97C0(0, 0)
//   missionExitTail  segment 0x1C4319 -> 0x1C432C  0x1EF970 (if music) + 0x1D9010
// All are fn(machine, ctx). Environment values come from ctx.brackets:
//   ctx.brackets.heapAfterFree  { address: u32 } Watcom nfree bookkeeping
//                               (0x20FFF4..0x210023) after the frees in
//                               0x1D9010; without it the free path throws.
//   ctx.ail.stopSequence(handle, seq) / ctx.ail.releaseSamples(driver)
//                               optional hooks, no data-region effect modelled.
import { gate, at } from "./verdicts.js";

export class Unported extends Error {
  constructor(address, what = "") {
    super(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
    this.address = address;
  }
}

const u32 = (m, a) => (m.u16(a) | (m.u16(a + 2) << 16)) >>> 0;
const setU32 = (m, a, v) => { m.setU16(a, v & 0xffff); m.setU16(a + 2, (v >>> 16) & 0xffff); };

// 0x203A81 memset(dst, val, n): n&3 == 0 -> REP STOSD n/4 (EAX = val as is);
// n&2 -> REP STOSB n; else (n&3 == 1 or n&3 == 3 without bit 1, i.e. n&3 == 1)
// REP STOSW n>>1 with AX = val: the last byte is NOT written.
export function memset203A81(m, dst, val, n) {
  if (!(n & 3)) { // [WF] MAIN 0x203A89..0x203A8F -> 0x203AB4..0x203ABD
    for (let i = 0; i < n >>> 2; i++) setU32(m, dst + 4 * i, val);
  } else if (n & 2) { // [WF] MAIN 0x203A91..0x203A9F REP STOSB
    for (let i = 0; i < n; i++) m.setU8(dst + i, val & 0xff);
  } else { // [WF] MAIN 0x203AA5..0x203AAD SHR ECX,1; REP STOSW
    for (let i = 0; i < n >>> 1; i++) m.setU16(dst + 2 * i, val & 0xffff);
  }
}
// 0x203AC3 memcpy(src, dst, n): same size rules (MOVSD / MOVSB / MOVSW n>>1).
// Forward copy; overlapping ranges are copied element by element as the CPU does.
export function memcpy203AC3(m, src, dst, n) {
  const step = !(n & 3) ? 4 : n & 2 ? 1 : 2; // [WF] MAIN 0x203ACC..0x203AF1
  const count = step === 4 ? n >>> 2 : step === 2 ? n >>> 1 : n;
  for (let i = 0; i < count; i++)
    for (let k = 0; k < step; k++) m.setU8(dst + step * i + k, m.u8(src + step * i + k));
}

// 0x1D77E0: per-mission reset of the mission-session globals.
export function run1D77E0(m) {
  gate(m, 0x1d77e0); // [WF] build verdict (verdicts.js): DD 0x1D99B0 identical
  setU32(m, m.g.x214b20, 0); // [WF] MAIN 0x1D77F2
  for (const a of [m.g.x214b24, m.g.x214b25, m.g.x214b26, m.g.x214b27, m.g.x214b28, m.g.x214b29, m.g.x214b2a]) m.setU8(a, 0); // [WF] MAIN 0x1D77F8..0x1D781C
  m.setU8(m.g.x214b2c, 1); // [WF] MAIN 0x1D7822
  m.setU8(m.g.x214b2d, 0); // [WF] MAIN 0x1D7827
  setU32(m, m.g.x214b2e, 0); // [WF] MAIN 0x1D782D
  setU32(m, m.g.x214b32, 0); // [WF] MAIN 0x1D7833
  setU32(m, m.g.x214b36, 0); // [WF] MAIN 0x1D7839
  m.setU8(m.g.x214b2b, 0); // [WF] MAIN 0x1D783F
  m.setU8(m.g.x2093af, 1); // [WF] MAIN 0x1D7845
  m.setU8(m.g.x214b7d, 1); // [WF] MAIN 0x1D784A
  m.setU8(m.g.x214b7b, 1); // [WF] MAIN 0x1D784F
  setU32(m, m.g.x209334, 7); // [WF] MAIN 0x1D7854 (dword store)
  m.setU16(m.g.x214b62, 0); // [WF] MAIN 0x1D785A
  m.setU16(m.g.x20935c, 0x10); // [WF] MAIN 0x1D786C
  m.setU16(m.g.x20935e, 0); // [WF] MAIN 0x1D7866..0x1D7873 (DH = AL ^ AL, DL = 0)
  for (let i = 0; i < 8; i++) setU32(m, m.g.x214aac + 4 * i, 0); // [WF] MAIN 0x1D787C..0x1D788F
  setU32(m, m.g.x214b18, 0); // [WF] MAIN 0x1D789C
  memset203A81(m, m.g.x2146a4, 0, 0x408); // [WF] MAIN 0x1D7891..0x1D78A2 (STOSD x 0x102)
}

// 0x1D97C0(p, unused): copy player record 0 onto record p, queue order code 1.
export function run1D97C0(m, p) {
  p &= 0xffff; // MOV SI,[ESP+0xC] (zero-extended), [WF] MAIN 0x1D97C2..0x1D97C4
  const rec = 0x417 * p;
  // BUILD: stride
  memcpy203AC3(m, m.g.x2124cc, m.g.x2124cc + rec, 0x417); // [WF] MAIN 0x1D97E7..0x1D97F4 (ESI = 0x2124CC, EDI = rec p; 1047 -> MOVSB)
  // BUILD: stride
  const o = m.g.x214604 + 14 * p;
  m.setU16(o + 0x0, 0); // [WF] MAIN 0x1D9804
  m.setU16(o + 0x2, 0); // [WF] MAIN 0x1D980C
  m.setU16(o + 0x4, 0); // [WF] MAIN 0x1D9814
  m.setU16(o + 0xa, 0); // [WF] MAIN 0x1D981C
  m.setU16(o + 0x6, 0); // [WF] MAIN 0x1D9827
  m.setU8(o + 0xc, p & 0xff); // [WF] MAIN 0x1D982F..0x1D9833
  m.setU8(o + 0xd, 1); // [WF] MAIN 0x1D983A
  // BUILD: stride
  m.setU8((m.g.x2124cc + 0xb5) + rec, (p << 3) & 0xff); // [WF] MAIN 0x1D9842..0x1D9849
  // BUILD: stride
  m.setU16((m.g.x2124cc + 0xb7) + rec, m.u16(m.g.x214b5e)); // [WF] MAIN 0x1D984F..0x1D9855
}

// 0x1D9720: player selection; network branch not ported.
export function run1D9720(m, ctx = {}) {
  gate(m, 0x1d9720); // [WF] build verdict (verdicts.js)
  if (m.build.id === "dd") return run1DBA90(m, ctx.net);
  m.setU16(m.g.x214b46, 0); // [WF] MAIN 0x1D972E
  m.setU16(m.g.x214b3c, 1); // [WF] MAIN 0x1D9735 (word)
  if (m.u8(m.g.x214b75) === 1) throw new Unported(0x1d9741, "network game (0x1DE760/0x1DDD10/0x1DE2E0/0x1DDBA0)"); // [WF] MAIN 0x1D973C
  m.setU8(m.g.x214b75, 0); // [WF] MAIN 0x1D97AC
  run1D97C0(m, 0); // [WF] MAIN 0x1D97A6..0x1D97B2
}

// DD 0x1DBA90 (American Revolt counterpart of 0x1D9720). Unlike base it does not
// write the player count (base 0x1D9735 [0x214B3C] := 1) and clears the player
// index only on the single-player path.
// Network game ([0x214B75] == 1, [STATIC] DD 0x1DBA99..0x1DBACD): login 0x1E05C0, me = 0x1E11A0()
// ([0x20C8C0]) into [0x214B46], 0x1DBAF0(me), then the player-record exchange 0x1E0530(me).
// The NetBIOS side (NCBs in DOS memory: ADD NAME, LISTEN, CALL, SEND, RECEIVE) is the transport's; its
// results reach the data region through `net` (environment): { me, peers (8 peer-state bytes as
// 0x1E0CA0 rebuilds them: 2 = me, 1 = live peer), records: { [p]: 0x42D bytes received from p } }.
function run1DBA90(m, net) {
  if (m.u8(m.g.x214b75) === 1) {
    if (!net) throw new Unported(0x1dba99, "network game: no transport (DD 0x1E05C0/0x1E11A0/0x1E0530)");
    netSetup1DBA99(m, net);
    records1E0530(m, net); // [STATIC] DD 0x1DBABB..0x1DBAC3
    return;
  }
  m.setU16(m.g.x214b46, 0); // [WF] DD 0x1DBACE..0x1DBAD2
  m.setU8(m.g.x214b75, 0); // [WF] DD 0x1DBAD9..0x1DBADD
  run1DBAF0(m, 0); // [WF] DD 0x1DBAD0..0x1DBAE3 PUSH 0, PUSH 0, CALL 0x1DBAF0
}
// First half of the network branch (a live transport sends the returned record, then waits for the
// peers' records before records1E0530): login, me, 0x1DBAF0(me). Returns my record (0x42D bytes).
export function netSetup1DBA99(m, net) {
  login1E05C0(m, net); // [STATIC] DD 0x1DBA99
  const me = m.u16(m.dg.d20c8c0); // [STATIC] DD 0x1DBA9E 0x1E11A0 (MOV AX,[0x20C8C0])
  m.setU16(m.g.x214b46, me); // [STATIC] DD 0x1DBAA5
  run1DBAF0(m, me); // [STATIC] DD 0x1DBAAD..0x1DBAB3
  const stride = m.build.player.stride, a = m.g.x2124cc + stride * me;
  return Uint8Array.from({ length: stride }, (_, i) => m.u8(a + i));
}
// DD 0x1E05C0: network login, once ([0x20C8CC] guard). Region writes only ([STATIC] DD 0x1E05C0..0x1E08AD):
// guard and busy flag [0x21A7B0] := 1, the 200-byte order block 0x21DA64 cleared (0x1F43C0), peer table
// cleared, [0x20C8C0] := -1 then the first index whose ADD NAME "SYND<k>" succeeds (transport: net.me),
// LISTEN/CALL until every session is up (NCBs), peer table rebuilt by 0x1E0CA0 (net.peers), own order
// code := 1, busy flag := 0.
function login1E05C0(m, net) {
  if (m.u8(m.dg.d20c8cc) !== 0) return; // [STATIC] DD 0x1E05CA..0x1E05D1
  m.setU8(m.dg.d20c8cc, 1); // [STATIC] DD 0x1E05E5
  m.setU8(m.dg.d21a7b0, 1); // [STATIC] DD 0x1E05EB
  for (let i = 0; i < 0xc8; i++) m.setU8(m.g.x214604 + i, 0); // [STATIC] DD 0x1E05D7..0x1E05F1 memset(0x21DA64, 0, 200)
  for (let k = 0; k < 8; k++) m.setU8(m.dg.d21a7c8 + k, 0); // [STATIC] DD 0x1E05F9..0x1E060B
  m.setU16(m.dg.d20c8c0, net.me & 0xffff); // [STATIC] DD 0x1E061C (-1), 0x1E0678 (the first free name index)
  for (let k = 0; k < 8; k++) m.setU8(m.dg.d21a7c8 + k, net.peers[k] & 0xff); // [STATIC] DD 0x1E0889 0x1E0CA0
  m.setU8(m.g.x214604 + m.build.order.stride * net.me + m.build.order.code, 1); // [STATIC] DD 0x1E088E..0x1E089E
  m.setU8(m.dg.d21a7b0, 0); // [STATIC] DD 0x1E08A6..0x1E08A8
}
// DD 0x1E0530: player-record exchange. For every player d < [0x20C8C2]: if d is me (peer state 2) my
// record goes to every live peer (0x1E0DD0, SEND); if d is a live peer (1) its 0x42D-byte record is
// received into record d (0x1E0F30, RECEIVE). A failed transfer re-LISTENs (0x1E0B30, NCB only).
export function records1E0530(m, net) {
  const n = m.i16(m.dg.d20c8c2), stride = m.build.player.stride;
  for (let d = 0; d < n; d++) { // [STATIC] DD 0x1E0533..0x1E05B9
    if (m.u8(m.dg.d21a7c8 + d) !== 1) continue; // [STATIC] DD 0x1E0592 (me: sends only)
    const r = net.records?.[d];
    if (!r) throw new Unported(0x1e0598, `network record of player ${d} not received`);
    for (let i = 0; i < stride; i++) m.setU8(m.g.x2124cc + stride * d + i, r[i]); // [STATIC] DD 0x1E0598 0x1E0F30 RECEIVE into record d
  }
}
// DD 0x1DBAF0(p, unused) (counterpart of 0x1D97C0): copy player record 0 onto
// record p (stride 0x42D), queue order code 1 in the 25-byte order record p, and
// clear the word at level+4.
function run1DBAF0(m, p) {
  p &= 0xffff; // [WF] DD 0x1DBAF2..0x1DBAF4 (zero-extended word)
  const rec = m.build.player.stride * p; // [WF] DD 0x1DBAF9 IMUL EBX,ESI,0x42D
  memcpy203AC3(m, m.g.x2124cc, m.g.x2124cc + rec, m.build.player.stride); // [WF] DD 0x1DBB04..0x1DBB11 (CALL 0x206B43 = base 0x203AC3, identical)
  const o = m.g.x214604 + m.build.order.stride * p; // [WF] DD 0x1DBB16..0x1DBB1F EDX + 3p*8 = 25p, table 0x21DA64
  m.setU16(o + 0x9, 0); // [WF] DD 0x1DBB23 [0x21DA6D]
  m.setU16(o + 0xb, 0); // [WF] DD 0x1DBB2B [0x21DA6F]
  m.setU16(o + 0xd, 0); // [WF] DD 0x1DBB33 [0x21DA71]
  m.setU8(o + 0x8, 1); // [WF] DD 0x1DBB3B [0x21DA6C] := 1 (order code)
  setU32(m, o + 0xf, 0); // [WF] DD 0x1DBB48 [0x21DA73] dword
  m.setU8((m.g.x2124cc + 0xb5) + rec, (p << 3) & 0xff); // [WF] DD 0x1DBB4F..0x1DBB56 [0x21B581]
  m.setU16((m.g.x2124cc + 0xb7) + rec, m.u16(m.g.x214b5e)); // [WF] DD 0x1DBB5C..0x1DBB62 [0x21B583]
  m.setU16(m.g.x218138 + 4, 0); // [WF] DD 0x1DBB69..0x1DBB6B [0x2219BC] = level block + 4
}

// 0x1CECD0(list): free every loaded record (slot = 0; +0x24 and +0x2A stay).
function free1CECD0(m, ctx, list, freed) {
  for (let rec = list; u32(m, rec + 0x1c) !== 0; rec += 0x2c) { // [WF] MAIN 0x1CECDA / 0x1CED2A..0x1CED31
    const slot = u32(m, rec + 0x1c);
    if (u32(m, slot) === 0) continue; // [WF] MAIN 0x1CECE0..0x1CECE7
    if (m.u8(rec + 0x28) & 1) {
      // [WF] MAIN 0x1CECEF..0x1CED0A DPMI 0x101 free (int386 regs on the dead stack only)
      ctx?.ail?.dosFree?.(m.u16(rec + 0x2a));
    } else {
      setU32(m, m.g.x207f20, (u32(m, m.g.x207f20) - u32(m, rec + 0x24)) >>> 0); // [WF] MAIN 0x1CED75..0x1CED82 (0x1CED70)
      freed.heap = true; // [WF] MAIN 0x1CED88 CALL 0x1F1441 Watcom nfree: state is an input
    }
    setU32(m, slot, 0); // [WF] MAIN 0x1CED21..0x1CED24
  }
}

// 0x1D9010: free the mission files (+ sound-0 when sound is on).
export function run1D9010(m, ctx) {
  const freed = { heap: false };
  free1CECD0(m, ctx, m.g.x207f38, freed); // [WF] MAIN 0x1D9010..0x1D9015
  free1CECD0(m, ctx, m.g.x208174, freed); // [WF] MAIN 0x1D901D..0x1D9022 (empty list in the EXE image)
  if (m.u8(m.g.x214b7a)) { // [WF] MAIN 0x1D9027..0x1D9032
    if (m.u8(m.g.x214b7a)) ctx?.ail?.releaseSamples?.(u32(m, m.g.x215e1c)); // [WF] MAIN 0x1ECA70..0x1ECA81 (AIL 0x1F03F7)
    free1CECD0(m, ctx, m.g.x2080f0, freed); // [WF] MAIN 0x1D9039..0x1D903E
  }
  if (freed.heap) {
    const after = ctx?.brackets?.heapAfterFree;
    if (!after) throw new Unported(at(m, 0x1f1441, 0x1f4421), "Watcom nfree heap state not supplied (ctx.brackets.heapAfterFree)");
    for (const [a, v] of Object.entries(after)) setU32(m, Number(a), v);
  }
}

// 0x1EF970: stop the current song.
export function run1EF970(m, ctx) {
  if (!m.u8(m.g.x214b79) || !m.u8(m.g.x214b7d)) return; // [WF] MAIN 0x1EF971..0x1EF981
  const song = (m.u8(m.g.x20fc1c) << 24) >> 24; // [WF] MAIN 0x1EF983..0x1EF98B (JL on signed byte)
  if (song < 0) return;
  ctx?.ail?.stopSequence?.(u32(m, m.g.x215e5c), u32(m, m.g.x215e3c + 4 * song)); // [WF] MAIN 0x1EF98D..0x1EF99F (AIL 0x1F04AB)
  m.setU8(m.g.x20fc1c, 0xff); // [WF] MAIN 0x1EF9A4..0x1EF9A9
}

// Segment 0x1C4319 -> 0x1C432C.
export function missionExitTail(m, ctx) {
  gate(m, 0x1c4319); // [WF] build verdict (verdicts.js): DD 0x1C5B72..0x1C5B85, 0x1F2950, 0x1DB1B0 identical
  if (m.u8(m.g.x214b79)) run1EF970(m, ctx); // [WF] MAIN 0x1C4319..0x1C4322
  run1D9010(m, ctx); // [WF] MAIN 0x1C4327
}
