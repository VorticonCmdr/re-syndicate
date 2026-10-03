# RNC — Rob Northen method-1 compression

The CD contains 574 files starting with `52 4E 43 01`. Compression is independent of the extension: DAT, TAB, ANI, and PAL resources can all be wrapped. All 574 decoded successfully with matching packed and unpacked CRCs. [Audit](cd-validation.json)

## Header

| Byte offset | Size | Meaning |
| --- | ---: | --- |
| 0 | 3 | ASCII `RNC` |
| 3 | 1 | Method: 1 in this image |
| 4 | 4 | Unpacked byte length, big-endian |
| 8 | 4 | Packed payload length, big-endian |
| 12 | 2 | Unpacked CRC |
| 14 | 2 | Packed CRC |
| 16 | 1 | Leeway byte; not used as an output length |
| 17 | 1 | Pack/block count |
| 18 | variable | Compressed payload |

CRC is CRC-16/ARC, initialized to zero, reflected polynomial `0xA001`, no final XOR. Method 1 combines Huffman-coded literal lengths, distances, and match lengths. The header uses big-endian integers, while the implementation consumes compressed bits least-significant-bit first; do not infer bit order from header order. [Verified decoder](https://github.com/Kartones/syndicate-map-viewer/blob/0c40aac74cb0d4b6d5e922a637c3e23092898371/readers/rnc-decompressor.js), [FreeSynd decoder](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/utils/dernc.cpp)

Reject short headers, unsupported methods, packed ranges outside the file, oversized output allocations, invalid backreferences, and CRC mismatches. A robust production decoder also checks actual output length and every buffer access; successful use of a reference implementation is not a security audit of it.

Example: `HBLK01.DAT` is 117,484 bytes on CD: 18-byte header + 117,466-byte payload, expanding to 321,664 bytes. Keep compressed originals immutable and return decoded bytes to the resource loader. FreeSynd uses this transparent loading pattern. [Original-file loader](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/utils/file.cpp)
