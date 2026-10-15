// [WF] DRAFT (drafts/integrate2): save-file providers for the load/save screen
// (menus.js 0x1EC380 / 0x1EC450 / 0x1EC570). The game reads and writes
// c:/synd/save/NN.gam synchronously, so every provider answers from memory:
//   memorySaves()       Node / tests: a Map slot -> bytes (menus.js)
//   indexedDbSaves()    browser: the 10 slots are preloaded from IndexedDB
//                       before the game starts; a write updates the Map at
//                       once and is stored asynchronously (write-through).
// The bytes are the exact file image (28,247 bytes, no header), so a save can
// be exported to / imported from a DOS install unchanged.
import { memorySaves, savePath } from "../engine/frontend/menus.js";

export { memorySaves };
const SLOTS = 10;

function request(r) {
  return new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
}
// pathOf: the build's save path (Syndicate c:/synd/save/NN.gam, American Revolt c:/synd/save2/NN.gam,
// src/engine/frontend/ddsave.js); it is the storage key, so the two games keep separate slots.
export async function indexedDbSaves({ name = "syndicate-port", store = "saves", idb = globalThis.indexedDB, pathOf = savePath } = {}) {
  const saves = memorySaves();
  let db = null;
  try {
    if (!idb) throw new Error("no indexedDB in this environment");
    const open = idb.open(name, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(store);
    db = await request(open);
    const os = db.transaction(store, "readonly").objectStore(store);
    const reqs = Array.from({ length: SLOTS }, (_, slot) => request(os.get(pathOf(slot)))); // all issued while the transaction is active
    (await Promise.all(reqs)).forEach((v, slot) => { if (v) saves.map.set(slot, new Uint8Array(v)); });
  } catch (e) {
    db = null; // storage blocked (private window, previews): saves last for this session only
    console.warn("IndexedDB saves unavailable:", e);
  }
  const write = saves.write;
  saves.write = (slot, bytes) => {
    write(slot, bytes);
    if (db) {
      try { db.transaction(store, "readwrite").objectStore(store).put(Uint8Array.from(bytes), pathOf(slot)); } catch (e) { console.warn("save not stored:", e); }
    }
    return true;
  };
  saves.persistent = db !== null;
  return saves;
}
