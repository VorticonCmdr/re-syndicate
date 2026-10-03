# PAL and HPAL DAT — VGA color palettes

`MSELECT.PAL` is 679 bytes on CD and expands to 768 bytes. All `HPAL01..05.DAT` and `HPALETTE.DAT` also expand to 768 bytes. The layout is 256 consecutive RGB triples; components use the VGA 0–63 range. Map sprites use the 16-color subset, while menu graphics need the full indexed palette. [Palette reader](https://github.com/Kartones/syndicate-map-viewer/blob/0c40aac74cb0d4b6d5e922a637c3e23092898371/readers/palette-reader.js)

Preserve the original six-bit components. For an eight-bit display, specify a consistent scaling rule such as `(v << 2) | (v >> 4)`; simple `v * 4` tops out at 252 and can differ visually. This scaling choice is a port recommendation and must be compared with original output.

Movie palette chunks are a separate encoding and may use eight-bit components; do not apply the static palette rule indiscriminately. [FreeSynd movie palette handling](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/gfx/fliplayer.cpp)

Do not bind a different palette just because it has 768 bytes. Keep palettes associated with the selected map/menu context and preserve indices until rendering. RNC detection applies to `.PAL` as well as `.DAT`.
