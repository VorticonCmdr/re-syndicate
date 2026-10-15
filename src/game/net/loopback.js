// In-process NetBIOS stand-in for src/engine/sim/net.js: n players, one
// session per pair, SEND/RECEIVE as FIFO queues. For tests and local
// hot-seat experiments; not a model of NetBIOS timing. [WF] interface.
//
// options.selfEstablished: what established(me) reports. The original counts
// NCB [me] in 0x1D9540 too, and its state depends on whether that NCB carried
// a successful CALL during login (UNKNOWN_NET_SELF_NCB, drafts/multiplayer/PROTOCOL.md).
// Default true, so a 2-player game counts 2 and does not trip the
// "alone -> order code 2" rule.
export function createLoopback(n, options = {}) {
  const selfEstablished = options.selfEstablished ?? true;
  const queues = new Map(); // "from>to" -> [Uint8Array]
  const open = new Set(); // "a-b" with a < b
  const key = (a, b) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) open.add(key(a, b));
  const q = (from, to) => {
    const k = `${from}>${to}`;
    if (!queues.has(k)) queues.set(k, []);
    return queues.get(k);
  };
  const log = [];
  function endpoint(me) {
    const pending = new Set(); // NCBs whose CMD_CPLT the game set to 0xFF
    return {
      me,
      log: (text) => log.push(`[${me}] ${text}`),
      established: (p) => (p === me ? selfEstablished : open.has(key(me, p)) && !pending.has(p)),
      completion: () => 0,
      send(p, bytes) {
        if (p === me || !open.has(key(me, p))) return 0x18; // NetBIOS 0x18: session ended abnormally
        q(me, p).push(Uint8Array.from(bytes));
        return 0;
      },
      receive(p) {
        const box = q(p, me);
        if (box.length) return { retcode: 0, bytes: box.shift() }; // data sent before a hang-up is still delivered
        if (!open.has(key(me, p))) return { retcode: 0x0a, bytes: new Uint8Array(0) }; // 0x0A: session closed
        return null;
      },
      clearSession: (p) => open.delete(key(me, p)),
      markPending: (p) => pending.add(p),
      listen: () => {},
      cancel: () => {},
      hangUp: (p) => open.delete(key(me, p)),
      deleteName: () => {},
    };
  }
  return { endpoint, log, queues };
}

// Runs one network-orders pass (src/engine/sim/net.js netOrders) for every
// peer in the same thread, round-robin, resuming each one whose RECEIVE was
// pending. peers: [{ machine, ctx }] with ctx.net = endpoint(i).
export function runLockstep(peers, netOrders, limit = 10000) {
  const its = peers.map(({ machine, ctx }) => netOrders(machine, ctx));
  const done = its.map(() => false);
  for (let round = 0; round < limit; round++) {
    let progress = false;
    for (let i = 0; i < its.length; i++) {
      if (done[i]) continue;
      if (its[i].next().done) done[i] = true;
      progress = true;
    }
    if (!progress) return round;
  }
  throw new Error("lockstep did not settle (deadlock)");
}
