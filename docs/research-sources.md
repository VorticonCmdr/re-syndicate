# Research sources, evidence, and remaining work

## Primary implementation references

| Project | Inspected revision | Relevant areas |
| --- | --- | --- |
| [FreeSynd](https://github.com/winterheart/freesynd/tree/b8c05e606d75fcd320ce02b584f4cc427799b110) | `b8c05e606d75fcd320ce02b584f4cc427799b110` | Map/tile/sprite loading, ANI, font, mission state, movie chunks, audio, transparent RNC loading |
| [Syndicate map viewer](https://github.com/Kartones/syndicate-map-viewer/tree/0c40aac74cb0d4b6d5e922a637c3e23092898371) | `0c40aac74cb0d4b6d5e922a637c3e23092898371` | CRC-checked RNC decoder, palette reader, sprite indexes, distinct MFNT/MSPR controls, ANI sprite-reference conversion |
| [SyndicatFX](https://github.com/swfans/syndicatfx/tree/36320614c4c76363a9d225ab5022123ca70cfd83) | `36320614c4c76363a9d225ab5022123ca70cfd83` | Syndicate Plus reconstruction, original resource names, VOC handling, driver/backend comparison |

The source repositories were inspected without building or installing them. File-specific references throughout the documentation link to these pinned revisions. Implementations sometimes disagree; an observed layout in this image takes precedence over a generic description.

Additional references include [libsyndicate's historical reverse engineering](https://icculus.org/libsyndicate/libsyndicate.html), [the original AIL 2.14 README mirror](https://github.com/Tronix286/AIL2/blob/master/READ.ME), [SDL_image's PBM/LBM reader](https://github.com/libsdl-org/SDL_image/blob/main/src/IMG_lbm.c), [Open Watcom's DOS/4GW guide](https://openwatcom.org/ftp/manuals/current/fpguide.pdf), and [Adobe's PDF specification archive](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/).

## What was done with this image

1. Read ISO 9660 directories directly from the 2,048-byte user-data regions of the 2,352-byte raw Mode 1 sectors. Verify duplicated endian fields and extent bounds.
2. Record 1,834 paths, file sizes, extents, signatures, and SHA-256 hashes. An independent archive reader listed the same 1,834 files from a temporary payload-only ISO view.
3. Copy research resources to temporary storage without changing the supplied image. Use the pinned map viewer's `decompressRnc` implementation on every RNC file. All 574 packed and unpacked CRC checks passed; decoded hashes are recorded.
4. Compare stored hashes and filenames between base, expansion, and SB16 roots. Stored differences indicate distinct input bytes; they do not automatically imply different decoded content.
5. Parse all four game roots. Verify map offsets; 116,010-byte level sizes and map IDs; sprite entry starts and planar extents; ANI sizes, links, and sprite offsets; tile subtile bounds; sound-bank offsets and lengths.
6. Scan 104 Bullfrog movie streams using their 12-byte file header, 16-byte frame markers, and individual payload-chunk lengths. All streams end cleanly; every stream has one more frame marker than its declared frame count.

[cd-inventory.json](cd-inventory.json) is reproducible using the supplied inventory utility. [cd-validation.json](cd-validation.json) is a research snapshot, not a runtime test suite. Repeating the full asset audit requires reconstructing temporary copies and using the pinned decoder; that complete audit workflow is not packaged as a standalone port tool.

## Consequential differences from older notes

- MAP offsets address bytes relative to byte 12; they are not column numbers to multiply by map height.
- HELE references address six-byte sprite TAB records; they are not already sprite indices.
- The CD supplies a fifth briefing language, Spanish.
- MFNT has controls beyond the generic signed MSPR run encoding.
- The movie header is shorter than conventional FLC, and frame-size skipping fails on these files.
- GAME objective/tail boundaries differ between historical documentation and one inspected loader.
- A complete same-extension file set is not proof of Syndicate Plus compatibility; the inspected FreeSynd INSTALL explicitly excludes that edition.

## Remaining research for a faithful port

| Area | Next evidence needed |
| --- | --- |
| Sprite/font correctness | Render all decoded glyphs and sprites against original screenshots; verify MFNT controls and HSPR alternate selection |
| HREQ | Establish exact record stride, bit use, transparency, and character map from original renderer |
| Game state | Verify entity field meanings, scenario instructions, objective count/tail, behavior tables, and expansion rules |
| Movies | Verify closing-frame treatment, frame cadence, input interruption, sound, and subtitles against original playback |
| Sound | Decode all VOC block variants and compare playback rates/sample IDs; verify optional legacy rate fixes |
| FM music | Decode original AD/OPL timbre bank details, sequence selection, and synthesis configuration |
| Raw/launcher graphics | Render provisional layouts; determine MMAPBLK layout and LIGHT data meaning |
| Binary INF/CAT | Trace metadata/installer records if original launcher or reader-package reconstruction becomes part of scope |

These unresolved areas are marked in their format references. Structural validity establishes that files can be interpreted consistently; it does not establish identical gameplay or presentation.
