# TAB — sprite indexes and sound records

The CD contains 46 TAB files. Decompress RNC first. Two distinct schemas are verified here; selecting one solely from `.TAB` is incorrect.

## Sprite tables

`HSPR*`, `HPOINTER`, `MSPR*`, `MFNT-0`, and launcher `FONT` use six-byte entries:

| Offset within entry | Type | Meaning |
| --- | --- | --- |
| 0 | `u32le` | Absolute byte offset into paired decoded DAT |
| 4 | `u8` | Width |
| 5 | `u8` | Height |

Base counts: HSPR 1,802; MSPR 1,180; MFNT 205; HPOINTER 7. Empty entry zero is present. Offsets already include any DAT header; do not add another two bytes. The pixel encoding is selected by the resource family. [Sprite-table reader](https://github.com/Kartones/syndicate-map-viewer/blob/0c40aac74cb0d4b6d5e922a637c3e23092898371/readers/sprite-reader.js)

## Sound tables

`SOUND*`, `GSOUND*`, and `ISNDS*` use 32-byte records. The first record carries the bank length at byte 26. Following records contain DAT offset at byte 18 (`u32le`) and sample length at byte 26 (`u32le`). All local bank ranges and total sample lengths were checked. Preserve the remaining bytes as metadata until their semantics are verified. See [sound banks](sound-banks.md).

Do not flatten sound entries or remove short samples: that changes identifiers. Do not read a sound TAB using the six-byte sprite schema. [Audit](cd-validation.json)
