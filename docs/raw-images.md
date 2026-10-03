# Raw indexed DAT images and atlases

These resources have no sprite TAB. Optional RNC compression must be removed first.

| Resource | Decoded bytes | Layout/interpretation |
| --- | ---: | --- |
| `MCONSCR.DAT` | 64,000 | Size consistent with one 320 × 200 indexed screen; verify rendering |
| `MLOGOS.DAT` | 40,960 | 40 consecutive 32 × 32 indexed logos |
| `MMINLOGO.DAT` | 10,240 | 40 consecutive 16 × 16 indexed logos |
| `MMAPBLK.DAT` | 140,800 | 50 consecutive 64 × 44 country masks; nonzero pixels mark country shape |
| Launcher `DATA/MAIN.DAT` and seven related screens | 64,768 each | Size consistent with 64,000 pixel bytes + 768 palette bytes; provisional |
| Launcher `DATA/LIGHT.DAT` | 8,192 | Auxiliary data; meaning unresolved |

The logo layouts and the special recolor byte `FE` are implemented by FreeSynd. Preserve these byte values: an ordinary image conversion can erase the dynamic recoloring behavior. [Logo renderer](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/gfx/screen.cpp)

The other size observations are from the CD and are not proof of row ordering or palette placement. The 64,768-byte screens are launcher/setup assets under root `DATA`, distinct from gameplay resources under `SYNDICAT/DATA`. Render against the original launcher before adopting their provisional pixel/palette split.

The country-mask layout is now verified from the original bytes (140,800 = 50 × 64 × 44) and the [FreeSynd world-map renderer](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/menus/mapmenu.cpp). The engine supplies ownership color at draw time. The viewer displays the masks with transparency, without inventing ownership state. Launcher screens and MCONSCR also render as indexed screens in the viewer, but have not been compared against DOS execution.
