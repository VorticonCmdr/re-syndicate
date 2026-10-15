// Sketch: browser transport for src/engine/sim/net.js over RTCDataChannel
// (one ordered, reliable channel per peer = one NetBIOS session). Signalling
// (offer/answer exchange) is the host's job and not covered here. Untested.
//
// The original spins in RECEIVE; a browser cannot. Drive the pass with the
// generator (netOrders) and resume it when a message arrives:
//   const it = netOrders(machine, ctx);
//   const pump = () => { for (let r = it.next(); !r.done; r = it.next()) { transport.onData(r.value, pump); return; } done(); };
export class WebRtcNet {
  // channels: Map<playerIndex, RTCDataChannel> (already open), me: own index.
  constructor(me, channels) {
    this.me = me;
    this.channels = channels;
    this.inbox = new Map();
    this.waiters = new Map();
    this.closed = new Set();
    for (const [p, ch] of channels) {
      ch.binaryType = "arraybuffer";
      ch.onmessage = (e) => {
        this.box(p).push(new Uint8Array(e.data));
        const w = this.waiters.get(p);
        if (w) { this.waiters.delete(p); w(); }
      };
      ch.onclose = () => {
        this.closed.add(p);
        const w = this.waiters.get(p);
        if (w) { this.waiters.delete(p); w(); }
      };
    }
  }
  box(p) {
    if (!this.inbox.has(p)) this.inbox.set(p, []);
    return this.inbox.get(p);
  }
  onData(p, callback) {
    if (this.box(p).length || this.closed.has(p)) callback();
    else this.waiters.set(p, callback);
  }
  // --- ctx.net interface (NCB operations, see net.js)
  established(p) {
    if (p === this.me) return true; // UNKNOWN_NET_SELF_NCB: assumed, see drafts/multiplayer/PROTOCOL.md
    const ch = this.channels.get(p);
    return !!ch && ch.readyState === "open" && !this.closed.has(p);
  }
  completion() { return 0; }
  send(p, bytes) {
    const ch = this.channels.get(p);
    if (!ch || ch.readyState !== "open") return 0x18; // session ended abnormally
    ch.send(bytes);
    return 0;
  }
  receive(p) {
    const box = this.box(p);
    if (box.length) return { retcode: 0, bytes: box.shift() };
    if (this.closed.has(p)) return { retcode: 0x0a, bytes: new Uint8Array(0) }; // session closed
    return null;
  }
  clearSession(p) { this.closed.add(p); }
  markPending(p) { this.closed.add(p); }
  listen() {} // re-accepting a dropped peer needs new signalling
  cancel() {}
  hangUp(p) { this.channels.get(p)?.close(); this.closed.add(p); }
  deleteName() {}
  log(text) { console.debug(text); }
}
