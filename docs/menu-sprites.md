# Menu sprite and font DAT — distinct run encodings

Base `MSPR-0.DAT` expands to 138,145 bytes; its TAB has 1,180 entries. `MFNT-0.DAT` is uncompressed at 5,962 bytes and has 205 TAB entries. Use the original `MSELECT.PAL`. Both DATs begin with a nonzero two-byte count/prefix and use absolute TAB offsets. [Inventory](cd-inventory.json)

## MSPR signed runs

Read rows top to bottom. Each control is signed `i8`: positive N copies N subsequent palette bytes, negative N skips -N transparent pixels, and zero ends the row. Leave any unfilled row tail transparent. The expansion `MSPR-0-D.DAT` uses a different payload and must retain its paired table. [MSPR decoder](https://github.com/Kartones/syndicate-map-viewer/blob/0c40aac74cb0d4b6d5e922a637c3e23092898371/entities/menu-sprite.js), [FreeSynd run decoder](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/gfx/sprite.cpp)

## MFNT controls

The font reader implements additional controls: `00` ends the row; `FE N` skips N-1 transparent pixels; `FF N` copies N literal pixels; values `01..7F` copy that many literal pixels; other values become single literal pixels. Palette value `FC` is treated as transparent by this reference decoder. [MFNT implementation](https://github.com/Kartones/syndicate-map-viewer/blob/0c40aac74cb0d4b6d5e922a637c3e23092898371/entities/menu-sprite.js)

The local font prefix starts `CD 00 FE 01 FC 00 FF 03 ...`, demonstrating why a universal signed-run decoder is insufficient. The exact font controls should be validated through complete glyph rendering before final compatibility is claimed; this pass inspected the control bytes and verified table starts, not every rendered glyph.

Check control-stream bounds and output row width independently. Return indices plus alpha instead of recoloring source bytes. Menu font glyph mapping also depends on engine character mappings, not merely sprite order.
