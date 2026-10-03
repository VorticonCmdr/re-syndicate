import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { AdlMidiCore } from "libadlmidi-js/core";
import { Disc } from "../src/disc.js";
import { installBank } from "../src/music-bank.js";
const disc = new Disc(
  await readFile(process.argv[2] || "game/CD/Syndicate.bin"),
);
const corePath = pathToFileURL(
  resolve("node_modules/libadlmidi-js/dist/libadlmidi.dosbox.core.js"),
).href;
const wasmBinary = await readFile(
  "node_modules/libadlmidi-js/dist/libadlmidi.dosbox.core.wasm",
);
let songs = 0;
for (const entry of disc.entries.filter((e) => e.name.endsWith(".XMI"))) {
  const dir = entry.path.slice(0, -entry.name.length),
    music = await disc.get(entry.path),
    bank = await disc.get(dir + "SAMPLE.AD");
  const core = await AdlMidiCore.create({ corePath, wasmBinary });
  try {
    core.init(22050);
    core.setNumChips(1);
    core.setLoopEnabled(false);
    installBank(core, bank);
    if (!core.loadMidi(music)) throw new Error(core.getErrorInfo());
    const count = core.getSongsCount();
    for (let song = 0; song < count; song++) {
      core.selectSongNum(song);
      if (!core.loadMidi(music)) throw new Error(core.getErrorInfo());
      let peak = 0;
      for (let i = 0; i < 60; i++)
        for (const sample of core.play(4096))
          peak = Math.max(peak, Math.abs(sample));
      if (!peak) throw new Error(`${entry.path} song ${song} produced silence`);
      songs++;
      console.log(
        `${entry.path} song ${song}: ${core.duration.toFixed(2)}s, peak ${peak.toFixed(3)}`,
      );
    }
  } finally {
    core.close();
  }
}
console.log(
  `${songs} XMI songs produced PCM using the original SAMPLE.AD instruments.`,
);
