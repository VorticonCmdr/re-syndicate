import { AdlMidiCore } from "libadlmidi-js/core";
import coreUrl from "libadlmidi-js/dist/libadlmidi.dosbox.core.js?url";
import wasmUrl from "libadlmidi-js/dist/libadlmidi.dosbox.core.wasm?url";
import { installBank } from "./music-bank.js";
import { wav } from "./decoders/audio.js";
self.onmessage = async ({ data }) => {
  let core;
  try {
    core = await AdlMidiCore.create({
      corePath: new URL(coreUrl, self.location.href).href,
      wasmBinary: await (await fetch(wasmUrl)).arrayBuffer(),
    });
    core.init(22050);
    core.setNumChips(1);
    core.setLoopEnabled(false);
    installBank(core, data.bank);
    core.selectSongNum(data.song || 0);
    if (!core.loadMidi(data.music)) throw new Error(core.getErrorInfo());
    const songs = core.getSongsCount(),
      duration = core.duration;
    self.postMessage({ type: "info", songs, duration });
    const limit = Math.min(600, Math.max(1, duration + 2));
    const parts = [];
    let frames = 0;
    while (!core.atEnd && frames < limit * 22050) {
      const part = core.play(4096);
      parts.push(part);
      frames += part.length / 2;
      if (parts.length % 20 === 0)
        self.postMessage({ type: "progress", seconds: frames / 22050 });
    }
    const samples = new Float32Array(frames * 2);
    let p = 0;
    for (const part of parts) {
      samples.set(part, p);
      p += part.length;
    }
    const bytes = wav(samples, 22050, 2);
    self.postMessage(
      { type: "done", bytes, songs, duration, capped: duration > 600 },
      [bytes.buffer],
    );
  } catch (error) {
    self.postMessage({ type: "error", message: error.message });
  } finally {
    core?.close();
  }
};
