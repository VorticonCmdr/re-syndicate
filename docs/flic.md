# Bullfrog FLIC DAT — movies and menu transitions

Base game has 25 movie files; expansion has 27, adding `MULTIOPT.DAT` and `MULTIOUT.DAT`. All scanned files use `AF12` at bytes 4–5 and dimensions 320 × 200. Their complete chunk streams were scanned across all four roots (104 file entries). [Audit](cd-validation.json)

## Edition-specific header

The header is **12 bytes**, not the usual 128-byte FLC header:

| Offset | Type | Observed meaning |
| --- | --- | --- |
| 0 | `u32le` | 12 in the inspected files; not physical file length |
| 4 | `u16le` | `0xAF12` |
| 6 | `u16le` | Declared animation frame count |
| 8 | `u16le` | Width |
| 10 | `u16le` | Height |

Chunks start at byte 12. Ordinary chunk headers are `u32le size`, `u16le type`. Frame marker `F1FA` has a 16-byte header with subchunk count, delay, reserved, and width/height overrides. Known payload types are 4 (palette), 7 (word-oriented delta), and 15 (byte runs). [FreeSynd FLIC parser](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/gfx/fliplayer.cpp)

## Confirmed loader traps

A naive scanner that jumped by each frame marker's declared size failed after the first frame. Advancing 16 bytes for the frame header and then traversing each payload chunk by its own length consumed every scanned stream without leftovers. This agrees with FreeSynd's chunk-based traversal. Do not treat frame size as a trustworthy enclosing extent.

Each scanned stream contains exactly one more frame marker than the header's declared count: `MSELECT.DAT` declares 23 and has 24; `INTRO.DAT` declares 997 and has 998. This is consistent with a closing/ring frame but its playback role must be confirmed. Avoid using EOF alone to decide which frames should be displayed.

Retain indexed framebuffer and palette state across delta frames. Introduction sound/subtitle timing is represented in engine code as well; the movie alone does not establish a complete synchronized presentation. Rendering and timing were not verified in this research pass.

Complete browser decoding revealed that MENDLOSE’s extra closing frame physically lacks one declared subchunk. The 136 displayed frames are complete. Validate displayed frame chunk counts, but scan the closing frame physically rather than rejecting the playable movie for its unused ring-frame metadata. All 10,750 displayed frames across four roots pass the new decoder.
