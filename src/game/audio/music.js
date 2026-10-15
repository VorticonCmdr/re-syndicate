// Music: song selection by the original's song byte [0x20FC1C] (= XMI
// sequence index in SYNGAME.XMI), driving the existing XMI worker
// (src/music-worker.js, libADLMIDI + original SAMPLE.AD). [WF] draft.
//
// Part 1 (DOM-free): XMI sequence scan, MusicDriver (ctx.ail hooks),
// deterministic players. Part 2 (browser): WorkerMusicPlayer.
//
// Real-time value that flows back into the simulation:
//   sequenceStatus()  -> MAIN 0x1EFA40 (AIL fn 0xAE, read at 0x1EFA5C), tested
//   == 1 at 0x1EFA5F; 0x1C4040 writes [0x210384] = 0 when it is not 1
//   (0x1C4070 / 0x1C40A3), and 0x1C4610 ends the mission only when
//   [0x210384] == 0 (0x1C4DF5). So the length of songs 3/4 decides the
//   mission-end pass. src/engine/sim/missionstart.js run1C4040 currently
//   throws there (0x1C4059 / 0x1C408C).

// AIL 2.x sequence status codes (lead). The game only distinguishes 1.
export const SEQUENCE_STATUS = Object.freeze({ STOPPED: 0, PLAYING: 1, DONE: 2 });

// Song meanings from the call sites ([WF], drafts/audio/MAP.md section 4).
export const SONGS = Object.freeze({ MISSION: 0, COMBAT: 1, ENDGAME_WIN: 2, MISSION_FAILED: 3, MISSION_WON: 4 });

// Walk XMI EVNT chunks (FORM XDIR / CAT XMID / FORM XMID ... EVNT) and report,
// per sequence, whether it contains an AIL FOR/NEXT loop (controllers 116/117).
// FOR count 0 = endless (AIL convention, lead). Pure function over bytes.
export function xmiSequences(bytes) {
  const be32 = (p) => ((bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3]) >>> 0;
  const tag = (p) => String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]);
  const vlq = (p) => { let v = 0; for (;;) { const c = bytes[p++]; v = (v << 7) | (c & 0x7f); if (!(c & 0x80)) return [v, p]; } };
  const out = [];
  for (let p = 0; p + 8 <= bytes.length; p++) {
    if (tag(p) !== "EVNT") continue;
    const end = p + 8 + be32(p + 4);
    let q = p + 8, loopFor = null, hasNext = false;
    while (q < end) {
      const c = bytes[q];
      if (c < 0x80) { q++; continue; } // delay interval
      const kind = c & 0xf0;
      if (c === 0xff) { const [len, r] = vlq(q + 2); q = r + len; continue; }
      if (c === 0xf0 || c === 0xf7) { const [len, r] = vlq(q + 1); q = r + len; continue; }
      if (kind === 0x90) { q = vlq(q + 3)[1]; continue; } // note on + duration
      if (kind === 0xb0) {
        if (bytes[q + 1] === 116) loopFor ??= bytes[q + 2];
        if (bytes[q + 1] === 117) hasNext = true;
      }
      q += kind === 0xc0 || kind === 0xd0 ? 2 : 3;
    }
    out.push({ index: out.length, loops: loopFor !== null && hasNext, forCount: loopFor });
    p = end - 1;
  }
  return out;
}

// Player interface: start(song, loops) stop() pause() resume() status()
//
// MusicDriver maps the src/ hook calls onto a player. The song byte itself is
// simulation state (the sim writes [0x20FC1C]); the driver only mirrors it.
export class MusicDriver {
  constructor({ player, sequences, log = null }) {
    this.player = player;
    this.sequences = sequences; // xmiSequences(SYNGAME.XMI)
    this.log = log;
    this.song = -1;
  }
  emit(event) { this.log?.(event); }
  start(song) {
    if (song < 0 || song >= this.sequences.length) throw new Error(`no XMI sequence ${song}`);
    this.song = song;
    this.emit({ type: "music-start", song });
    this.player.start(song, this.sequences[song].loops);
  }
  stop() {
    this.emit({ type: "music-stop", song: this.song });
    this.player.stop();
    this.song = -1;
  }
  status() {
    const v = this.player.status() | 0;
    this.emit({ type: "music-status", song: this.song, value: v });
    return v;
  }
  // Resync after loading a snapshot: the machine holds the song byte, but no
  // driver state exists yet. Call once before the first step().
  syncFromMachine(machine) {
    const b = (machine.u8(machine.g.x20fc1c) << 24) >> 24;
    if (b >= 0 && b !== this.song) this.start(b);
  }
  // ctx.ail hooks. src/ uses two shapes for stopSequence: (songIndex) in
  // missionstart.js / screens.js and (driver, handle) in brackets.js 0x1EF970.
  // Both mean "stop the current sequence" here.
  hooks() {
    return {
      startSequence: (song) => this.start(song), // 0x1EF92C (fn 0xAA)
      stopSequence: () => this.stop(), // 0x1EF909 / 0x1EF955 / 0x1EF99F (fn 0xAB)
      pauseSequence: () => this.player.pause(), // 0x1EF9EF (fn 0xAB, byte kept) — no src hook yet
      resumeSequence: () => this.player.resume(), // 0x1EFA2F (fn 0xAD) — no src hook yet
      sequenceStatus: () => this.status(), // 0x1EFA5C (fn 0xAE) — no src hook yet (run1C4040 throws)
    };
  }
}

// Recorded statuses (to be recorded at 0x1EFA5C, like ailStatus at 0x1EC953).
export class RecordedSequencePlayer {
  constructor(statuses, { fallback = null } = {}) { this.queue = [...statuses]; this.fallback = fallback; }
  start() {} stop() {} pause() {} resume() {}
  status() {
    if (this.queue.length) return this.queue.shift();
    if (this.fallback === null) throw new Error("no recorded sequence status left (0x1EFA5C)");
    return this.fallback;
  }
}

// Deterministic: one-shot songs end after durations[song] seconds of host-
// advanced simulation time. durations come from the worker's "info" message
// (libADLMIDI) or a table; this is NOT the original's real-time behaviour.
export class SimClockSequencePlayer {
  constructor(durations) { this.durations = durations; this.now = 0; this.cur = null; }
  advance(seconds) { this.now += seconds; }
  start(song, loops) { this.cur = { end: loops ? Infinity : this.now + this.durations[song], left: null }; }
  stop() { this.cur = null; }
  pause() { if (this.cur && this.cur.left === null) this.cur.left = this.cur.end - this.now; }
  resume() { if (this.cur && this.cur.left !== null) { this.cur.end = this.now + this.cur.left; this.cur.left = null; } }
  status() {
    if (!this.cur) return SEQUENCE_STATUS.STOPPED;
    if (this.cur.left !== null) return SEQUENCE_STATUS.STOPPED; // lead: paused = stopped via fn 0xAB
    return this.now < this.cur.end ? SEQUENCE_STATUS.PLAYING : SEQUENCE_STATUS.DONE;
  }
}

// ---------------------------------------------------------------- browser
// WorkerMusicPlayer: renders each song once with the existing worker
// (message {music, bank, song} -> "info" {duration}, "done" {bytes: WAV}),
// caches the AudioBuffer, plays it on an AudioBufferSourceNode.
// Looping songs (0, 1, 2) loop the whole rendered buffer: the worker renders
// with loops disabled, so the FOR/NEXT points and the tail are approximate.
// Status timing is wall-clock from the start request, so a song that is
// still rendering counts as playing, and playback joins at the elapsed offset.
export class WorkerMusicPlayer {
  constructor(ctx, { xmi, bank, createWorker, destination = ctx.destination, gain = 1 }) {
    this.ctx = ctx;
    this.xmi = xmi; // SYNGAME.XMI bytes of the selected root
    this.bank = bank; // SAMPLE.AD bytes of the same root
    // e.g. () => new Worker(new URL("../../music-worker.js", import.meta.url), { type: "module" })
    this.createWorker = createWorker;
    this.out = new GainNode(ctx, { gain });
    this.out.connect(destination);
    this.cache = new Map(); // song -> Promise<{buffer, duration}>
    this.durations = new Map(); // song -> seconds, known from "info"
    this.cur = null; // { song, loops, t0, left, node }
    this.wallBase = performance.now() / 1000 - ctx.currentTime;
  }
  now() {
    if (this.ctx.state === "running") {
      this.wallBase = performance.now() / 1000 - this.ctx.currentTime;
      return this.ctx.currentTime;
    }
    return performance.now() / 1000 - this.wallBase;
  }
  render(song) {
    if (!this.cache.has(song)) {
      this.cache.set(song, new Promise((resolve, reject) => {
        const w = this.createWorker();
        w.onmessage = async ({ data }) => {
          if (data.type === "info") this.durations.set(song, data.duration);
          else if (data.type === "done") {
            w.terminate();
            try {
              const buffer = await this.ctx.decodeAudioData(data.bytes.buffer.slice(0));
              resolve({ buffer, duration: data.duration });
            } catch (e) { reject(e); }
          } else if (data.type === "error") { w.terminate(); reject(new Error(data.message)); }
        };
        w.postMessage({ music: this.xmi, bank: this.bank, song });
      }));
    }
    return this.cache.get(song);
  }
  prefetch(songs = [0, 1, 3, 4]) { for (const s of songs) this.render(s).catch(() => {}); }
  kill() {
    if (this.cur?.node) { try { this.cur.node.stop(); } catch {} this.cur.node.disconnect(); this.cur.node = null; }
  }
  start(song, loops) {
    this.kill();
    const cur = { song, loops, t0: this.now(), left: null, node: null };
    this.cur = cur;
    this.render(song).then(({ buffer }) => {
      if (this.cur !== cur || cur.left !== null) return;
      this.attach(cur, buffer, this.now() - cur.t0);
    }).catch(() => {});
  }
  attach(cur, buffer, elapsed) {
    const node = new AudioBufferSourceNode(this.ctx, { buffer, loop: cur.loops });
    node.connect(this.out);
    const offset = cur.loops ? elapsed % buffer.duration : elapsed;
    if (!cur.loops && offset >= buffer.duration) return;
    node.start(0, Math.max(0, offset));
    cur.node = node;
  }
  stop() { this.kill(); this.cur = null; }
  pause() { if (this.cur && this.cur.left === null) { this.cur.left = this.now() - this.cur.t0; this.kill(); } }
  resume() {
    const cur = this.cur;
    if (!cur || cur.left === null) return;
    cur.t0 = this.now() - cur.left;
    cur.left = null;
    this.render(cur.song).then(({ buffer }) => { if (this.cur === cur && cur.left === null) this.attach(cur, buffer, this.now() - cur.t0); }).catch(() => {});
  }
  // fn 0xAE as the game sees it at 0x1EFA5C.
  status() {
    const cur = this.cur;
    if (!cur || cur.left !== null) return SEQUENCE_STATUS.STOPPED;
    if (cur.loops) return SEQUENCE_STATUS.PLAYING;
    const d = this.durations.get(cur.song);
    if (d === undefined) return SEQUENCE_STATUS.PLAYING; // still rendering
    return this.now() - cur.t0 < d ? SEQUENCE_STATUS.PLAYING : SEQUENCE_STATUS.DONE;
  }
}
