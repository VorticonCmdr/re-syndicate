# LE/LX — protected-mode executable modules

The CD contains executable variants beyond plain DOS MZ:

| File | Secondary-header location | Signature |
| --- | ---: | --- |
| `SYNDICAT/MAIN.EXE` | 10,424 | `LE` |
| `SYNDICAT/DATA/GAMEDG.DLL` | 144 | `LX` |
| `SYNDICAT/DATA/GAMEFM.DLL` | 128 | `LX` |

These locations were read from the little-endian pointer at DOS-header offset 0x3C and checked against the original file bytes. The pointer is not meaningful in every MZ file; the root DOS4GW.EXE did not provide a valid secondary header through that field.

Open Watcom documents LE as the protected-mode format used by DOS/4GW and distinguishes the LX variation. Their structures include object/page tables and relocation/fixup information, rather than the modern PE image layout. [DOS/4GW programming guide](https://openwatcom.org/ftp/manuals/current/fpguide.pdf), [linker format documentation](https://openwatcom.org/ftp/manuals/current/lguide.pdf)

A native asset-based port can replace the platform execution and audio-driver backend. Reconstructing engine behavior or loading these modules themselves requires separate executable analysis; their complete imports, exports, fixups, and embedded constants were not decoded in this pass.
