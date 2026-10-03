# HFNT DAT — monochrome font table

`HFNT01.DAT` expands from 1,047 to 1,707 bytes. The first 640 bytes hold 128 five-byte character entries: `u16le offset`, `u8 width`, `u8 height`, `u8 extra`. Remaining bytes contain one-bit glyph pixels. [Inventory](cd-inventory.json)

FreeSynd treats offsets as absolute positions in the decoded file, not relative to the end of the table. `FFFF` is a special no-bitmap entry; zero offsets are ignored. Its character renderer uses one byte per row through width 8 and two bytes per row above 8. The fifth table byte's semantics are not established by that loader. [HFont implementation](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/gfx/font.cpp)

Preserve raw character codes and distinguish absent glyphs from intentional spacing. Validate `offset + row_bytes * height` against decoded length. This font is separate from the [MFNT menu sprites](menu-sprites.md) and [HREQ HUD font](hreq.md).

The older specification describes offsets relative to the data array; the inspected loader disagrees. Use the original CD and concrete rendering checks to resolve edge cases rather than importing that statement unchanged.

The eight-pixel boundary is checked against HChar::set (`w < 9`) and a synthetic two-row glyph test in the viewer. Nine actual character entries on this CD have width 8; using two bytes per row for them produces incorrect glyphs.
