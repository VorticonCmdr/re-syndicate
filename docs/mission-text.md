# MISS DAT — localized briefings and purchase costs

Each base/expansion root has 250 MISS files. The CD contains five groups: `MISS01..50` (English), `MISS101..150` (French), `MISS201..250` (Italian), `MISS301..350` (German), and `MISS401..450` (Spanish). Spanish was confirmed from the local `MISS401.DAT` text. These groups extend beyond the four languages listed in older references. [Inventory](cd-inventory.json)

After optional RNC decompression, the content has LF-separated numeric costs and text sections separated by `|`. FreeSynd parses information costs first, enhancement costs second, then briefing and purchased information text. [Briefing parser](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/core/missionbriefing.cpp)

The local English first briefing starts with costs `100`, `200`, `400`, then a separator and another cost section. It contains `200O` in that second section. The reference uses `atoi`, which accepts the numeric prefix. A stricter new parser must make this compatibility decision explicitly rather than rejecting the original asset unexpectedly.

Preserve paragraph boundaries, language-specific bytes, and raw text. Do not assume UTF-8; establish the relevant DOS character mapping from glyph tables and observed language data. Parse with length bounds rather than NUL-dependent scans. Text content supplies briefings; executable objectives belong to [GAME data](game-data.md).
