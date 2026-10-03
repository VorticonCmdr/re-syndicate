# MAP DAT — tile-column map

Both base and expansion roots contain 59 maps. All are 128 × 96 × 12 after decompression, and every column reference was checked against decoded length. Base `MAP01.DAT` decodes to 52,632 bytes. [Audit](cd-validation.json)

## Layout

The first three little-endian `u32` values are X column count, Y column count, and vertical tile count Z. Starting at byte 12 is an array of `X × Y` little-endian `u32` column offsets. Each offset points to a stack of Z one-byte tile IDs, **relative to byte 12**:

```text
column = y * X + x
address = 12 + offsets[column] + z
```

The offsets already locate the byte stack. Do not multiply them by Z. Shared offsets are allowed and are common in the local maps. Tile IDs refer to `HBLK01.DAT`; tile properties come from `COL01.DAT`. [FreeSynd map loader](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/map.cpp)

Check dimensions before multiplying them, ensure the offset table fits, and ensure `12 + offset + Z` stays within decoded bytes. Preserve the original 12 stored vertical layers; FreeSynd's extra empty layer is an in-memory engine choice.

A mission's map number comes from `GAME*.DAT`, not necessarily its mission filename number. All 60 levels in each root resolve to an existing map in that same root. See [level data](game-data.md).
