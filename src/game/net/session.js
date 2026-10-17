// Live American Revolt network session (browser multiplayer): the runtime's `game.net` transport
// (interface in src/game/net/hub.js) over message links, star topology. The host is player 0 and
// relays every message; joiners get 1, 2, ... in the order they connect. A link is
//   { send(msg), onMessage(cb), onClose(cb) }   (JSON-serialisable messages, in order, reliable)
// so the same session runs over PeerJS data channels (peer.js) or in-memory links (tests).
// Messages: hello (joiner -> host), welcome { me } (host -> joiner), start { n } (host -> all),
// rec { from, bytes } (player record after the login), slot { from, key, bytes } (25-byte order
// slot of mission pass `key`), gone { p } (a player's link closed or it left the mission).
export class NetSession {
  constructor({ host }) {
    this.host = host;
    this.me = host ? 0 : null;
    this.n = null; // fixed when the host starts the game
    this.links = new Map(); // host: player -> link; joiner: 0 -> the host's link
    this.recordsOf = new Map();
    this.slotsOf = new Map(); // key -> Map(p -> bytes)
    this.gone = new Set();
    this.listeners = new Set();
  }
  onChange(cb) { this.listeners.add(cb); return () => this.listeners.delete(cb); }
  changed() { for (const cb of this.listeners) cb(this); }
  // host: a joiner's link (index = arrival order)
  addJoiner(link) {
    if (!this.host || this.n !== null) { link.send({ t: "full" }); return null; }
    const p = this.links.size + 1;
    if (p > 7) { link.send({ t: "full" }); return null; }
    this.links.set(p, link);
    link.onMessage((msg) => this.receive({ ...msg, from: p, ...(msg.t === "gone" ? { p } : {}) })); // a joiner speaks only for itself
    link.onClose(() => this.lost(p));
    link.send({ t: "welcome", me: p });
    this.changed();
    return p;
  }
  // joiner: the link to the host
  connect(link) {
    this.links.set(0, link);
    link.onMessage((msg) => this.receive(msg));
    link.onClose(() => this.lost(0));
    link.send({ t: "hello" });
  }
  players() { return this.host ? this.links.size + 1 : this.n; }
  start() { // host: fix the player count (the MULTI PLAYER screen's count must match)
    if (!this.host) throw new Error("only the host starts");
    this.n = this.links.size + 1;
    this.broadcast({ t: "start", n: this.n });
    this.changed();
  }
  broadcast(msg, except = -1) { for (const [p, l] of this.links) if (p !== except) l.send(msg); }
  receive(msg) {
    switch (msg.t) {
      case "welcome": this.me = msg.me; break;
      case "start": this.n = msg.n; break;
      case "rec": this.recordsOf.set(msg.from, Uint8Array.from(msg.bytes)); break;
      case "slot": {
        if (!this.slotsOf.has(msg.key)) this.slotsOf.set(msg.key, new Map());
        this.slotsOf.get(msg.key).set(msg.from, Uint8Array.from(msg.bytes));
        break;
      }
      case "gone": this.gone.add(msg.p); break;
      default: break;
    }
    if (this.host && (msg.t === "rec" || msg.t === "slot" || msg.t === "gone")) this.broadcast(msg, msg.from); // relay
    this.changed();
  }
  lost(p) {
    this.gone.add(p);
    if (this.host) this.broadcast({ t: "gone", p });
    this.changed();
  }
  live() { return this.n === null ? [] : [...Array(this.n).keys()].filter((p) => p !== this.me && !this.gone.has(p)); }
  peers() { return Array.from({ length: 8 }, (_, p) => (p === this.me ? 2 : this.n !== null && p < this.n && !this.gone.has(p) ? 1 : 0)); }
  send(msg) { if (this.host) this.broadcast(msg); else this.links.get(0)?.send(msg); }

  // ---- the runtime's transport interface (hub.js)
  login() { return this.n !== null && this.me !== null ? { me: this.me, peers: this.peers() } : null; }
  sendRecord(bytes) { const b = [...bytes]; this.recordsOf.set(this.me, Uint8Array.from(b)); this.send({ t: "rec", from: this.me, bytes: b }); }
  records() {
    const out = {};
    for (const p of this.live()) { const r = this.recordsOf.get(p); if (!r) return null; out[p] = r; }
    return out;
  }
  sendSlot(key, bytes) { this.send({ t: "slot", from: this.me, key, bytes: [...bytes] }); }
  slots({ key }) {
    const got = this.slotsOf.get(key), out = {};
    for (const p of this.live()) { const s = got?.get(p); if (!s) return null; out[p] = s; }
    if (got) for (const k of this.slotsOf.keys()) if (k < key - 4) this.slotsOf.delete(k); // old passes
    return { slots: out, peers: this.peers() };
  }
  leave() { this.send({ t: "gone", from: this.me, p: this.me }); }
  drop(p) { this.gone.add(p); }
}

// In-memory link pair (tests).
export function linkPair() {
  const mk = () => ({ inbox: [], cbs: [], closeCbs: [], peer: null });
  const a = mk(), b = mk();
  a.peer = b; b.peer = a;
  const link = (self) => ({
    send(msg) { const t = self.peer; const copy = JSON.parse(JSON.stringify(msg)); queueMicrotask(() => t.cbs.forEach((cb) => cb(copy))); },
    onMessage(cb) { self.cbs.push(cb); },
    onClose(cb) { self.closeCbs.push(cb); },
    close() { self.closeCbs.forEach((cb) => cb()); self.peer.closeCbs.forEach((cb) => cb()); },
  });
  return [link(a), link(b)];
}
