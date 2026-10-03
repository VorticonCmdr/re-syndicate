# GAME DAT — mission state and entity records

Each game root contains 60 level DAT files. Every one decodes to 116,010 bytes. `GAMEDG.DLL` and `GAMEFM.DLL` are excluded from this family. All level map IDs resolve to an existing map within the selected root. [Audit](cd-validation.json)

## Major sections

| Byte offset | Region | Count × record size |
| --- | --- | --- |
| 0 | Header, partly unknown | 6 bytes |
| 6 | Tile/entity reference grid | 128 × 128 × 2 |
| 32,774 | Reference-base field | 2 |
| 32,776 | Pedestrians | 256 × 92 |
| 56,328 | Vehicles | 64 × 42 |
| 59,016 | Static objects | 400 × 30 |
| 71,016 | Weapons | 512 × 36 |
| 89,448 | Effects | 256 × 30 |
| 97,128 | Scenarios | 2,048 × 8 |
| 113,512 | Partly unknown section | 448 |
| 113,960 | Map metadata | 14 |
| 113,974 | Objective/tail region | Remaining bytes |

Map ID is `u16le` at 113,960. The reference-grid and entity links use offsets relative to 32,774; they are not host memory pointers. Decode packed fields explicitly and preserve unknown regions. [FreeSynd packed structures](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/model/leveldata.h), [loader offsets](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/missionmanager.cpp)

## Unresolved boundaries and behavior

Objective count differs between references: the older libsyndicate document describes ten records, while the inspected FreeSynd structure copies six 14-byte objectives and begins its opaque tail at 114,058. Keep the entire region; do not discard records merely to match one reference. [Historical specification](https://icculus.org/libsyndicate/libsyndicate.html), [FreeSynd structure](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/model/leveldata.h)

FreeSynd also changes selected mission scenario bytes in memory through `hackMissions`. Such patches are engine behavior decisions, not file-format requirements. Keep raw parsed data separate from any compatibility adjustments. [Mission implementation](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/missionmanager.cpp)

This document establishes section boundaries and dependencies. Complete field semantics, AI behavior, objective execution, and expansion multiplayer compatibility remain engine-research work.
