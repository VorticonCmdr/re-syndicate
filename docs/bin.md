# BIN — raw Mode 1 CD image

## Local identification

`game/CD/Syndicate.bin` is 70,661,136 bytes, exactly 30,043 sectors of 2,352 bytes. Its companion [CUE sheet](cue.md) declares `MODE1/2352`.

The first sector begins with the CD synchronization pattern `00 FF FF FF FF FF FF FF FF FF FF 00`. Its next bytes are `00 02 00 01`: a sector address followed by mode byte `01`. At byte offset `16 × 2352 + 16 = 37,648`, the payload starts with `01 43 44 30 30 31 01 00` (including `CD001`). These direct observations support identification as a raw data CD image containing an ISO 9660 volume descriptor, rather than an arbitrary binary blob.

## Sector structure

A raw Mode 1 sector has this layout:

| Sector offset | Length | Meaning |
| --- | --- | --- |
| 0 | 12 | Synchronization bytes |
| 12 | 4 | Address and mode |
| 16 | 2,048 | User data |
| 2,064 | 4 | Error detection code |
| 2,068 | 8 | Reserved |
| 2,076 | 276 | Error correction data |

The sector-layout rules are documented by the [psx-spx CD-ROM format research](https://psx-spx.consoledev.net/ps1/cdr/cdromformat/). This is a general CD structure, despite the reference site's PlayStation focus.

For this single track starting at file offset zero, payload for logical sector `n` lies at `n × 2352 + 16`. A reader can assemble a 2,048-byte-sector data image by taking each sector's payload. This formula is specific to the verified CUE layout and should not be applied blindly to mixed-mode images.

## Working with this format

Mount the companion CUE in DOSBox, or use an image reader that understands raw CD sectors. DOSBox documents CUE/BIN support. [DOSBox manual](https://www.dosbox.com/DOSBoxManual.html)

Renaming `.bin` to `.iso` does not remove the raw-sector framing. Preserve the original BIN/CUE pair when making a converted data image. The complete ISO directory has now been inventoried in [cd-inventory.json](cd-inventory.json). See [original assets](original-assets.md) for the port-facing resource formats. Raw-sector EDC/ECC checksums were not validated; the RNC resources were checked independently.
