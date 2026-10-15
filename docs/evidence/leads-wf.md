# Subagent leads

Output of subagent workflows. Every row is `[WF]`: a lead, never a fact. The main session verifies a lead and records the result in [ledger.md](ledger.md); verification is per item, never in bulk. ModdingWiki, FreeSynd, SyndicatFX, libsyndicate and other spec material are also leads but are cited in the format docs, not here.

| Lead | Source (workflow run) | Suggested check | Status |
| --- | --- | --- | --- |
| Weapon update `0x1EE9A0` port (drafts/world-1ee9a0) | subagent, 2026-10-13 | integrated as `src/engine/sim/weapons.js` + `objects.js` | exercised paths [PROVEN] by replay-world; other branches open |
| Pedestrian update `0x1E8140` port (drafts/ped-scan) | subagent, 2026-10-13 | integrated as `src/engine/sim/peds.js` | exercised paths [PROVEN] by replay-world; other branches open |
| Effects/objects/vehicles `0x1D2BB0`/`0x1DF970`/`0x1ED8C0` (drafts/world-tail) | subagent, 2026-10-13 | integrated as `src/engine/sim/tail/` (its duplicate ped/weapon writers not integrated) | exercised paths [PROVEN] by replay-world; other branches open |

## Audio (drafts/audio, 2026-10-14) — all [WF], not verified live

- Two driver values feed back: sample status (EAX at `0x1EC953`, only `== 3` tested; already recorded per pass) and **music sequence status** (EAX at `0x1EFA5C`, `== 1` while playing): `0x1C4040` clears `[0x210384]` when the lose/win jingle (songs 3/4) ends, and with music on `0x1C4610` ends the mission only after that (`0x1C4DF5`). Now recorded by `oracle-trace` (`seqStatus`) and `oracle-menu` (`seqStatus` stops).
- One digital voice (`[0x215E1C]` shared by `0x1EC860`/`0x1EC920`); queued requests live until the next `0x1EC920`; no volume/pan calls found (direct calls only); all enqueue callers pass volume 0x7F.
- SOUND TAB: `+0x1E` priority, `+0x1F` no-pre-empt-at-equal-priority flag; rate from the VOC header; `+0x0E` is a runtime pointer (the "len" name in `passhead.js` is wrong).
- SB16 data changes simulation state: record 18 priority 109 (base 0) and sample 9 rate.
- `[0x209380]` = SOUND-1 bank in the front end, SOUND-0 in missions.
- Song byte `[0x20FC1C]` = XMI sequence: 0 mission, 1 combat, 2 end-game win, 3 mission lost, 4 mission won.
- Trigger-log breakpoints: enqueue `0x1EC842`/`0x1EC852` (EAX = 2·id, CL = volume), queued start `0x1ECA28` (EBP = id), direct play `0x1EC87A` (EAX = id), stop `0x1ECA81`, music start `0x1EF92C` (EAX = song), stops `0x1EF909`/`0x1EF955`/`0x1EF99F`.

## American Revolt / SMAIN (drafts/revolt, 2026-10-14) — all [WF], static only

- DATADISK MAIN is a full recompile: 669 matched functions (510 identical, 8 register-allocation-only, 151 changed), 65 base / 89 DD unmatched. Its code object is 66 pages, so the canonical bases cannot hold; predicted DD bases obj1 0x1C4030, obj2 0x206030, obj4 0x220030 (level block 0x220138), obj3 0x190B90 — verify live with `tools/le-bases.js` after `cd \DATADISK` and `MAIN /c0 /iirq7 /idma1 /iio220`. Sync point DD 0x1C4267 (call 0x1CC730).
- Layout changes: player record stride 1047 → 1069 (22 bytes inserted somewhere in +0x12C..0x40B); order slots 0x214604/stride 14/code +0xD → 0x21C1E4/stride 25/code +8. Changed routines needing own ports: effects 0x1D2BB0 (+800 insns, 14 extra RNG calls), order handler 0x1D9A40, weapons, peds. Unchanged: world update, wind, RNG (DD 0x1C4ED0), objects; obj4 byte-identical.
- DD files: sound-d, hspr-0-d, mspr-0-d, multiout.dat; saves in save2.
- SMAIN = Spanish build; mission-path routines identical to MAIN (relocation only).
- `drafts/revolt/addrmap.json`: 6,391 address literals of src/ mapped for three builds (rows flagged where unsafe); Ghidra program `/flat/revolt/DD_MAIN.pred.bin` imported at the predicted bases.
