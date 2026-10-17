import { test } from "node:test";
import assert from "node:assert/strict";
import { NetSession, linkPair } from "../src/game/net/session.js";

const settle = () => new Promise((r) => setTimeout(r, 5));
async function star(n) {
  const host = new NetSession({ host: true });
  const all = [host], links = [];
  for (let i = 1; i < n; i++) { const [a, b] = linkPair(); const j = new NetSession({ host: false }); host.addJoiner(a); j.connect(b); all.push(j); links.push(a); }
  await settle();
  return { host, all, links };
}

test("joiners get 1, 2, ... in arrival order; login waits for start", async () => {
  const { host, all } = await star(3);
  assert.deepEqual(all.map((s) => s.me), [0, 1, 2]);
  assert.equal(all[1].login(), null);
  host.start();
  await settle();
  assert.deepEqual(all[2].login(), { me: 2, peers: [1, 1, 2, 0, 0, 0, 0, 0] });
});

test("records and slots are relayed through the host to every other player", async () => {
  const { host, all } = await star(3);
  host.start();
  await settle();
  all.forEach((s, i) => s.sendRecord([i, i, i]));
  await settle();
  for (const [i, s] of all.entries()) {
    const r = s.records();
    assert.deepEqual(Object.keys(r).map(Number), [0, 1, 2].filter((p) => p !== i));
    for (const [p, bytes] of Object.entries(r)) assert.deepEqual([...bytes], [+p, +p, +p]);
  }
  all[0].sendSlot(5, [1]); all[1].sendSlot(5, [2]);
  await settle();
  assert.ok(all[2].slots({ key: 5 })); // player 2 has both peers' slots
  assert.equal(all[0].slots({ key: 5 }), null); // player 0 still waits for player 2's
  all[2].sendSlot(5, [3]);
  await settle();
  for (const s of all) assert.ok(s.slots({ key: 5 }));
});

test("a closed link marks the player gone everywhere; a joiner cannot speak for another", async () => {
  const { host, all, links } = await star(3);
  host.start();
  await settle();
  all[1].links.get(0).send({ t: "rec", from: 2, bytes: [9] }); // claims to be player 2
  await settle();
  assert.deepEqual([...all[2].recordsOf.keys()], [1]); // relayed as player 1's, not as player 2's
  assert.deepEqual([...host.recordsOf.get(1)], [9]); // the host files it under the sender
  links[0].close(); // player 1's link
  await settle();
  assert.deepEqual(all[2].peers().slice(0, 3), [1, 0, 2]);
  assert.deepEqual(host.peers().slice(0, 3), [2, 0, 1]);
});
