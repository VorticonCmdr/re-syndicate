# COM — flat DOS executable

## Local file

`game/ASKECHO.COM` is 8,320 bytes. Its opening bytes are `8C CA 2E 89`, rather than an MZ signature. The host file identifier reports a DOS COM executable. Together, these observations support identifying it as a flat DOS program.

## Format

A traditional COM file is a raw program memory image without a structured executable header or relocation table. Its limited single-segment model imposes a size limit of approximately 64 KiB. Some later DOS programs retained a `.COM` extension while actually using MZ executable headers, so inspect the bytes as well as the filename. [Microsoft: COM and EXE history](https://devblogs.microsoft.com/oldnewthing/20080324-00/?p=23033/)

DOS COM programs conventionally begin execution at offset `0x100` within their loaded segment; a disassembler should use the DOS COM loading model rather than interpreting the file as a modern Windows executable. [DosWorld COM build and loading notes](https://github.com/DosWorld/toc/blob/master/DOCS/BUILD.MD)

## Role in this package

`network.bat` contains:

```bat
askecho /N "set IP=" "+Host's IP Address? " > SetIP.bat
call setip
```

This shows that ASKECHO is used to obtain input and write a batch command setting `IP`. The exact meaning of its switches has not been verified independently; this document does not claim a complete ASKECHO command reference.

Inspect with a hex viewer or a 16-bit x86 disassembler. To run it, use a compatible DOS environment such as DOSBox. Preserve the binary bytes when copying or editing.
