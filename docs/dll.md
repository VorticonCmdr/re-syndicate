# DLL — legacy game audio drivers

The disc has eight DLL entries: `GAMEDG.DLL` (8,464 bytes) and `GAMEFM.DLL` (19,968 bytes) in each of four game data roots. Their first bytes are MZ, and the secondary header is LX: GAMEDG points to byte 144 and GAMEFM to byte 128. They must be distinguished from 116,010-byte GAME DAT mission files. [Inventory](cd-inventory.json)

These are linear-executable modules rather than PE files. See [LE/LX](le-lx.md) for the verified secondary signatures. The exact driver ABI still requires the original loader. [Executable format reference](https://github.com/libyal/libexe/blob/main/documentation/Executable%20%28EXE%29%20file%20format.asciidoc)

The names and accompanying AIL resources suggest digital and FM drivers, but exact exports and loading behavior were not traced. The proposed port supplies native audio and music backends that consume the original [sound banks](sound-banks.md), [XMI](xmi.md), and instrument banks, while retaining driver files in the CD inventory. FreeSynd provides an example of this backend approach. [Audio implementation](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/sound/audio.cpp)
