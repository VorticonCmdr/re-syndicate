// Digital sound core: AIL digital-driver emulation for the port. [WF] draft.
// DOM-free and time-free: it turns the simulation's driver calls (ctx.ail
// hooks from passhead.js 0x1EC920, title.js / screens.js 0x1EC860,
// missionstart.js / brackets.js bank load and release) into play events on a
// "voice" adapter, and answers the status query from that voice.
//
// The ONLY value that flows back into the simulation is sampleStatus()
// (MAIN 0x1EC953, AIL fn 0x7C), and the sim only tests it for == 3
// (0x1EC956). Everything else is output. See drafts/audio/NOTES.md.
import { soundTable, voc } from "../../decoders/audio.js";

// AIL 2.x DAC status codes (lead). 2 and 3 agree with the live values quoted
// in the ledger (2 while the pistol sample plays, 3 otherwise).
export const SAMPLE_STATUS = Object.freeze({ STOPPED: 0, PAUSED: 1, PLAYING: 2, DONE: 3 });

// One bank = a TAB/DAT pair from ONE game root (SOUND-0 for missions,
// SOUND-1 for the front end). Record k keeps its id; record 0 is the header.
// Fields: [WF] TAB +0x12 DAT offset, +0x1A length, +0x1E priority,
// +0x1F no-preempt flag. The rate comes from the VOC itself.
export function loadSoundBank(name, tab, dat) {
  const entries = soundTable(tab, dat); // validates offsets against the DAT
  const samples = [null];
  for (const e of entries) {
    const k = e.id + 1;
    let decoded = null;
    samples.push({
      bank: name,
      id: k,
      priority: tab[32 * k + 0x1e],
      flag: tab[32 * k + 0x1f],
      offset: e.offset,
      length: e.length,
      // Lazy: PCM is only needed when a voice actually plays the sample.
      get pcm() {
        decoded ??= voc(dat.subarray(e.offset, e.offset + e.length));
        return decoded;
      },
      get rate() { return this.pcm.rate; },
      // Exact duration in seconds; 0 for the empty placeholder records.
      get duration() { return this.pcm.samples.length / this.pcm.rate; },
    });
  }
  return { name, tab, samples };
}

// Voice interface (one voice: the AIL digital driver plays one VOC at a time;
// a new start preempts the old one, [WF] MAIN 0x1EC920 / 0x1EC860 share
// handle [0x215E1C]):
//   start(sample)  stop()  pause()  resume()  status() -> 0..3
// webaudio.js implements it from real playback time; the two below are
// DOM-free stand-ins.

// Replays recorded statuses (trace.json ailStatus, recorded at 0x1EC953).
// Throws when the recording runs out unless a fallback is given.
export class RecordedVoice {
  constructor(statuses, { fallback = null } = {}) {
    this.queue = [...statuses];
    this.fallback = fallback;
  }
  start() {}
  stop() {}
  pause() {}
  resume() {}
  status() {
    if (this.queue.length) return this.queue.shift();
    if (this.fallback === null) throw new Error("no recorded sample status left (0x1EC953)");
    return this.fallback;
  }
}

// Deterministic voice on a simulation clock: status follows the sample's
// exact duration against seconds that the HOST advances (e.g. per pass by
// [0x209334] ticks / 72). Same answers on every machine, so it suits headless
// runs and netplay. It is NOT the original's behaviour (that depends on
// wall-clock playback).
export class SimClockVoice {
  constructor({ initialStatus = SAMPLE_STATUS.DONE } = {}) {
    this.now = 0;
    this.current = null; // { end, pausedLeft }
    this.idle = initialStatus;
  }
  advance(seconds) { this.now += seconds; }
  start(sample) { this.current = { end: this.now + sample.duration, pausedLeft: null }; }
  stop() { this.current = null; this.idle = SAMPLE_STATUS.STOPPED; }
  pause() {
    const c = this.current;
    if (c && c.pausedLeft === null) c.pausedLeft = Math.max(0, c.end - this.now);
  }
  resume() {
    const c = this.current;
    if (c && c.pausedLeft !== null) { c.end = this.now + c.pausedLeft; c.pausedLeft = null; }
  }
  status() {
    const c = this.current;
    if (!c) return this.idle;
    if (c.pausedLeft !== null) return SAMPLE_STATUS.PAUSED;
    return this.now < c.end ? SAMPLE_STATUS.PLAYING : SAMPLE_STATUS.DONE;
  }
}

// The driver. banks: Map name -> loadSoundBank(...). voice: see above.
// log(event): optional; events mirror the breakpoints in MAP.md section 6 so
// a browser log can be diffed against a DOSBox trigger log.
export class DigitalDriver {
  constructor({ banks, voice, log = null }) {
    this.banks = banks;
    this.voice = voice;
    this.log = log;
    this.bank = null; // name of the bank whose TAB [0x209380] points at
    this.pending = 0; // record selected by fn 0x7B
  }
  emit(event) { this.log?.(event); }
  selectBank(name) {
    if (!this.banks.has(name)) throw new Error(`sound bank ${name} not loaded`);
    this.bank = name;
  }
  sample(id) {
    const s = this.banks.get(this.bank)?.samples[id];
    if (!s) throw new Error(`sample ${id} not in bank ${this.bank}`);
    return s;
  }
  // fn 0x7B (0x1F03CF): the original passes far pointers; the port keys on k.
  select(id) { this.pending = id; }
  // fn 0x7D (0x1F03ED): preempts the current sample.
  start() {
    const s = this.sample(this.pending);
    this.emit({ type: "start", bank: this.bank, id: s.id, priority: s.priority });
    this.voice.start(s);
  }
  // fn 0x7C (0x1F03E3), read at 0x1EC953: the boundary value.
  status() {
    const v = this.voice.status() | 0;
    this.emit({ type: "status", value: v });
    return v;
  }
  stop() { this.emit({ type: "stop" }); this.voice.stop(); } // fn 0x7E (0x1ECA81)
  pause() { this.emit({ type: "pause" }); this.voice.pause(); } // fn 0x7F (0x1EC8DA)
  resume() { this.emit({ type: "resume" }); this.voice.resume(); } // fn 0x80 (0x1EC90A)

  // ctx.ail hook object. It covers every name the integrated src/ modules
  // call today; the hook names in src/ are inconsistent (see NOTES.md).
  hooks() {
    return {
      // passhead.js run1EC920 (0x1EC94E / 0x1ECA19 / 0x1ECA28)
      sampleStatus: () => this.status(),
      setSampleAddress: (_handle, k) => this.select(k),
      startSample: () => this.start(),
      // title.js / screens.js 0x1EC860(id): gating on [0x214B7A]/[0x2093AF]
      // is done by the caller in src (title.js checks both; screens.js only
      // [0x214B7A], see NOTES).
      playSample: (id) => { this.select(id); this.start(); },
      // Bank load 0x1EC750. missionstart.js calls registerSamples() after
      // sound-0; title.js calls registerSample(a) per record of sound-1.
      registerSamples: () => this.selectBank("sound-0"),
      registerSample: () => { if (this.bank !== "sound-1") this.selectBank("sound-1"); },
      // 0x1ECA70 (fn 0x7E) before freeing sound-0 (brackets.js run1D9010).
      releaseSamples: () => this.stop(),
      // 0x1C4610 pause loop (0x1EC8C0 / 0x1EC8F0): no src hook exists yet.
      pauseSample: () => this.pause(),
      resumeSample: () => this.resume(),
    };
  }
}

// Debug helper: the pending queue as the sim left it (0x215C1C + 2k:
// count, vol) plus the owner priority. Pure read of the Machine.
export function queueState(machine) {
  const pending = [];
  for (let k = 1; k < 0x100; k++) {
    const count = machine.u8(machine.g.x215c1c + 2 * k);
    if (count) pending.push({ id: k, count, vol: machine.u8(machine.g.x215c1d + 2 * k) });
  }
  return { pending, priority: machine.u8(machine.g.x20fc18), sub: machine.u8(machine.g.x20fc19) };
}
