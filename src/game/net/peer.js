// PeerJS adapter for NetSession (session.js): WebRTC data channels, signalling through a PeerJS
// server (default: the public PeerJS cloud broker; pass { host, port, path, secure } for a
// self-hosted peerjs-server). Browser only.
import { Peer } from "peerjs";
import { NetSession } from "./session.js";

const OPTIONS = { reliable: true, serialization: "json" };
const linkOf = (conn) => ({
  send: (msg) => conn.send(msg),
  onMessage: (cb) => conn.on("data", cb),
  onClose: (cb) => { conn.on("close", cb); conn.on("error", cb); },
});

// Host: resolves with { session, id } once the PeerJS id is assigned; joiners connect to `id`.
export function hostSession(server = {}) {
  return new Promise((resolve, reject) => {
    const peer = new Peer(undefined, server);
    const session = new NetSession({ host: true });
    session.peer = peer;
    peer.on("open", (id) => resolve({ session, id }));
    peer.on("error", (e) => reject(e));
    peer.on("connection", (conn) => conn.on("open", () => session.addJoiner(linkOf(conn))));
  });
}
// Joiner: resolves with the session once the link to the host is open.
export function joinSession(hostId, server = {}) {
  return new Promise((resolve, reject) => {
    const peer = new Peer(undefined, server);
    const session = new NetSession({ host: false });
    session.peer = peer;
    peer.on("error", (e) => reject(e));
    peer.on("open", () => {
      const conn = peer.connect(hostId, OPTIONS);
      conn.on("open", () => { session.connect(linkOf(conn)); resolve(session); });
      conn.on("error", (e) => reject(e));
    });
  });
}
