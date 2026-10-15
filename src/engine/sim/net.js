// Multiplayer (NetBIOS) mission-pass exchange of MAIN, base build (net.c).
// Transcribed statically from the disassembly; there is no live oracle (the
// game talks NetBIOS through INT 5Ch and DOSBox has no NetBIOS), so every
// claim here is [WF] and stays unverified. Protocol notes and addresses:
// drafts/multiplayer/PROTOCOL.md.
//
// In a network game ([0x214B75] != 0) the mission loop calls 0x1D95B0 at
// 0x1C4263 instead of 0x1D9590 + 0x1C9B40. 0x1D95B0 stamps the local order
// record with the RNG word, level word 2 and a turn counter, exchanges the
// 14-byte order records of all players over the NetBIOS sessions (0x1DDA40,
// lockstep: players in index order, the owner sends, everyone else blocks in
// RECEIVE), then executes every player's order (0x1D9A40 for p < [0x214B3C]).
//
// The NCBs live in DOS memory outside the data region, so their state is the
// transport's: ctx.net mirrors the NCB operations the game issues, per NCB
// index p (NCB p carries the session with player p):
//   established(p) -> bool   NCB p: LSN (+2) != 0 and CMD_CPLT (+0x31) != 0xFF
//   completion(p)  -> u8     NCB p CMD_CPLT (+0x31)
//   send(p, bytes) -> u8     SEND 0x94 on NCB p, completed: the final CMD_CPLT (0 = ok)
//   receive(p)     -> null | { retcode, bytes }
//                            RECEIVE 0x95 on NCB p: null while CMD_CPLT is 0xFF
//                            (the original spins), else the final CMD_CPLT and the
//                            received bytes (NCB length +8)
//   clearSession(p)          the game writes NCB p LSN := 0
//   markPending(p)           the game writes NCB p CMD_CPLT := 0xFF
//   listen(p, name)          LISTEN 0x91 no-wait on NCB p, call name padded to 15 with spaces
//   cancel(p)                CANCEL 0x35 (issued on the scratch NCB [0x209086]) of NCB p's command
//   hangUp(p)                HANG UP 0x92 on NCB p
//   deleteName(p, name)      DELETE NAME 0xB1 on NCB p
//   log(text)                optional: the game's printf output (net.c diagnostics)
//   block(p) -> bool         optional: called by the synchronous driver while a
//                            RECEIVE from p is pending (or failed); returns true if it
//                            made progress (e.g. delivered data synchronously)
// Without ctx.net the callers keep throwing Unported exactly as before.
import { order1D9A40 } from "./orders.js";

export class Unported extends Error {
  constructor(address, what = "") {
    super(`unported path at MAIN 0x${address.toString(16).toUpperCase()}${what ? ` (${what})` : ""}`);
    this.address = address;
  }
}
export class NetPending extends Error {
  constructor(p) {
    super(`NetBIOS RECEIVE from player ${p} still pending (MAIN 0x1DDB6E spins until it completes)`);
    this.player = p;
  }
}

// NCB command bytes the game uses (all "no-wait" forms, bit 7 set, then it
// spins on CMD_CPLT), plus the scratch NCB's CANCEL and the 0x7F install check.
export const NCB = Object.freeze({
  CALL: 0x90, // [WF] MAIN 0x1DEC69
  LISTEN: 0x91, // [WF] MAIN 0x1DEB29
  HANG_UP: 0x92, // [WF] MAIN 0x1DEFB3
  SEND: 0x94, // [WF] MAIN 0x1DEDE8
  RECEIVE: 0x95, // [WF] MAIN 0x1DEE67
  ADD_NAME: 0xb0, // [WF] MAIN 0x1DE954
  DELETE_NAME: 0xb1, // [WF] MAIN 0x1DEAA4
  CANCEL: 0x35, // [WF] MAIN 0x1DEF23 (wait form, on the scratch NCB)
  INVALID: 0x7f, // [WF] MAIN 0x1DE78F install check: expects RETCODE 3
});
export const RECORD_SIZE = 14; // [WF] MAIN 0x1DDA9F push 0xE

const s16 = (v) => (v << 16) >> 16;

function base(m, where) {
  if (m.build.id !== "base") throw new Unported(where, `network path, build ${m.build.id} not transcribed`);
}
const record = (m, p) => m.g.x214604 + m.build.order.stride * p;

// "%s%d" with the string at [0x209074] ("SYND"): the NetBIOS name of player p.
export function playerName(m, p) {
  let s = "";
  for (let a = m.g.x209074; m.u8(a) !== 0 && s.length < 16; a++) s += String.fromCharCode(m.u8(a)); // [WF] MAIN 0x1DDAD0 push 0x209074
  return s + String(p); // [WF] MAIN 0x1DDADC push 0x2076B4 "%s%d"
}

// MAIN 0x1D9540: number of NCBs p < [0x214B3C] with a session that is not busy.
export function run1D9540(m, net) {
  const n = m.i16(m.g.x214b3c); // [WF] MAIN 0x1D9542
  let count = 0;
  for (let p = 0; p < n; p = (p + 1) & 0xffff) // [WF] MAIN 0x1D9570..0x1D957A (MOVZX index vs MOVSX count)
    if (net.established(p)) count++; // [WF] MAIN 0x1D9558..0x1D956E (LSN != 0, CMD_CPLT != 0xFF)
  m.setU16(m.g.x214b3c, n & 0xffff); // [WF] MAIN 0x1D957E (writes back the unchanged count)
  return count & 0xffff;
}

// MAIN 0x1DE2E0: refresh the connected flags [0x211F60 + p] from the NCBs;
// returns how many sessions became connected.
export function run1DE2E0(m, net) {
  const n = m.i16(m.g.x214b3c), me = m.i16(m.g.x214b46);
  let count = 0;
  for (let p = 0; p < n; p = (p + 1) & 0xffff) { // [WF] MAIN 0x1DE358..0x1DE366
    if (!net.established(p)) { m.setU8(m.g.x211f60 + p, 0); continue; } // [WF] MAIN 0x1DE2FC..0x1DE308 -> 0x1DE34A
    if (m.u8(m.g.x211f60 + p) !== 0 || p === me) continue; // [WF] MAIN 0x1DE30A..0x1DE31C
    const c = net.completion(p); // [WF] MAIN 0x1DE31E
    if (c !== 0) net.log?.(`-----NET error net.c[266] ${c} 0x${c.toString(16)}-----\n`); // [WF] MAIN 0x1DE326..0x1DE338 (0x1DF290, line 0x10A)
    m.setU8(m.g.x211f60 + p, 1); // [WF] MAIN 0x1DE345..0x1DE351
    count++; // [WF] MAIN 0x1DE347
  }
  return count;
}

// MAIN 0x1DEE40 with nowait = 0, as a generator step: one RECEIVE into the
// order record of p. Yields while the NCB is pending. Returns the s16 result
// (received length, or -CMD_CPLT).
function* receive1DEE40(m, net, p, dest) {
  let r;
  while ((r = net.receive(p)) === null) yield p; // [WF] MAIN 0x1DEE90..0x1DEE99 spin on CMD_CPLT == 0xFF
  const max = m.u16(m.g.x211f68); // [WF] MAIN 0x1DEE56: NCB length = [0x211F68] (receive buffer size)
  const bytes = r.bytes ?? new Uint8Array(0);
  const len = bytes.length < max ? bytes.length : max; // NetBIOS never returns more than the NCB length
  for (let k = 0; k < len; k++) m.setU8(dest + k, bytes[k]); // [WF] MAIN 0x1DEE9B..0x1DEECB (copied before the status test)
  if (r.retcode !== 0) { // [WF] MAIN 0x1DEECE..0x1DEED4
    net.log?.(`-----NET error net.c[608] ${r.retcode} 0x${r.retcode.toString(16)}-----\n`); // [WF] MAIN 0x1DEEDB (line 0x260)
    return s16(-r.retcode); // [WF] MAIN 0x1DEEF1..0x1DEEF7
  }
  return s16(len); // [WF] MAIN 0x1DEEFD word NCB +8
}

// MAIN 0x1DDA40: the per-pass record exchange (generator; yields the player
// index whose RECEIVE is pending).
export function* exchange1DDA40(m, net) {
  run1DE2E0(m, net); // [WF] MAIN 0x1DDA47
  const me = m.i16(m.g.x214b46);
  for (let p = 0; p < m.i16(m.g.x214b3c); p = (p + 1) & 0xffff) { // [WF] MAIN 0x1DDB7B..0x1DDB8F ([ESP+0x14] word)
    if (p === me) { // [WF] MAIN 0x1DDA5C..0x1DDA65
      for (let d = 0; d < m.i16(m.g.x214b3c); d++) { // [WF] MAIN 0x1DDA6B..0x1DDB2C (signed word compare)
        if (m.u8(m.g.x211f60 + d) !== 1) continue; // [WF] MAIN 0x1DDA80
        const rec = m.slice(record(m, me), RECORD_SIZE); // [WF] MAIN 0x1DDA8D..0x1DDAA3 (0x214604 + 14 me, length 0xE)
        const rc = net.send(d, Uint8Array.from(rec)); // [WF] MAIN 0x1DDAC2 -> 0x1DED90 (SEND, waits)
        if (rc !== 0) net.log?.(`-----NET error net.c[585] ${rc} 0x${rc.toString(16)}-----\n`); // [WF] MAIN 0x1DEE14..0x1DEE25 (line 0x249)
        if (rc === 0) continue; // [WF] MAIN 0x1DDACA TEST AX,AX (AX = -CMD_CPLT)
        net.clearSession(d); // [WF] MAIN 0x1DDAD5..0x1DDAE1 NCB d LSN := 0
        net.listen(d, playerName(m, d)); // [WF] MAIN 0x1DDAE6..0x1DDB0F 0x1DEB10(ncb d, "SYND<d>", nowait 1, rto 0, sto 0)
        m.setU8(m.g.x211f60 + d, 0); // [WF] MAIN 0x1DDB14..0x1DDB19
      }
    } else if (m.u8(m.g.x211f60 + p) === 1) { // [WF] MAIN 0x1DDB31..0x1DDB38
      // [WF] MAIN 0x1DDB3C..0x1DDB79: RECEIVE into 0x214604 + 14p until the result is > 0 (JLE loops)
      for (;;) {
        const r = yield* receive1DEE40(m, net, p, record(m, p));
        if (r > 0) break;
        yield p; // a failed RECEIVE is reissued at once by the original; let the host see it
      }
    }
  }
}

// MAIN 0x1D95B0: network orders (generator form; yields while a RECEIVE is pending).
export function* netOrders(m, ctx) {
  base(m, 0x1d95b0);
  const net = ctx.net;
  const me = m.i16(m.g.x214b46); // [WF] MAIN 0x1D95B9
  const rec = record(m, me);
  m.setU16(rec + 6, m.level.u16(0)); // [WF] MAIN 0x1D95C9..0x1D95D0 word [0x218138] (RNG) -> +6
  m.setU16(rec + 8, m.level.u16(2)); // [WF] MAIN 0x1D95D8..0x1D95DF word [0x21813A] -> +8
  m.setU16(rec + 0xa, (m.u16(rec + 0xa) + 1) & 0xffff); // [WF] MAIN 0x1D95E7..0x1D95F2 game turn +1
  if (run1D9540(m, net) === 1) m.setU8(rec + m.build.order.code, 2); // [WF] MAIN 0x1D95FA..0x1D9615 alone: order code 2 (leave)
  yield* exchange1DDA40(m, net); // [WF] MAIN 0x1D961D
  for (let p = 0; p < m.i16(m.g.x214b3c); p = (p + 1) & 0xffff) // [WF] MAIN 0x1D9622..0x1D963E
    order1D9A40(m, ctx, p); // [WF] MAIN 0x1D9627
  // [WF] MAIN 0x1D9640..0x1D970D: with [0x2122F7] set, prints "%01d(player) -- %05d(seed) --
  // %05d(game turn)." per connected player into the screen buffer, then 0x1D11B0. EDI is 0 there, so
  // [0x2122F7] alone selects it. Presentation, not transcribed.
  if (m.u8(m.g.x2122f7) !== 0) throw new Unported(0x1d9657, "network seed/turn overlay ([0x2122F7])");
}

// The debug overlay's text, for hosts that want to show it ([WF] MAIN 0x1D9682..0x1D96CE):
// connected players only, record +6 (seed) and +0xA (turn).
export function overlayLines(m, net) {
  const out = [];
  for (let p = 0; p < m.i16(m.g.x214b3c); p++) {
    if (!net.established(p)) continue;
    const r = record(m, p), pad = (v) => String(v).padStart(5, "0");
    out.push(`${p}(player) -- ${pad(m.u16(r + 6))}(seed) -- ${pad(m.u16(r + 0xa))}(game turn).`);
  }
  return out;
}

// Synchronous driver for the mission loop (step.js passHead). A pending or
// failed RECEIVE calls net.block(p); with no block hook, or when it reports no
// progress, NetPending is thrown (the original would spin forever; the state is
// then mid-pass, so a host that cannot block must use netOrders() instead).
export function run1D95B0(m, ctx) {
  const it = netOrders(m, ctx);
  for (let r = it.next(); !r.done; r = it.next()) {
    if (!ctx.net.block || !ctx.net.block(r.value)) throw new NetPending(r.value);
  }
}

// MAIN 0x1DE370(p): player p leaves (order code 2 in a network game, 0x1D9BB2).
export function leave1DE370(m, ctx, p) {
  base(m, 0x1de370);
  const net = ctx.net, me = m.i16(m.g.x214b46);
  if (p === me) { // [WF] MAIN 0x1DE379..0x1DE387
    for (let i = 0; i < m.i16(m.g.x214b3c); i++) { // [WF] MAIN 0x1DE38D..0x1DE42D
      if (i === me) continue; // [WF] MAIN 0x1DE394..0x1DE39D
      if (net.established(i)) { net.cancel(i); net.hangUp(i); } // [WF] MAIN 0x1DE3BF..0x1DE3EE
      else net.cancel(i); // [WF] MAIN 0x1DE3F5..0x1DE416
    }
    net.deleteName(me, playerName(m, me)); // [WF] MAIN 0x1DE433..0x1DE47A 0x1DEA00(ncb me, "SYND<me>")
    return;
  }
  net.cancel(p); // [WF] MAIN 0x1DE4A8
  net.hangUp(p); // [WF] MAIN 0x1DE4C1
  net.clearSession(p); // [WF] MAIN 0x1DE4C6..0x1DE4CD LSN := 0
  m.setU8(m.g.x211f60 + p, 0); // [WF] MAIN 0x1DE4D2..0x1DE4D4
  net.markPending(p); // [WF] MAIN 0x1DE4DA..0x1DE4E4 CMD_CPLT := 0xFF
}
