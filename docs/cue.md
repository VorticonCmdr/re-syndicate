# CUE — CD image track sheet

## Local file

`game/CD/Syndicate.cue` is 75 bytes of ASCII text with CRLF line endings. Its complete content is:

```cue
FILE "Syndicate.bin" BINARY
  TRACK 01 MODE1/2352
    INDEX 01 00:00:00
```

## Interpretation

`FILE` identifies the companion image; `TRACK` declares one raw Mode 1 data track with 2,352-byte sectors. There are no audio-track declarations in this sheet. [GNU track-mode reference](https://www.gnu.org/software/ccd2cue/manual/html_node/MODE-_0028Compact-Disc-fields_0029.html), [CUE/BIN format research](https://psx-spx.consoledev.net/ps1/cdr/cdromfileformats/diskimages/#cdrom-disk-images-cuebincdt-cdrwin)

`INDEX 01` starts the track data at the beginning of the named file. CUE timestamps use minutes, seconds, and frames, with 75 frames per second; they are file-relative offsets. [GNU INDEX documentation](https://www.gnu.org/software/ccd2cue/manual/html_node/INDEX-_0028CUE-Command_0029.html)

## Using the pair

Keep the CUE and BIN together. If the BIN filename changes, update the quoted `FILE` entry. The sheet stores track metadata, while the BIN stores the sector bytes; see [BIN](bin.md).

DOSBox accepts CUE/BIN images and instructs users to mount the CUE sheet. From a DOSBox session with this workspace as the relevant host working directory, the relative-path example is:

```text
imgmount d "game/CD/Syndicate.cue" -t cdrom
```

Use the absolute host path if the working directory differs. [DOSBox IMGMOUNT documentation](https://www.dosbox.com/DOSBoxManual.html)

The example is documented usage, not a launch verified in this workspace.
