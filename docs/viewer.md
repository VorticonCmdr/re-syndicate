# Browser viewer implementation

The entry point is `viewer.html`, served by Vite. There is no UI framework. `src/disc.js` reads a single-track Mode 1 BIN or ISO, traverses ISO 9660 directories, copies original file extents, and decompresses RNC on demand. Extracted folders use the same asset interface. Dependencies are always resolved within the selected file's directory, so expansion and SB16 resources are not accidentally mixed.

Graphics decoders return dimensions plus indexed pixels with a separate transparent sentinel. Canvas conversion applies the selected original VGA palette. Movies retain their own RGB palette and delta framebuffer. Map columns reference offsets relative to byte 12; ANI sprite references divide TAB byte offsets by six. Raw bytes remain available for every asset and are never patched for compatibility.

VOC previews preserve source rate metadata and stable sample IDs. Repeat markers are shown, with one stored cycle played. All encountered CD sound blocks are PCM codec 0, plus repeat-start and repeat-end markers. XMI is read by libADLMIDI; the original AIL instrument records are installed through its bank API before rendering. Preview WAV generation runs in a worker and is cancellable by selecting another asset.

## Local verification

The JavaScript decoders were checked against every one of the 1,834 CD entries: 574 RNC streams, 19,984 sprite table entries, 236 maps, 10,750 displayed movie frames, 528 VOC samples, and 35,792 animation frame/element chains. Twenty-four XMI songs across all four roots were checked for non-silent output using SAMPLE.AD. Counts include identical resources in different roots.

An additional FLIC edge case was found while decoding: MENDLOSE's closing ring frame declares two subchunks but physically has only one. The 136 displayed frames are complete. The parser traverses physical chunks and validates subchunk counts for displayed frames, excluding the extra closing frame from playback.

Browser checks cover disc loading, indexed graphics, map rendering, animation controls, movies, audio, song rendering, search, and edition selection. These checks establish viewer behavior, not full game-engine fidelity.

## Remaining research

HREQ uses an experimental 8 × 16 planar interpretation. Launcher FONT/LIGHT and executable/driver formats are exposed as bytes. Mission structures show established section boundaries, while entity/objective semantics remain incomplete. Original movie cadence, intro synchronized samples/subtitles, palette changes driven by gameplay, and original hardware mixing still require engine work.

The development server provides only a fixed `game/CD/Syndicate.bin` endpoint on loopback. The endpoint is absent from the production site. Hosted viewers require local file selection. Vite's relative asset base permits repository-subpath hosting on GitHub Pages.
