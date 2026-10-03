# OPL — AIL OPL instrument bank

Each game root includes `SAMPLE.OPL`, 3,242 bytes. The AIL 2.14 distribution identifies SAMPLE.OPL as a YMF262/OPL3 global timbre library. [Original AIL README mirror](https://github.com/Tronix286/AIL2/blob/master/READ.ME)

Treat the filename as an instrument-bank resource, not an audio recording or a register-dump stream. The CD's size alone does not establish bank compatibility or instrument equality with SAMPLE.AD. Preserve both originals and select the bank according to the music backend and original engine configuration.

Directory termination, patch layout, operator mode, and bank selection remain unverified in this pass. An OPL synthesizer's ability to play XMI does not by itself prove that it loads this exact original bank. [libADLMIDI project documentation](https://github.com/Wohlstand/libADLMIDI)

The viewer implementation now parses both banks with the verified [AIL layout](ad.md). Both originals contain 162 fourteen-byte, two-operator definitions on this CD. The viewer uses SAMPLE.AD for music; it does not infer four-operator patches from the OPL filename.
