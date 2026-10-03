# Original CD assets and port requirements

The port should read the supplied `game/CD/Syndicate.bin` through its CUE layout and ISO 9660 directory, then decode the original resources in memory. Converted PNGs, WAVs, or JSON can be optional caches or inspection outputs; they should not become required replacements for the originals.

## Verified CD layout

The disc has **1,834 file entries**, including **574 RNC method-1 compressed files**. All 574 passed packed and unpacked CRC checks using the [map viewer's decoder](https://github.com/Kartones/syndicate-map-viewer/blob/0c40aac74cb0d4b6d5e922a637c3e23092898371/readers/rnc-decompressor.js). The directory walk records every file's path, extent, size, prefix, and SHA-256 in [cd-inventory.json](cd-inventory.json).

| Asset root inside CD | File count | Role |
| --- | ---: | --- |
| `SYNDICAT/DATA/` | 439 | Base-game resource set |
| `DATADISK/DATA/` | 444 | Expansion resource set; filenames and data differ |
| `SB16/SYNDICAT/DATA/` | 439 | Alternate base-game audio variant |
| `SB16/DATADISK/DATA/` | 444 | Alternate expansion audio variant |
| `DATA/`, `SB16/DATA/` | 11 each | CD launcher/setup resources |

Each of the four game roots has 59 map files and 60 `GAME*.DAT` level files. Every level's map ID resolves within its root. All decoded maps are 128 × 96 columns, each with 12 vertical tiles. [Structural audit](cd-validation.json)

## Select a coherent resource set

Use `SYNDICAT/DATA/` as the initial base-game profile. Keep expansion selection explicit. Compared with base data, `DATADISK/DATA/` has 149 common filenames whose stored hashes differ, 12 additional names, and 7 base-only names. Sprite filenames change to `HSPR-0-D`, `HSPR-1-D`, and `MSPR-0-D`; expansion audio adds `SOUND-D` and `GSOUND-D` banks. Matching extensions do not make these files interchangeable.

For the SB16 base profile, only `SOUND-0.DAT` and `SOUND-0.TAB` differ from the regular base root. They must be selected as a pair: the decoded bank sizes are 216,176 and 205,088 bytes respectively. Full filename differences are recorded in [cd-validation.json](cd-validation.json).

FreeSynd's installation document explicitly excludes Syndicate Plus, so its loaders are useful references rather than proof of complete compatibility. [FreeSynd installation requirements](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/INSTALL) SyndicatFX specifically targets Syndicate Plus and supplies another implementation to compare. [SyndicatFX source](https://github.com/swfans/syndicatfx)

## Loader pipeline

1. Resolve the ISO path within one selected profile; strip the ISO version suffix such as `;1`, retaining the canonical original filename.
2. Read the file extent from raw Mode 1 sector payloads. Preserve the BIN and originals unchanged.
3. If the first bytes are `RNC` plus method 1, check lengths and CRCs and decompress in memory. Otherwise use the original bytes.
4. Dispatch by resource family, not just extension: `.DAT` includes maps, level records, sprites, palettes, text, movies, sound banks, and raw images.
5. Keep palette indices until rendering; preserve animation links, signed offsets, sprite order, and sample IDs.
6. Cache by disc/file hash plus profile and decoder version. Maintain separate simulation state instead of writing changes into level data.

The format references describe exact layouts, observed sizes, bounds checks, and remaining unknowns. This pipeline is a proposed port design, not an implemented game engine.

## Critical compatibility details

- MAP offsets are byte offsets relative to byte 12.
- `HELE` sprite references are byte offsets into six-byte TAB records; divide by six.
- Sprite TAB entries are six bytes, while sound TAB records are 32 bytes.
- Menu font encoding differs from the signed-run encoding of menu sprites.
- Bullfrog movies use a 12-byte file header, and frame-header sizes cannot be used as normal enclosing frame extents in this edition.
- The CD includes five briefing languages, including Spanish; older references list only four.
- Game logic is not wholly described by assets. Objectives, AI, UI behavior, weapon rules, and movie timing also require engine research and behavior verification.

## What has been verified

All files were read and hashed directly from the supplied image. Every RNC stream passed CRC checks. Across all four game roots, map column ranges, level sizes and map references, sprite-table starts and planar ranges, animation references, tile subtile ranges, and sound-bank offsets/lengths passed structural checks. Movie chunk streams were scanned in all four game roots (25 + 27 + 25 + 27 files), with no leftover bytes. Pixel rendering, gameplay, audio playback, and timing fidelity have not been verified. [Audit results](cd-validation.json)

The reusable inventory command is:

```text
python3 tools/cd_inventory.py game/CD/Syndicate.bin --output docs/cd-inventory.json
```

It is scoped to this single-track Mode 1 image, not a general mixed-mode ISO reader. Research decoding took place in temporary copies; no original resource was changed.
