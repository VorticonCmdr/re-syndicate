# Syndicate Plus CD resource formats

The port's authoritative inputs are the **original files inside `game/CD/Syndicate.bin`**. Research now includes the CD filesystem, resource schemas, compression, and edition differences. Start with [Original assets and port requirements](original-assets.md).

Researched on 2026-10-03 using the supplied image and pinned open-source implementations. Verified: 1,834 CD file entries; all 574 RNC resources passed packed and unpacked CRC checks. An independent archive reader confirmed the full path inventory. Gameplay and presentation fidelity remain unverified.

## Original resource formats

A filename extension is not a sufficient format identifier. In particular, DAT and TAB each cover multiple layouts.

| Format/family | Reference | Original resources |
| --- | --- | --- |
| Resource dispatcher | [DAT](dat.md) | All DAT families |
| Compression envelope | [RNC](rnc.md) | Compressed DAT/TAB/ANI/PAL |
| Map structure | [Map data](map-data.md) | `MAP*.DAT` |
| Tile graphics | [Map tiles](map-tiles.md) | `HBLK01.DAT` |
| Tile classifications | [Map columns](map-columns.md) | `COL01.DAT` |
| Mission entities and state | [GAME data](game-data.md) | `GAME*.DAT` |
| Sprite and sound indexes | [TAB](tab.md) | Sprite and audio TAB pairs |
| Planar sprite pixels | [Sprite data](sprite-data.md) | `HSPR*`, `HPOINTER` |
| Menu sprite and font runs | [Menu sprites](menu-sprites.md) | `MSPR*`, `MFNT-0` |
| Animation records | [ANI](ani.md) | `HSTA`, `HFRA`, `HELE` |
| VGA palette | [PAL](pal.md) | `HPAL*`, `HPALETTE`, `MSELECT.PAL` |
| Monochrome font | [HFNT](hfnt.md) | `HFNT01.DAT` |
| HUD font, partly unresolved | [HREQ](hreq.md) | `HREQ.DAT` |
| Localized briefing text | [Mission text](mission-text.md) | `MISS*.DAT` in five languages |
| Bullfrog movie streams | [FLIC](flic.md) | Intro, endings, menu transitions |
| Indexed VOC sample banks | [Sound banks](sound-banks.md) | `SOUND*`, `GSOUND*`, `ISNDS*` |
| Sequenced music | [XMI](xmi.md) | `INTRO.XMI`, `SYNGAME.XMI` |
| FM instrument banks | [AD](ad.md), [OPL](opl.md) | `SAMPLE.AD`, `SAMPLE.OPL` |
| Indexed raw images | [Raw images](raw-images.md) | Logos, menu backgrounds, launcher screens |
| IFF packed bitmap | [LBM](lbm.md) | `X.LBM` |
| Text/binary information files | [INF](inf.md) | Sound settings, sprite metadata, reader indexes |
| Acrobat payload packages | [CAT](cat.md) | Four CAT/INF pairs |
| Legacy executable modules | [EXE](exe.md), [DLL](dll.md), [LE/LX](le-lx.md) | Programs, runtimes, audio drivers |
| Bundled manuals | [PDF](pdf.md) | `DOCS/*.PDF` |
| Distribution text | [License text](license-text.md) | `LICENSE.1`, `LICENSE.ALL` |

## Evidence and implementation guidance

- [Port requirements and edition selection](original-assets.md): load originals in memory, keep resource sets coherent, and preserve identifiers.
- [Complete CD inventory](cd-inventory.json): path, extent, byte length, SHA-256, prefix, and RNC header fields for every file.
- [Structural validation](cd-validation.json): image hash, pinned source revisions, RNC decoded hashes and check results, map/level relationships, sprite/animation bounds, tile ranges, sound-bank bounds, and movie chunk scans.
- [Research sources and methods](research-sources.md): source provenance, reproducibility, known limits, and research still needed.

The inventory can be regenerated without mounting or executing the game:

```text
python3 tools/cd_inventory.py game/CD/Syndicate.bin --output docs/cd-inventory.json
```

## Loose package files

The initial outer-package references remain available: [BAT](bat.md), [COM](com.md), [BIN](bin.md), [CUE](cue.md), [BA1](ba1.md), and [DS_Store](ds_store.md). These help explain launch packaging but do not describe most resources required by a native port. The empty BA1 remains unidentified.

No original CD or loose game file was changed. Decoded research copies were temporary; this documentation does not make converted assets a requirement.

## Viewer

See [viewer implementation and verification](viewer.md) for the browser asset reader, supported previews, and remaining engine research.
