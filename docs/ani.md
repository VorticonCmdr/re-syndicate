# ANI — animation starts, frames, and elements

The CD has 12 ANI entries: the same three files in each of four resource roots. All are RNC-wrapped. They expand to:

| File | Decoded bytes | Records | Schema |
| --- | ---: | ---: | --- |
| `HSTA-0.ANI` | 3,940 | 1,970 | `u16le` first frame index |
| `HFRA-0.ANI` | 71,584 | 8,948 | 8-byte frame |
| `HELE-0.ANI` | 104,860 | 10,486 | 10-byte element |

A frame is `u16 first_element`, `u8 width`, `u8 height`, `u16 flags`, `u16 next_frame`. An element is `u16 sprite_reference`, `i16 x`, `i16 y`, `u16 flipped`, `u16 next_element`. Multibyte fields are little-endian. Frame and element links are record indices, but **sprite_reference is a byte offset into the six-byte sprite TAB**. Require divisibility by six and divide to obtain the sprite index. [FreeSynd original ANI loader](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/gfx/spritemanager.cpp), [map-viewer ANI reader](https://github.com/Kartones/syndicate-map-viewer/blob/0c40aac74cb0d4b6d5e922a637c3e23092898371/readers/ani-reader.js)

Every local start, frame link, element link, and converted sprite reference was validated across all four roots. [Audit](cd-validation.json) Element zero is the end sentinel; frame links can loop intentionally. Bound traversal without rejecting legitimate animation loops. Signed X/Y offsets are essential when assembling multipart entities.

Do not synthesize animation timing from these records alone. Neither these schemas nor this structural audit establishes the original frame cadence or game-state animation selection rules.
