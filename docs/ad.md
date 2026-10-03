# AD — AIL Ad Lib instrument bank

Each game root includes `SAMPLE.AD`, 3,242 bytes. The AIL 2.14 distribution identifies this name as a YM3812 global timbre library. [Original AIL README mirror](https://github.com/Tronix286/AIL2/blob/master/READ.ME)

The CD bytes start with apparent six-byte directory entries: two identifier bytes followed by a little-endian four-byte offset. The first observed offsets are `0x3CE`, `0x3DC`, and `0x3EA`, advancing by 14. These are local observations, not a complete instrument schema.

Keep this bank as part of the original music input. Establish the terminator, instrument IDs/bank mapping, operator/register layout, and any percussion rules from the AIL source before implementing a bank decoder. Do not substitute the similarly named ADLIB `.BNK` format, which has a different layout. See [XMI](xmi.md) and [OPL](opl.md).

## Verified AIL layout and browser synthesis

The directory uses six-byte entries: `u8 program`, `u8 bank`, `u32le absolute offset`. A bank byte of `FF` terminates it. Every CD bank has 162 records: 128 melodic instruments in bank 0 and 34 percussion instruments in bank 127. Every record has length 14.

The [original AIL YAMAHA driver structures and note allocation](https://github.com/Tronix286/AIL2/blob/master/MDI/YAMAHA.INC) define: `u16 length`, `u8 transpose/fixed percussion note`, five modulator bytes (20/40/60/80/E0 registers), one feedback/connection byte, and five carrier bytes. The transpose byte is signed for melodic notes; channel 10 uses it as the fixed percussion pitch. A longer 25-byte OPL3 record adds the second operator pair, but none occurs on this CD.

`src/music-bank.js` maps these original registers into libADLMIDI instruments. Twenty-four XMI songs across four roots produced nonzero PCM using this bank. Hardware volume curves, voice allocation, and precise envelope lifetimes remain approximate in the browser preview.
