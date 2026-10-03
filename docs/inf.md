# INF — Syndicate-specific settings text

## Local file

`game/SYND/SYND.INF` contains exactly 30 ASCII bytes, without a newline:

```text
main /c0 /iirq7 /idma1 /iio220
```

## Verified syntax and interpretation

The observed structure is a program-like token followed by space-separated switches. There are no section headings or key/value lines.

| Token | Interpretation | Confidence |
| --- | --- | --- |
| `main` | Likely identifies the main game program | Inferred from the text |
| `/c0` | Selection or configuration value 0 | Meaning unresolved |
| `/iirq7` | Likely audio interrupt IRQ 7 | Inferred from token spelling |
| `/idma1` | Likely audio DMA channel 1 | Inferred from token spelling |
| `/iio220` | Likely audio I/O base `0x220` | Inferred from DOS sound conventions; numeric base not verified |

Web searches for `"SYND.INF" Syndicate sound` and `Syndicate "/iirq"` did not establish a primary specification for these switches. No complete grammar, alternative values, or defaults are claimed here. The executable that consumes the file has not been traced.

## Extension ambiguity

Microsoft also uses `.inf` for Windows installation information files, whose documented structure includes sections. That specification does not explain this one-line game file. Use its actual content rather than the extension to select a parser. [Microsoft INF overview](https://learn.microsoft.com/en-us/windows-hardware/drivers/install/overview-of-inf-files)

## Editing

Use a plain-text editor and retain the original ASCII bytes and switch spelling. Make a backup before adjusting values. Verification of changed settings requires running the game or inspecting the consumer; inspection alone has not proven their effects.

## Other INF files inside the CD

The CD has six INF entries with different layouts:

- `SYNDICAT/DATA/HSPR-1.INF` and its SB16 copy contain 12 binary bytes: three little-endian u32 values, 1,521, 1,682, and 1,802. Their purpose is unresolved; they are not sound-setting text.
- `ACROBAT.INF`, `ACROPFM.INF`, `ACROVESA.INF`, and `PSFONTS.INF` are binary reader-package indexes associated with the [CAT payloads](cat.md). ACROBAT.INF starts with a named `ACROBAT.EXE` record rather than sectioned installation text.

Use filename and containing directory to dispatch these variants. The loose SYND.INF is not representative of the CD's INF files.
