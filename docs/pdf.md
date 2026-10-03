# PDF — bundled documentation

`DOCS/` contains nine PDFs: GAMES, HELPREAD, LICENSE, README, REGCARD, SUPPORT, SYNDMAN, SYNDREF, and TOURREAD. Their names, sizes, extents, and hashes are recorded in [cd-inventory.json](cd-inventory.json).

PDF is a separate document format, not a game resource container. Use an established PDF implementation if the port exposes manuals; implement no game-specific parser for it. Adobe publishes the historical PDF specifications. [Adobe PDF reference archive](https://opensource.adobe.com/dc-acrobat-sdk-docs/pdfstandards/)

The local documents were inventoried but not rendered or interpreted during this research pass. Preserve them as original user-accessible documentation, and keep their role separate from the rendering and simulation asset loaders.
