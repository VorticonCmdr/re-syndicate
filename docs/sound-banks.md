# Sound DAT/TAB — indexed Creative VOC samples

Families are `SOUND-*`, `GSOUND-*`, and `ISNDS-*`. DAT is a concatenation of VOC sample blobs; TAB contains 32-byte records. Both files may independently use RNC compression. Always select the pair from the same root. [Original sound loader](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/sound/soundmanager.cpp)

## Verified TAB layout

Record zero contains total decoded DAT length as `u32le` at record offset 26. For each following record: `u32le` at offset 18 is the sample's absolute DAT offset; `u32le` at offset 26 is its length. The remaining bytes include metadata and must be retained without assigning unverified semantics.

All sound banks across four roots passed range checks: every `offset + length` fits, every sample starts with `Creative Voice File`, and sample lengths sum to the DAT length. Base SOUND-0 has 29 records (one header plus 28 samples); ISNDS-0 has 19 records; GSOUND-0 has 29. [Audit](cd-validation.json)

Use actual offsets rather than assuming the samples are always contiguous. Preserve entries shorter than a playback threshold so original sample IDs stay stable. FreeSynd skips short entries and patches selected sample-rate bytes; those are implementation compatibility decisions, not universally correct transformations. [Reference implementation](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/sound/soundmanager.cpp)

The separate SyndicatFX sound structures describe a related packed format but use different member positions; do not apply them directly to this CD's verified record layout. [SyndicatFX sound structures](https://github.com/swfans/syndicatfx/blob/36320614c4c76363a9d225ab5022123ca70cfd83/src/sound.h)

VOC has a header followed by typed blocks. Support block lengths, rate metadata, codecs, repeats, and terminators as encountered, rather than stripping a fixed prefix and assuming every sample is raw PCM. The first inspected base sample has the VOC signature and block type 1 with codec 0. [VOC decoder implementation](https://github.com/swfans/syndicatfx/blob/36320614c4c76363a9d225ab5022123ca70cfd83/bfsoundlib/src/ailvoc.c)

SB16 SOUND-0 has 216,176 decoded bytes compared with 205,088 in regular base. Playback fidelity and any required rate corrections remain unverified.
