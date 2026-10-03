# Syndicate asset viewer

A vanilla JavaScript starting point for an HTML port of Syndicate / American Revolt. `viewer.html` reads original assets directly from a local CD image or extracted folder. Vite serves the app during development and builds a static site suitable for GitHub Pages.

## Run locally

Use Node.js 22.12 or newer (24+ recommended).

```sh
npm install
npm run dev
```

Open http://127.0.0.1:5173/viewer.html. Put the original CD at `game/CD/Syndicate.bin`, then click **Load game/CD**. Alternatively, use **Open CD image** to select a single-track Mode 1 `.bin` (2352-byte sectors) or `.iso` (2048-byte sectors). **Open folder** accepts an extracted asset tree, including a standalone DATA folder.

The browser reads selected files locally. The original `game/` directory is ignored by Git, and original files are never copied into the production bundle. No asset conversion is required before browsing.

## Viewer

- Base game, American Revolt, and both SB16 variants remain separate.
- Terrain tiles, isometric maps with layer controls, and mission section metadata.
- Planar game sprites, menu sprites, menu fonts, monochrome fonts, and multipart animations.
- VGA palettes, logos, country masks, launcher screens, and the PBM/LBM image.
- Bullfrog FLIC movies with frame seeking and adjustable playback rate.
- Every indexed VOC sound sample, decoded to WAV with a waveform and native audio controls.
- XMI song selection and OPL synthesis using the original `SAMPLE.AD` instrument bank. Rendering runs in a worker; WAV previews can be saved.
- Mission text, PDFs, file metadata, decoded hex views, and original/decoded downloads for every file.

Unresolved resources retain their complete bytes. HREQ glyph layout is explicitly experimental. Launcher FONT and LIGHT resources, DOS executables, and driver resources have byte inspection rather than a complete semantic preview. Animation/movie preview cadence is adjustable, and original intro sound cues and game event timing are not yet implemented. Music is an OPL approximation, not cycle-exact emulation; rendering is capped at ten minutes per song.

## Checks

```sh
npm test
npm run test:assets
npm run test:music
npm run build
npm run preview
```

Unit tests use small synthetic fixtures and need no proprietary files. `test:assets` checks every file on the original CD, including RNC CRCs and complete sprite/movie/sound decoding. `test:music` renders the first ~11 seconds of every XMI song and verifies non-silent output with the original timbres. Both accept an alternative image path after `--`.

## GitHub Pages later

`npm run build` writes `dist/`. The relative Vite base supports a GitHub Pages repository subpath. Publish only `dist/`; the deployed viewer uses **Open CD image** or **Open folder** because the development-only CD endpoint is absent. The root `index.html` redirects to `viewer.html`.

No GitHub repository or deployment has been created yet.

## Research and dependencies

See [docs/README.md](docs/README.md), [docs/viewer.md](docs/viewer.md), and [THIRD_PARTY.md](THIRD_PARTY.md). The documentation and inventory describe the supplied CD and distinguish verified fields from open research questions. Original game assets remain the user's local inputs.
