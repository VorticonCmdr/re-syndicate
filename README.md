# re-syndicate

A faithful, tick-exact HTML/JavaScript port of **Syndicate Plus**: the base game, the *American Revolt* data disk, the Sound Blaster 16 variants and American Revolt multiplayer. It runs the whole game in the browser from your own copy of the original CD. No game data or executable code is bundled, and the port never executes original machine code.

"Tick-exact" means the same RNG, tick order and integer maths as the original. It is checked by replaying recorded DOSBox sessions: the port's memory is compared byte for byte with the original's at every recorded point.

## Run locally

Use Node.js 22.12 or newer.

```sh
npm install
npm run dev
```

- **Game:** http://127.0.0.1:5173/game.html. Pick the CD image (`.bin` single-track Mode 1, or `.iso`) or a folder with the game files. The folder can hold the CD's contents (`SYNDICAT/`, `DATADISK/`, `SB16/`) or a single game directory (`MAIN.EXE`, `DATA/`). MAIN.EXE is always taken from the chosen game's directory. Choose one of the four games (Syndicate or American Revolt, standard or SB16 data), then press **Start**. With the CD at `game/CD/Syndicate.bin`, the dev-only button next to it skips the file picker.
- **Asset viewer:** http://127.0.0.1:5173/viewer.html browses every resource on the CD: tiles, maps, sprites, fonts, palettes, FLIC movies, VOC sounds, XMI music through OPL, and mission texts.

The browser reads the selected files locally. `game/` (CD image, loose install, recordings) is git-ignored, and original files are never copied into the build.

### Multiplayer (American Revolt)

Browser multiplayer uses WebRTC data channels, with signalling through a PeerJS server (by default the public PeerJS broker; `src/game/net/peer.js` accepts a self-hosted `peerjs-server`).

1. One player presses **Host** and shares the code.
2. The others paste it and press **Join**.
3. The host presses **Start network game** once everyone has joined.
4. In the game, each player opens the multiplayer screen (F4 / MULTI PLAYER). The player count there must match the number connected.

The original's lockstep is kept as it was: one 25-byte order slot per player and mission pass, keyed by the mission counter. Every machine plays the host's level.

## How it is built

| Path | What it is |
|---|---|
| `src/disc.js`, `src/decoders/` | ISO 9660 / RNC / resource decoders, pure and DOM-free |
| `src/engine/sim/` | The simulation: integer-only, no floats, no `Math.random`. State is MAIN's data objects in their original layout, so every global keeps its original address. |
| `src/engine/frontend/` | Boot, title, menus, map, brief, team, research, debrief, persistence and campaign, transcribed from the executables |
| `src/engine/render/` | Pixel-exact renderers (world, panel, menus, blitters) |
| `src/game/` | Browser runtime (`runtime.js`, DOM-free game loop), input/environment providers, audio, network transports |
| `tools/` | Oracle tooling (DOSBox recording, replay checks, coverage) |
| `docs/` | Format research and the evidence records (`docs/evidence/`) |

Constant tables (weapon stats, sprite tables and so on) are read at runtime from your MAIN.EXE at cited addresses; they are never copied into the repository. Engine claims carry evidence tags (`[PROVEN]` live, `[STATIC]` from the binary, `[WF]` lead, `UNKNOWN_<ID>`), recorded in `docs/evidence/ledger.md`.

## Checks

```sh
npm test               # unit tests (synthetic fixtures, no game files needed)
npm run build          # static site in dist/
```

The oracle checks need the original CD under `game/` and recordings made with the DOSBox debugger (`game/traces/`, not in the repository):

```sh
npm run test:pass      # closed-loop replay of every recorded mission, whole data region per pass
npm run test:runtime   # the browser game loop driven by recorded sessions, boot to mission and back
npm run test:lockstep  # American Revolt network sessions, both machines in one process
npm run test:mp-loopback  # two port games through the multiplayer front end over the in-memory transport
npm run test:jumps     # every in-range entry of every simulation jump table has a handler
npm run test:render / test:blitters / test:boot / test:menu / test:session / test:start / test:lose / test:intro
npm run test:assets / test:music   # every file on the CD decodes; every song renders
```

Other tools: `node tools/unported-inventory.js` classifies the remaining `Unported` sites, and `tools/sim-coverage.js` lists simulation code that no replay has run. [CLAUDE.md](CLAUDE.md) documents the canonical oracle boot and the recording tools.

## Status and known limits

- Exact against the original:
  - boot, intro, title and the whole front end;
  - every recorded mission in both builds, including won, lost, aborted and game over;
  - persistence, campaign and debrief;
  - American Revolt multiplayer: front end, level choice, lockstep passes, win/elimination, leaving and the return to the team screen.
- Replays run about 90% of the simulation code. Handlers that no recording has reached are being covered by targeted recordings (`tools/pokes/` holds the declared state pokes they use).
- Paths not yet ported throw `Unported` with the original address. Each remaining site is either:
  - an environment input that only a recording or the host supplies;
  - a place where the original itself faults or reads undefined state;
  - a guard for a state the caller never passes;
  - base-build multiplayer, which is not reachable.
- A few displayed frames match only outside the mouse cursor's box. The original's mouse handler draws the cursor straight to video memory at hardware-timed moments.
- Music is an OPL approximation, not cycle-exact emulation.

## Research and dependencies

See [docs/README.md](docs/README.md), [docs/viewer.md](docs/viewer.md) and [THIRD_PARTY.md](THIRD_PARTY.md). Syndicate and American Revolt are © Bullfrog Productions / Electronic Arts. You need your own copy of the original CD to run anything here.
