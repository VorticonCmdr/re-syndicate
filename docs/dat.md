# DAT — resource-family dispatch

`.DAT` is a filename convention covering many independent binary and text formats. The CD has 1,700 DAT entries. Resolve the selected asset root first, then remove an optional [RNC envelope](rnc.md) before choosing a decoder.

| Filename family | Decoder reference |
| --- | --- |
| `HBLK01.DAT` | [Planar map tiles](map-tiles.md) |
| `COL01.DAT` | [Tile properties](map-columns.md) |
| `MAP*.DAT` | [Map columns and tile IDs](map-data.md) |
| `GAME*.DAT` | [Level entities and objectives](game-data.md) |
| `HPAL*.DAT`, `HPALETTE.DAT` | [VGA palettes](pal.md) |
| `HSPR*.DAT`, `HPOINTER.DAT` | [Planar sprites](sprite-data.md) |
| `MSPR*.DAT`, `MFNT-0.DAT` | [Menu sprite and font runs](menu-sprites.md) |
| `HFNT01.DAT` | [Monochrome font](hfnt.md) |
| `HREQ.DAT` | [Planar HUD font](hreq.md) |
| `MISS*.DAT` | [Localized briefings](mission-text.md) |
| `INTRO.DAT`, movie/menu transitions | [Bullfrog FLIC](flic.md) |
| `SOUND*`, `GSOUND*`, `ISNDS*` | [VOC sound banks](sound-banks.md) |
| Logos, menu backgrounds, launcher screens | [Raw indexed images](raw-images.md) |

All names and sizes are present in [cd-inventory.json](cd-inventory.json). Use signatures and family context together. `GAMEDG.DLL` and `GAMEFM.DLL` are drivers, not levels, despite their shared filename prefix. Unrecognized DAT families should fail with a descriptive unsupported-format error rather than being guessed as bitmaps.
