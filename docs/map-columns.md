# COL DAT — tile classification

`COL01.DAT` is 127 bytes compressed and exactly 256 bytes after RNC decoding: one classification byte for each HBLK tile ID. It is identical across the four game roots. [Inventory](cd-inventory.json)

The FreeSynd switch maps values 1–4 to the four slopes; 5 to ground; 6–9 to road-side variants; 10 to wall; 11 to road curve; 12 to handrail/light; 13 to roof; 14 to pedestrian crossing; and 15 to road marking. Unrecognized values use its none type. [Classification decoder](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/gfx/tilemanager.cpp)

Keep the original byte values as well as the interpreted classification. Walkability depends on neighboring layers and engine rules; this table alone is not a complete navigation mesh. Validate the 256-byte decoded length and keep tile IDs aligned with the [tile graphics](map-tiles.md).
