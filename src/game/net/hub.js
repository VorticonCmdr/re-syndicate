// In-memory network for American Revolt multiplayer (tests, hot-seat experiments): n endpoints,
// each implementing the runtime's `game.net` transport interface (src/game/runtime.js netSource):
//   login()                -> { me, peers[8] } once every endpoint has joined, else null
//   sendRecord(bytes)         my player record (0x42D bytes) after the login (0x1E0530 SEND)
//   records()              -> { [p]: bytes } once every other live player's record arrived, else null
//   sendSlot(key, bytes)      my 25-byte order slot at the exchange 0x1E04F0 of mission pass `key`
//   slots({ key })         -> { slots: { [p]: bytes }, peers[8] } once every other live player's slot
//                             for that key arrived, else null
//   leave() / drop(p)         a player left (order code 2): the others see peer state 0 from then on
// Peer states as 0x1E0CA0 rebuilds them from the NCB states: 2 = me, 1 = live peer, 0 = none or gone.
// The live transport (PeerJS) implements the same interface over data channels.
export class Hub {
  constructor(n) {
    if (!(n >= 2 && n <= 8)) throw new Error(`Hub: 2..8 players, not ${n}`);
    this.n = n;
    this.joined = new Set();
    this.gone = new Set();
    this.recordsOf = new Map(); // p -> bytes
    this.slotsOf = new Map(); // key -> Map(p -> bytes)
    this.endpoints = Array.from({ length: n }, (_, me) => this.endpoint(me));
  }
  peers(me) { return Array.from({ length: 8 }, (_, p) => (p === me ? 2 : p < this.n && !this.gone.has(p) ? 1 : 0)); }
  live(me) { return [...Array(this.n).keys()].filter((p) => p !== me && !this.gone.has(p)); }
  endpoint(me) {
    const hub = this;
    return {
      me,
      login() { hub.joined.add(me); return hub.joined.size === hub.n ? { me, peers: hub.peers(me) } : null; },
      sendRecord(bytes) { hub.recordsOf.set(me, Uint8Array.from(bytes)); },
      records() {
        const out = {};
        for (const p of hub.live(me)) { const r = hub.recordsOf.get(p); if (!r) return null; out[p] = r; }
        return out;
      },
      sendSlot(key, bytes) {
        if (!hub.slotsOf.has(key)) hub.slotsOf.set(key, new Map());
        hub.slotsOf.get(key).set(me, Uint8Array.from(bytes));
      },
      slots({ key }) {
        const got = hub.slotsOf.get(key);
        const out = {};
        for (const p of hub.live(me)) { const s = got?.get(p); if (!s) return null; out[p] = s; }
        return { slots: out, peers: hub.peers(me) };
      },
      leave() { hub.gone.add(me); },
      drop(p) { hub.gone.add(p); },
    };
  }
}
