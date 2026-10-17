// [WF] DRAFT (subagent): browser adapter for drafts/runtime/runtime.js. All DOM,
// wall-clock and WebAudio code lives here; the runtime stays DOM-free.
// Open through Vite: npm run dev -> http://127.0.0.1:5173/drafts/runtime/game.html
//  - file pickers: CD image (.bin/.iso) and MAIN.EXE (or, in dev, the local CD
//    served by vite.config.js at /__local-game/cd)
//  - canvas 640x480: mode 12h as is (play area at lines 40..439, as
//    src/game/main.js); mode 13h 320x200 stretched to 640x480 (4:3)
//  - mouse -> INT 33h callback events {mask, buttons, x, y} in the driver's
//    640x400 range; keyboard -> INT 9 ISR stores (set-1 scancodes, | 0x80 on
//    release, 0xE0 prefix for extended keys)
//  - audio (optional): drafts/audio DigitalDriver + WebAudioVoice (the sample
//    status read at 0x1EC953 comes from real playback time) and MusicDriver +
//    WorkerMusicPlayer (src/music-worker.js, needs Vite)
//  - saves (load/save screen): IndexedDB, preloaded before the game starts (saves.js)
//  - pacing with setTimeout: { ticks72 } from the previous pacer call,
//    { hundredths } on an 18.2 Hz DOS clock, { free } one 72 Hz tick
import { Disc, DirectoryAssets } from "../disc.js";
import { folderSource } from "./source.js";
import { buildOf } from "../engine/builds.js";
import { mainImage } from "../engine/exe.js";
import { missionFileName } from "../engine/assets.js";
import { Game, loadGameData } from "./runtime.js";
import { DefaultEnv, QueueInput } from "./providers.js";
import { indexedDbSaves } from "./saves.js";
import { ddSavePath } from "../engine/frontend/ddsave.js";
import { loadSoundBank, DigitalDriver } from "./audio/sound.js";
import { WebAudioVoice } from "./audio/webaudio.js";
import { playIntro } from "./intro.js";
import { MusicDriver, WorkerMusicPlayer, xmiSequences } from "./audio/music.js";

const $ = (id) => document.getElementById(id);
const status = (t) => ($("status").textContent = t);
const canvas = $("screen"), c2d = canvas.getContext("2d");
const image = c2d.createImageData(640, 480);
let game = null, input = null, timer = null;
const clock = { pacer: 0, dos: 0 };

// ------------------------------------------------------------ multiplayer lobby (PeerJS)
let session = null;
const mpStatus = (t) => ($("mp-status").textContent = t);
function showSession() {
  if (!session) return;
  const who = session.host ? `host (player 0), ${session.players()} player(s) connected` : session.me === null ? "connecting…" : `player ${session.me}`;
  mpStatus(`${who}${session.n !== null ? `, game of ${session.n}` : ""}${session.gone.size ? `, left: ${[...session.gone].join(", ")}` : ""}`);
  $("mp-go").disabled = !(session.host ? session.players() >= 2 : session.n !== null);
}
async function hostGame() {
  const { hostSession } = await import("./net/peer.js");
  mpStatus("Contacting the PeerJS server…");
  const r = await hostSession().catch((e) => { mpStatus(`PeerJS: ${e.message ?? e}`); return null; });
  if (!r) return;
  session = r.session;
  $("mp-code").value = r.id;
  session.onChange(showSession);
  showSession();
  mpStatus(`Hosting. Give the other players this code: ${r.id}`);
}
async function joinGame() {
  const code = $("mp-code").value.trim();
  if (!code) return mpStatus("Enter the host's code.");
  const { joinSession } = await import("./net/peer.js");
  mpStatus("Connecting…");
  session = await joinSession(code).catch((e) => { mpStatus(`PeerJS: ${e.message ?? e}`); return null; });
  if (!session) return;
  session.onChange(showSession);
  showSession();
}
$("mp-host").addEventListener("click", hostGame);
$("mp-join").addEventListener("click", joinGame);
$("mp-go").addEventListener("click", () => {
  if (session?.host && session.n === null) session.start();
  start(!$("cd").files.length && !$("dir").files.length, session).catch((e) => { console.error(e); status(`Error: ${e.message}`); });
});

async function start(useLocal, net = null) {
  // Game: SYNDICAT, SB16/SYNDICAT, DATADISK (American Revolt) or SB16/DATADISK; each directory holds
  // its own MAIN.EXE and DATA/ (ledger: the SB16 executables equal the standard ones, only
  // SOUND-0.DAT/.TAB differ). MAIN.EXE always comes from that directory.
  const root = $("root").value;
  const dir = root.replace(/\/DATA$/, "");
  let disc;
  if (useLocal) {
    const r = await fetch("/__local-game/cd");
    if (!r.ok) return status("No local CD served (dev only: game/CD/Syndicate.bin).");
    disc = new Disc(new Uint8Array(await r.arrayBuffer()));
  } else if ($("dir").files.length) {
    try { disc = folderSource(new DirectoryAssets($("dir").files), dir); } catch (e) { return status(e.message); }
  } else {
    const cd = $("cd").files[0];
    if (!cd) return status("Select the CD image or a game folder.");
    disc = new Disc(new Uint8Array(await cd.arrayBuffer()));
  }
  if (!disc.has(`${dir}/MAIN.EXE`)) return status(`${dir}/MAIN.EXE is not in the selected source.`);
  const exeBytes = await disc.raw(`${dir}/MAIN.EXE`);
  let build;
  try { build = buildOf(exeBytes); } catch { return status("Unknown MAIN.EXE (expected SYNDICAT or DATADISK MAIN.EXE of Syndicate Plus)."); }
  if ((build.id === "dd") !== dir.endsWith("DATADISK")) return status(`MAIN.EXE (${build.id === "dd" ? "American Revolt" : "Syndicate"}) does not match the chosen game data (${dir}).`);
  status("Loading…");
  const data = await loadGameData({ exe: exeBytes, disc, root });
  const audio = $("sound").checked ? await makeAudio(disc, root, exeBytes).catch((e) => { console.warn(e); return null; }) : null;
  if (timer) clearTimeout(timer);
  // MAIN runs INTRO.EXE during boot (0x1DB590 system()); it writes nothing MAIN reads, so it plays
  // here first (src/game/intro.js). Any key or click skips it, as in the original.
  if ($("intro")?.checked ?? true) await runIntro(disc, dir, root, $("sound").checked).catch((e) => console.warn("intro:", e));
  input = new QueueInput();
  const saves = await indexedDbSaves({ pathOf: build.id === "dd" ? ddSavePath : undefined }); // load/save screen: c:/synd/save/NN.gam kept in IndexedDB
  if (net && build.id !== "dd") return status("Network games need American Revolt (DATADISK) data and MAIN.EXE.");
  // network: the boot finds the network driver; the session is the game's transport (src/game/net/session.js)
  game = new Game({ ...data, env: new DefaultEnv(undefined, undefined, { network: !!net }), input, audio, saves, render: true, recover: true, net });
  clock.pacer = clock.dos = performance.now();
  canvas.focus();
  tick();
}

async function runIntro(disc, dir, root, sound) {
  const get = (n) => disc.get(`${root}/${n}`);
  const exe = await disc.raw(`${dir}/INTRO.EXE`);
  const dat = await get("INTRO.DAT");
  const font = { tab: await get("MFNT-0.TAB"), dat: await get("MFNT-0.DAT") };
  let skip = false;
  const onKey = () => { skip = true; };
  const onClick = (e) => { if (e.button === 0) skip = true; };
  window.addEventListener("keydown", onKey);
  canvas.addEventListener("mousedown", onClick);
  // audio: ISNDS sample banks (one voice) and INTRO.XMI on the SAMPLE.AD bank
  let ctx = null, voice = null, music = null, banks = [];
  if (sound) {
    ctx = new AudioContext();
    ctx.resume().catch(() => {});
    voice = new WebAudioVoice(ctx);
    for (const n of [0, 1]) banks[n] = loadSoundBank(`isnds-${n}`, await get(`ISNDS-${n}.TAB`), await get(`ISNDS-${n}.DAT`));
    try {
      const xmi = await get("INTRO.XMI");
      music = new WorkerMusicPlayer(ctx, { xmi, bank: await get("SAMPLE.AD"), createWorker: () => new Worker(new URL("../music-worker.js", import.meta.url), { type: "module" }) });
    } catch (e) { console.warn("intro music off:", e); }
  }
  let bank = 0;
  const px32 = new Uint32Array(image.data.buffer);
  const host = {
    draw(px, rgb, blank) {
      const pal = new Uint32Array(256);
      for (let i = 0; i < 256; i++) pal[i] = blank ? 0xff000000 : (0xff000000 | (rgb[i * 3 + 2] << 16) | (rgb[i * 3 + 1] << 8) | rgb[i * 3]);
      for (let y = 0; y < 480; y++) {
        const sy = Math.floor((y * 200) / 480);
        for (let x = 0; x < 640; x++) px32[y * 640 + x] = pal[px[sy * 320 + (x >> 1)]];
      }
      c2d.putImageData(image, 0, 0);
    },
    now: () => performance.now(),
    wait: (ms) => new Promise((r) => setTimeout(r, ms)),
    skipped: () => skip,
    bank: (n) => { bank = n; },
    sample: (n) => { const smp = banks[bank]?.samples[n]; if (voice && smp) voice.start(smp); },
    stopSample: () => voice?.stop(),
    music: (seq) => music?.start(seq, true), // INTRO.XMI sequence 0 loops (X at frame 929 stops it)
    stopMusic: () => music?.stop(),
  };
  try { await playIntro({ exe, dat, font, lang: 0, host }); } // lang = MAIN's /c switch, which MAIN forwards ([PROVEN] ledger: INTRO argv /c0 /iirq7 /idma1 /iio220); the port runs as /c0
  finally {
    window.removeEventListener("keydown", onKey);
    canvas.removeEventListener("mousedown", onClick);
    music?.stop?.();
    ctx?.close?.();
  }
}

async function makeAudio(disc, root, exe) {
  const ctx = new AudioContext();
  // resume() only settles after a user gesture; never block the start on it. A suspended
  // context is resumed by the next click into the canvas.
  ctx.resume().catch(() => {});
  canvas.addEventListener("mousedown", () => ctx.state === "suspended" && ctx.resume().catch(() => {}));
  // Diagnostics (window.__audio): context state and the drivers' start/stop events (not status
  // polls), so a session can confirm that samples and music actually start.
  const diag = { ctx, events: [] };
  globalThis.__audio = diag;
  const log = (e) => { if (!/status/.test(e.type)) diag.events.push({ t: +ctx.currentTime.toFixed(2), state: ctx.state, ...e }); };
  const get = (n) => disc.get(`${root}/${n}`);
  const banks = new Map();
  // Mission bank: records 10/11 of the EXE's mission file table (base SOUND-0, American Revolt SOUND-D,
  // [STATIC] DD 0x20B720); the driver keeps calling it "sound-0".
  const image = mainImage(exe);
  const mission = [missionFileName(image, 11), missionFileName(image, 10)];
  banks.set("sound-0", loadSoundBank("sound-0", await get(mission[0]), await get(mission[1])));
  banks.set("sound-1", loadSoundBank("sound-1", await get("SOUND-1.TAB"), await get("SOUND-1.DAT")));
  const digital = new DigitalDriver({ banks, voice: new WebAudioVoice(ctx), log });
  digital.selectBank("sound-1");
  let musicHooks = {};
  try {
    const xmi = await get("SYNGAME.XMI");
    const player = new WorkerMusicPlayer(ctx, {
      xmi, bank: await get("SAMPLE.AD"),
      createWorker: () => new Worker(new URL("../music-worker.js", import.meta.url), { type: "module" }),
    });
    musicHooks = new MusicDriver({ player, sequences: xmiSequences(xmi), log }).hooks();
  } catch (e) { console.warn("music off:", e); }
  return { ...digital.hooks(), ...musicHooks };
}

// ------------------------------------------------------------ pacing
function delayFor(r, now) {
  if (r.ticks72 !== undefined) { // MAIN 0x1CC8F2: wait until [0x209334] ticks passed since the last pacer call
    const due = clock.pacer + (r.ticks72 * 1000) / 72;
    clock.pacer = Math.max(due, now);
    return Math.max(0, due - now);
  }
  if (r.hundredths !== undefined) { // MAIN 0x1F0A82: DOS clock difference >= n hundredths, clock ticks at 18.2 Hz
    const tick = 1000 / 18.2065;
    const due = clock.dos + Math.ceil((r.hundredths * 10) / tick) * tick;
    clock.dos = Math.max(due, now);
    return Math.max(0, due - now);
  }
  clock.pacer = clock.dos = now;
  return 1000 / 72; // free-running loop: yield one 72 Hz tick for input/drawing
}
function tick() {
  timer = null;
  let r;
  try { r = game.step(); } catch (e) {
    draw();
    status(`Stopped: ${e.name === "Unported" ? "UNPORTED " : ""}${e.message}`);
    console.error(e);
    return;
  }
  draw();
  if (game.phase === "quit") return status("The game has quit to DOS (QUIT / F10). Press Start to play again.");
  const u = game.unported.at(-1);
  status(`${game.phase}${game.screen ? " / " + game.screen : ""} · mission passes ${game.passes}` +
    (u ? ` · ignored input at an unported path: ${u.error.message}` : "") + (game.renderError ? ` · render: ${game.renderError}` : ""));
  timer = setTimeout(tick, delayFor(r, performance.now()));
}

// ------------------------------------------------------------ drawing
function draw() {
  const d = game.display(), out = image.data;
  if (d.mode === "12h") {
    const rgb = new Uint8Array(48);
    for (let i = 0; i < 48; i++) rgb[i] = Math.floor(((d.dac6[i] & 63) * 255 + 31) / 63);
    for (let i = 0; i < 640 * 480; i++) {
      const k = 3 * d.pixels[i];
      out[4 * i] = rgb[k]; out[4 * i + 1] = rgb[k + 1]; out[4 * i + 2] = rgb[k + 2]; out[4 * i + 3] = 255;
    }
  } else {
    for (let y = 0; y < 480; y++) {
      const sy = Math.floor((y * 200) / 480) * 320;
      for (let x = 0; x < 640; x++) {
        const k = 3 * d.pixels[sy + (x >> 1)], o = 4 * (y * 640 + x);
        out[o] = d.rgb[k]; out[o + 1] = d.rgb[k + 1]; out[o + 2] = d.rgb[k + 2]; out[o + 3] = 255;
      }
    }
  }
  c2d.putImageData(image, 0, 0);
}

// ------------------------------------------------------------ input
// Canvas pixel -> driver coordinates (x 0..0x27E, y 0..0x18E). Mode 12h:
// play area at canvas lines 40..439 (src/game/main.js); mode 13h: 400 driver
// lines stretched over 480 canvas lines.
function driverXY(event) {
  const rect = canvas.getBoundingClientRect();
  const cx = Math.trunc(((event.clientX - rect.left) * 640) / rect.width);
  const cy = Math.trunc(((event.clientY - rect.top) * 480) / rect.height);
  const y = game?.display().mode === "12h" ? cy - 40 : Math.trunc((cy * 400) / 480);
  return { x: Math.max(0, Math.min(0x27e, cx)), y: Math.max(0, Math.min(0x18e, y)) };
}
const send = (event, mask) => { if (!input) return; const p = driverXY(event); input.push({ mask, buttons: event.buttons & 3, ...p }); };
canvas.addEventListener("mousemove", (e) => send(e, 1));
canvas.addEventListener("mousedown", (e) => { canvas.focus(); send(e, e.button === 2 ? 8 : 2); });
canvas.addEventListener("mouseup", (e) => send(e, e.button === 2 ? 16 : 4));
canvas.addEventListener("contextmenu", (e) => e.preventDefault());

const SC = {
  Escape: 0x01, Digit1: 0x02, Digit2: 0x03, Digit3: 0x04, Digit4: 0x05, Digit5: 0x06, Digit6: 0x07, Digit7: 0x08, Digit8: 0x09, Digit9: 0x0a, Digit0: 0x0b,
  Minus: 0x0c, Equal: 0x0d, Backspace: 0x0e, Tab: 0x0f, KeyQ: 0x10, KeyW: 0x11, KeyE: 0x12, KeyR: 0x13, KeyT: 0x14, KeyY: 0x15, KeyU: 0x16, KeyI: 0x17,
  KeyO: 0x18, KeyP: 0x19, BracketLeft: 0x1a, BracketRight: 0x1b, Enter: 0x1c, ControlLeft: 0x1d, KeyA: 0x1e, KeyS: 0x1f, KeyD: 0x20, KeyF: 0x21, KeyG: 0x22,
  KeyH: 0x23, KeyJ: 0x24, KeyK: 0x25, KeyL: 0x26, Semicolon: 0x27, Quote: 0x28, Backquote: 0x29, ShiftLeft: 0x2a, Backslash: 0x2b, KeyZ: 0x2c, KeyX: 0x2d,
  KeyC: 0x2e, KeyV: 0x2f, KeyB: 0x30, KeyN: 0x31, KeyM: 0x32, Comma: 0x33, Period: 0x34, Slash: 0x35, ShiftRight: 0x36, NumpadMultiply: 0x37, AltLeft: 0x38,
  Space: 0x39, CapsLock: 0x3a, F1: 0x3b, F2: 0x3c, F3: 0x3d, F4: 0x3e, F5: 0x3f, F6: 0x40, F7: 0x41, F8: 0x42, F9: 0x43, F10: 0x44, NumLock: 0x45,
  ScrollLock: 0x46, Numpad7: 0x47, Numpad8: 0x48, Numpad9: 0x49, NumpadSubtract: 0x4a, Numpad4: 0x4b, Numpad5: 0x4c, Numpad6: 0x4d, NumpadAdd: 0x4e,
  Numpad1: 0x4f, Numpad2: 0x50, Numpad3: 0x51, Numpad0: 0x52, NumpadDecimal: 0x53, F11: 0x57, F12: 0x58,
};
const EXT = { ArrowUp: 0x48, ArrowDown: 0x50, ArrowLeft: 0x4b, ArrowRight: 0x4d, Home: 0x47, End: 0x4f, PageUp: 0x49, PageDown: 0x51,
  Insert: 0x52, Delete: 0x53, NumpadEnter: 0x1c, ControlRight: 0x1d, AltRight: 0x38, NumpadDivide: 0x35 };
function key(event, release) {
  if (!input || document.activeElement !== canvas) return;
  const sc = SC[event.code] ?? EXT[event.code];
  if (sc === undefined) return;
  event.preventDefault();
  if (event.repeat) return; // typematic repeats: the ISR would see repeated make codes; the game polls held keys
  if (EXT[event.code] !== undefined) input.push({ key: 0xe0 });
  input.push({ key: release ? sc | 0x80 : sc });
}
canvas.addEventListener("keydown", (e) => key(e, false));
canvas.addEventListener("keyup", (e) => key(e, true));

$("start").onclick = () => start(false).catch((e) => { console.error(e); status(`Error: ${e.message}`); });
$("local").onclick = () => start(true).catch((e) => { console.error(e); status(`Error: ${e.message}`); });
