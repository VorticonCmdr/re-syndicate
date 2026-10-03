# HBLK DAT — planar map tile graphics

`HBLK01.DAT` expands from 117,484 to 321,664 bytes. The file is identical by stored hash across the four game roots. Its first 6,144 bytes are 256 tile entries, each with six little-endian `u32` offsets into the complete decoded file. [Inventory](cd-inventory.json)

Each tile is 64 × 48 pixels, composed of six 32 × 16 subtiles. Subtile data is 16 rows × 20 bytes. Each row contains four transparency bytes followed by four bytes for each of the four color bitplanes. Within each byte, read bit 7 first. A set transparency bit means transparent; otherwise combine planes with weights 1, 2, 4, 8. Rows are stored bottom first. [FreeSynd tile decoder](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/gfx/tilemanager.cpp)

For offset entry `i * 3 + j`, `i` selects the left/right half, and output Y is `(2 - j) * 16`. Offset values below 6,144 denote an absent subtile in the reference implementation. Initialize absent areas to transparency. Valid subtile offsets must have 320 bytes available; shared subtiles need not be duplicated. Every local subtile range passed that check. [Audit](cd-validation.json)

Render through the selected map palette. Use a separate alpha value in the port so transparency does not collide with legitimate palette colors. This file supplies tile images, not collision rules; load [COL data](map-columns.md) too.
