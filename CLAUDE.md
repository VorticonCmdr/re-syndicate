# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project

A vanilla-JS (no UI framework) browser viewer for the original Syndicate Plus CD assets, intended as the starting point for an HTML port. It reads the original CD image (or an extracted folder) directly and decodes resources in memory. `docs/` holds the format research that the decoders implement.

## Goal and evidence rules

The goal is a faithful, **tick-exact** port: same RNG, tick order and integer maths as the original, verified by diffing per-tick memory snapshots between DOSBox running the original and the JS sim.

Every engine claim carries a tag:
- `[PROVEN]`: confirmed live (DOSBox debugger).
- `[STATIC]`: cited from the binary (Ghidra address), not confirmed live.
- `[WF]`: subagent/workflow output. A lead, never a fact.
- `UNKNOWN_<ID>`: not established.

ModdingWiki, FreeSynd, SyndicatFX, libsyndicate and other spec material are **leads and never a tag**. The maintainer is the user and the main session, never a subagent: anything a subagent reports about a binary is `[WF]`, and only the main session promotes it. Records live in `docs/evidence/` (`unknowns.md`, `ledger.md`, `leads-wf.md`). In code, cite the tag plus reference, e.g. `// [STATIC] MAIN.EXE 0x…`.

Loose executables are in `game/exe/` and match the **base-root** CD copies (see `docs/evidence/ledger.md`). The DATADISK MAIN/SMAIN differ.

## Commands

Node.js ≥ 22.12 required.

```sh
npm run dev            # Vite on http://127.0.0.1:5173/viewer.html
npm test               # unit tests (node:test, synthetic fixtures, no game files needed)
node --test --test-name-pattern="<regex>" tests/decoders.test.js   # single test
npm run test:assets    # decode/verify every file on the real CD (needs game/CD/Syndicate.bin)
npm run test:music     # render ~11s of every XMI song, check non-silent output (needs the CD)
npm run build          # static site into dist/ (relative base, GitHub Pages-ready)
python3 tools/cd_inventory.py game/CD/Syndicate.bin --output docs/cd-inventory.json
node tools/le-bases.js game/exe/MAIN.EXE        # live: find + verify object bases in running DOSBox
node tools/level-diff.js                         # live: which GAME*.DAT is loaded at 0x218138, diff by section
node tools/oracle-trace.js 20 game/traces/run1 [--input sched.json]  # live: dump level block at each mission pass (sync 0x1C428E), optional input at passes
node tools/oracle-snapshot.js save|restore game/traces/s1.snap         # live: save/restore MAIN data objects at the sync point (mission reset)
node tools/replay.js game/traces/m1-run1          # offline: old owned-field one-step check (superseded by test:pass; OWNED lists are stale)
node tools/oracle-trace.js 40 game/traces/w-x --world [--points 0x1c4255,...]  # live: also dump MAIN data region at world-update call/return (or any points)
npm run test:world                                 # offline: JS worldUpdate vs original over the WHOLE 198 KB data region
npm run test:pass                                  # offline: closed-loop replay of all recorded missions from pass 0 (tick-exact)
npm run test:start                                 # offline: mission setup from the post-load state to the first pass
npm run test:render / test:blitters                # offline: pixel-exact renderer checks / JS blitters vs x86 test oracle
npm run test:boot / test:menu / test:session       # offline: boot, new game, title, front end, exit/debrief vs live dumps; full boot→mission closed loop
npm run test:runtime                               # offline: the browser game loop driven by recorded sessions, every live dump compared
npm run test:lockstep                              # offline: DD network sessions, both port machines in one process exchanging their own order slots
npm run test:mp-loopback                           # offline: two port games through the multiplayer front end into a network mission over the in-memory transport (src/game/net/hub.js)
node tools/unported-inventory.js [--list cat]       # classify every `new Unported` site (env / wait / fault / switch / guard / base-net / wrapper / logic)
npm run test:jumps                                  # static: every in-range entry of every sim jump table (base + DD) has a handler in src/engine/sim
node tools/oracle-menu.js <schedule.json> <dir> [--dump-frames] [--frames] [--until label:n]  # live: record boot/front end/mission stops (arm while INTRO runs)
node tools/menu-inputs.js <dir> > <dir>/inputs.json # extract a recording's environment inputs
node tools/oracle-trace.js N <dir> --poke tools/pokes/x.js  # live: inject test input (e.g. order slots) before each pass dump
node tools/replay-segment.js <trace> <from> <to> <module.js> <export>   # offline: whole-region check of any one mission-loop call
node tools/compress-traces.js [dir ...]            # gzip trace snapshots/level dumps (*.mem/*.bin -> .gz, verified); tools read them transparently (tools/lib/memgz.js, loaded via .npmrc)
node tools/le-flatten.js game/exe/MAIN.EXE game/flat/MAIN.canon.bin 1=0x1C4030 2=0x204030 3=0x190B90 4=0x218030
```

Ghidra cannot load the LE game code itself; its own importer loads only the 16-bit DOS/4GW stub. `le-flatten` writes a fixed-up raw image (`x86:LE:32:default`), and `tools/ghidra/LeBlocks.java` (run inline) splits it into one block per object. The Ghidra programs `/flat/MAIN.canon.bin` and `/flat/INTRO.canon.bin` are at the `[PROVEN]` **canonical-boot** bases, so their addresses equal live DOSBox linear addresses. Watcom passes arguments in registers, so cite disassembly, not decompiler parameter lists.

Canonical oracle boot (exact steps in `docs/evidence/ledger.md`): cold `bridge_start`; `config -set cpu core=normal`, `cputype=486`, `cpu_idle=off`; mount `game/` as C: through the API; then in the guest `MOUNT D "<abs path>/game/CD/Syndicate.cue" -t iso` (a `C:\…` path fails because DOS upper-cases it on a case-sensitive host), `D:`, `cd \SYNDICAT`, `MAIN /c0 /iirq7 /idma1 /iio220`. Any other launch path moves the object bases; re-run `le-bases` if the boot changes. `wait_for for=frames` timeouts coincided with emulation not advancing at all (the game's own tick counter froze too), so use `wait_for for=memory … op=ne` with a timeout as the delay primitive. MAIN lives above 1 MB: the MCP `debug_breakpoint_add` caps offsets at 0xFFFF, so set breakpoints through REST instead (`POST http://127.0.0.1:8386/api/v1/debug/breakpoints` with `segment: 344` (selector 0x158) and the 32-bit linear offset; pause first so it arms on continue).

`test:assets` and `test:music` accept an alternative image path after `--`.

## Original assets — hard rules

- `game/` (CD image at `game/CD/Syndicate.bin`, loose DOS install) is git-ignored and proprietary. Never commit it, copy it into `public/`/`dist/`, or modify it.
- Originals are the authoritative input; converted PNG/WAV/JSON may only be optional caches, never required replacements. Raw bytes are never patched for compatibility.
- The dev-only Vite middleware in `vite.config.js` serves the CD at `/__local-game/cd` on loopback; it does not exist in production builds (hosted viewer uses file pickers).

## Architecture

- `src/disc.js` — `Disc` reads a single-track Mode 1 BIN (2352-byte sectors) or ISO (2048), walks ISO 9660, and RNC-decompresses on demand (`src/vendor/rnc.js`). `DirectoryAssets` exposes the same interface for extracted folders. `family(path)` dispatches by resource family — extension alone is not a format identifier (`.DAT`/`.TAB` cover many layouts).
- `src/decoders/` — pure functions over `Uint8Array` (`binary.js` helpers, `graphics.js` sprites/tiles/maps/fonts/palettes/LBM/animations, `flic.js`, `audio.js` VOC/WAV/sound TAB/AIL timbres). Shared by the browser viewer, unit tests, and `tools/verify-*.js`, so keep them DOM-free.
- Graphics decoders return dimensions + indexed pixels with a separate transparent sentinel; the palette is applied only at canvas conversion. Movies keep their own RGB palette.
- Music: `music-worker.js` renders XMI with `libadlmidi-js` (WASM) in a Web Worker; `music-bank.js` installs the original `SAMPLE.AD` instruments via its bank API.
- `src/viewer.js` — all UI for `viewer.html` (single large module).

## Engine (tick-exact simulation)

`src/engine/sim/` is pure, integer-only and DOM-free (a test enforces no floats or `Math.random`). The state is `Machine` (`machine.js`): MAIN's data objects `0x204030..0x234662` in their original layout, so every global keeps its original address; the 116,010-byte level block at `0x218138` is a view inside it (`level.js`). Heap tables (HFRA/HSTA/HELE, MAPnn from byte 12, COL01, SOUND-0.TAB) are `[PROVEN]` exact copies of CD files and come from the disc. The strongest check is whole-region: `replay-world`/`replay-segment` diff all 198 KB against the original, excluding only dead stack below the caller's ESP and interrupt-owned timer state. `step.js` is one mission pass from sync point to sync point and lists the `OWNED` fields that are ported. Constant tables are read at runtime from the user's MAIN.EXE (`src/engine/exe.js`, canonical-base addresses), never copied into the repo. A ported rule counts as `[PROVEN]` only when a whole-region replay (`tools/replay-pass.js`, `replay-segment`, `replay-world`) is exact against oracle traces that exercise it. Recorded traces and snapshots live under `game/traces/` (git-ignored). Subagent drafts go to `drafts/` and stay `[WF]` until integrated and replayed.

`game.html` (`src/game/main.js`) runs the whole game from boot in the browser: pick the CD image and MAIN.EXE. `src/game/runtime.js` is the DOM-free game loop (boot → title → front end → mission → exit/debrief) over the ported modules; its inputs come from providers (`src/game/providers.js`): recorded ones for tests (`npm run test:runtime` replays the menu2/menu3 sessions against every live dump) and live/default ones in the browser (environment defaults in `src/game/defaults.js`). Audio (`src/game/audio/`, [WF] drafts) is host-side: it reports the driver's sample and music status from real playback, which the simulation treats as input. Paths not yet ported throw `Unported` with the original address. The port never executes original machine code (`tools/oracles/x86.js` is a test oracle only; a test enforces this).

## Domain gotchas (see `docs/` for full layouts)

- Four game roots must stay separate and coherent: `SYNDICAT/DATA`, `DATADISK/DATA` (expansion; different filenames/data), and `SB16/` variants of each. Resolve dependencies only within the selected file's directory; SB16 `SOUND-0.DAT/.TAB` must be paired.
- MAP column offsets are relative to byte 12. `HELE` sprite references are TAB byte offsets ÷ 6. Sprite TAB records are 6 bytes; sound TAB records are 32 bytes.
- FLIC: 12-byte Bullfrog header; traverse physical chunks rather than trusting declared subchunk counts (MENDLOSE's last frame is malformed).
- HREQ glyph layout is experimental; launcher FONT/LIGHT, executables and drivers are byte-view only. Docs distinguish verified facts from open questions — preserve that distinction when editing them.

`ghidra/` (untracked) contains a Ghidra project for reverse-engineering the game executable.
