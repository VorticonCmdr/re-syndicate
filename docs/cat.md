# CAT — Acrobat distribution payloads

The CD root contains `ACROBAT.CAT`, `ACROPFM.CAT`, `ACROVESA.CAT`, and `PSFONTS.CAT`, with corresponding binary INF files. These belong to the bundled document-reader distribution rather than the game asset families.

`ACROBAT.CAT` starts with MZ executable bytes. `ACROBAT.INF` includes named records for `ACROBAT.EXE`, `ACROBAT.ICO`, and other reader files. This suggests a concatenated payload indexed by the INF records. It does **not** identify these as modern Windows signed security catalogs. Microsoft documents that other CAT usage separately. [Microsoft catalog-file documentation](https://learn.microsoft.com/en-us/windows-hardware/drivers/install/catalog-files)

The complete archive record grammar, compression, and integrity checks are unresolved here. A native game port can retain these files in the CD filesystem without implementing the old Acrobat installer. Decode the PDFs with a modern PDF reader if documentation is needed.
