# EXE — DOS MZ executable

## Local file

`game/netbios.exe` is 24,402 bytes and starts with `4D 5A` (`MZ`). The host file identifier reports an MS-DOS executable.

## Header and layout

MZ fields are little-endian. The header describes file size, relocation entries, memory allocation, and the initial register state. Header length is expressed in 16-byte paragraphs. [Kaitai Struct MZ specification](https://formats.kaitai.io/dos_mz/)

The following values were decoded from this file:

| Offset | Field | Value |
| --- | --- | --- |
| `0x00` | Signature | `MZ` |
| `0x02` | Bytes in last page | 338 |
| `0x04` | Pages, including final page | 48 |
| `0x06` | Relocation entries | 80 |
| `0x08` | Header paragraphs | 32 (512 bytes) |
| `0x0A` | Minimum extra paragraphs | 0 |
| `0x0C` | Maximum extra paragraphs | 65,535 |
| `0x0E` | Initial relative SS | `0x0000` |
| `0x10` | Initial SP | `0x0000` |
| `0x12` | Checksum field | `0xBB8E` |
| `0x14` | Initial IP | `0x3208` |
| `0x16` | Initial relative CS | `0x0010` |
| `0x18` | Relocation table offset | `0x001E` |
| `0x1A` | Overlay number | 0 |

Declared size is `(48 - 1) × 512 + 338 = 24,402` bytes, matching the actual size. The 80 four-byte relocation entries fit within the 512-byte header. This follows the size and relocation rules in the [Kaitai specification](https://formats.kaitai.io/dos_mz/). The checksum field was read, not validated.

## Role and tools

`network.bat` executes `netbios` after its IPX connection commands. DOSBox's manual describes this helper sequence for games requiring NetBIOS. The local binary's publisher and version have not been authenticated. [DOSBox manual](https://www.dosbox.com/DOSBoxManual.html)

Use an MZ-aware parser or a DOS-aware disassembler; use DOSBox or compatible DOS to execute it. An MZ signature alone does not distinguish all DOS and Windows executable variants. [libexe executable format documentation](https://github.com/libyal/libexe/blob/main/documentation/Executable%20%28EXE%29%20file%20format.asciidoc)

## Original CD executables

The CD has 26 EXE entries, including the launcher, installer, document reader, DOS/4GW runtimes, and base/expansion MAIN/SMAIN and INTRO/SINTRO programs. They were inventoried but not executed. `SYNDICAT/MAIN.EXE` has an LE secondary header at byte 10,424; its MZ prefix alone does not describe the complete program. See [LE/LX](le-lx.md).

These programs are useful evidence for behavior and hardcoded tables. The proposed native port loads the original assets through native decoders; the present research does not implement execution of their DOS machine code.
