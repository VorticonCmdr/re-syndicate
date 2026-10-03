# XMI — original XMIDI sequence music

Each game root has `INTRO.XMI` (12,170 bytes) and `SYNGAME.XMI` (14,566 bytes). These are sequenced music, not sampled audio. Inspect IFF `FORM`/`CAT ` containers and XMID event chunks; chunk lengths are big-endian even though some embedded metadata has another byte order. [FreeSynd XMIDI parser](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/sound/xmidi.cpp)

XMI events are not an ordinary MIDI track: delay values and note durations require XMIDI-aware interpretation. Preserve sequence selection, tempo, note duration, controller events, and loop semantics. FreeSynd includes conversion/parsing code and an original music-file loader. [Music manager](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/sound/musicmanager.cpp)

For original FM sound, retain the [AD bank](ad.md) and [OPL bank](opl.md). A generic General MIDI soundfont can change instruments and character substantially. A port can parse XMI at runtime or use a hash-keyed derived event cache while retaining the original as the authoritative input.

No playback, full event-stream audit, or sequence-to-game-state mapping was performed in this pass. Avoid claiming that loading an XMI file alone reproduces original music behavior.
