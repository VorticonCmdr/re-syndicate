// Thin WebAudio adapter: the single AIL digital voice. [WF] draft.
// Implements the voice interface of drafts/audio/sound.js:
//   start(sample) stop() pause() resume() status()
// status() is what feeds ctx.ail.sampleStatus() (MAIN 0x1EC953) in the
// browser: 2 while the sample's scheduled end lies in the future, 3 after it.
// It is computed from timestamps (scheduled start + exact duration against
// the audio clock), not from onended, so it does not depend on event-loop
// latency.
import { SAMPLE_STATUS } from "./sound.js";

export class WebAudioVoice {
  // options.initialStatus: what an idle driver reports before any start
  //   (UNKNOWN_AIL_STATUS_IDLE; 3 matches the live idle value and the
  //   current src/game/main.js stub).
  // options.gain: output level. The game sets no volume (no AIL 0x81 call
  //   found), so the level is a presentation choice.
  // options.onStatus(value, now): called on every status read, so the host
  //   can record per-pass statuses in trace format (ailStatus).
  constructor(ctx, { destination = ctx.destination, initialStatus = SAMPLE_STATUS.DONE, gain = 1, onStatus = null } = {}) {
    this.ctx = ctx;
    this.out = new GainNode(ctx, { gain });
    this.out.connect(destination);
    this.buffers = new WeakMap(); // sample -> AudioBuffer
    this.node = null;
    this.current = null; // { start, end, pausedLeft, sample }
    this.idle = initialStatus;
    this.onStatus = onStatus;
    // Clock: the audio clock while the context runs. A suspended or closed
    // context freezes currentTime, which would pin the status at 2 and keep
    // [0x20FC18] from ever resetting (all lower-priority sounds blocked).
    // Fallback: wall-clock seconds while not running, so a sample still
    // "finishes" after its duration even if nothing is heard.
    this.wallBase = performance.now() / 1000 - ctx.currentTime;
  }
  now() {
    if (this.ctx.state === "running") {
      this.wallBase = performance.now() / 1000 - this.ctx.currentTime;
      return this.ctx.currentTime;
    }
    return performance.now() / 1000 - this.wallBase;
  }
  buffer(sample) {
    let b = this.buffers.get(sample);
    if (b) return b;
    const { samples, rate } = sample.pcm;
    const frames = Math.max(1, samples.length);
    try {
      // Native rate: WebAudio resamples on playback (VOC rates 4000..22222 Hz).
      b = new AudioBuffer({ length: frames, sampleRate: rate, numberOfChannels: 1 });
      b.copyToChannel(samples.length ? samples : new Float32Array(1), 0);
    } catch {
      // Some engines reject low sampleRates: linear resample to the context rate.
      const out = Math.max(1, Math.round((samples.length * this.ctx.sampleRate) / rate));
      const data = new Float32Array(out);
      for (let i = 0; i < out; i++) {
        const x = (i * rate) / this.ctx.sampleRate, i0 = Math.floor(x), f = x - i0;
        const a = samples[i0] ?? 0, c = samples[i0 + 1] ?? a;
        data[i] = a + (c - a) * f;
      }
      b = new AudioBuffer({ length: out, sampleRate: this.ctx.sampleRate, numberOfChannels: 1 });
      b.copyToChannel(data, 0);
    }
    this.buffers.set(sample, b);
    return b;
  }
  kill() {
    if (this.node) {
      try { this.node.stop(); } catch {}
      this.node.disconnect();
      this.node = null;
    }
  }
  play(sample, offset) {
    this.kill();
    if (sample.duration <= 0 || this.ctx.state === "closed") return;
    const node = new AudioBufferSourceNode(this.ctx, { buffer: this.buffer(sample) });
    node.connect(this.out);
    node.start(0, offset);
    this.node = node;
  }
  // AIL fn 0x7D after 0x7B: the single voice is preempted.
  start(sample) {
    const t = this.now();
    this.current = { start: t, end: t + sample.duration, pausedLeft: null, sample };
    this.play(sample, 0);
  }
  // fn 0x7E. The status after a stop is a lead (AIL: stopped = 0).
  stop() {
    this.kill();
    this.current = null;
    this.idle = SAMPLE_STATUS.STOPPED;
  }
  // fn 0x7F / 0x80 (P-pause loop). Remaining time is kept; resume continues
  // where it stopped ([WF] lead on AIL semantics).
  pause() {
    const c = this.current;
    if (!c || c.pausedLeft !== null) return;
    c.pausedLeft = Math.max(0, c.end - this.now());
    this.kill();
  }
  resume() {
    const c = this.current;
    if (!c || c.pausedLeft === null) return;
    const t = this.now(), left = c.pausedLeft;
    c.end = t + left;
    c.pausedLeft = null;
    if (left > 0) this.play(c.sample, c.sample.duration - left);
  }
  // fn 0x7C: the value the simulation reads at 0x1EC953.
  status() {
    const c = this.current, t = this.now();
    let v;
    if (!c) v = this.idle;
    else if (c.pausedLeft !== null) v = SAMPLE_STATUS.PAUSED;
    else v = t < c.end ? SAMPLE_STATUS.PLAYING : SAMPLE_STATUS.DONE;
    this.onStatus?.(v, t);
    return v;
  }
}

// Convenience wiring for game.html: banks from the selected root.
//   const voice = new WebAudioVoice(audioCtx, { onStatus: (v) => passStatuses.push(v) });
//   const driver = new DigitalDriver({ banks, voice });
//   step(machine, ctx, { ..., ail: { ...driver.hooks(), ...music.hooks() } });
// Browsers start AudioContext suspended until a user gesture: call
// audioCtx.resume() from the first click (the clock fallback above keeps the
// status sane until then).
