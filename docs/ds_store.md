# DS_Store — macOS Finder metadata

## Local files

- `.DS_Store`: 6,148 bytes.
- `game/.DS_Store`: 10,244 bytes.

Both start with `00 00 00 01 42 75 64 31`, consisting of an initial big-endian value of 1 and the ASCII identifier `Bud1`.

## Format and purpose

Finder uses `.DS_Store` to retain directory presentation metadata, such as icon positions and view settings. The reverse-engineered format stores records within a buddy-allocated structure and a B-tree. Records include a filename, a four-character record identifier, and a typed value. These are metadata records, rather than game resources. [dsstore implementation and format notes](https://pkg.go.dev/github.com/go-macos/dsstore), [DSStoreParser](https://github.com/forensiclunch/DSStoreParser)

The opening bytes agree with the signature checked by an existing parser. [Python-dsstore signature implementation](https://github.com/gehaxelt/Python-dsstore/blob/master/dsstore.py)

## Inspection and handling

Use a DS_Store-aware parser rather than a text editor. The Python `ds_store` library exposes record iteration and typed access, including decoding support for some embedded values. [Library documentation](https://ds-store.readthedocs.io/en/latest/ds_store.html)

Neither inspected batch script references these metadata files. They were retained without modification. Only their signatures and sizes were inspected; individual Finder records have not been decoded.
