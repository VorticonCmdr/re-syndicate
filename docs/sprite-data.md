# Planar sprite DAT — HSPR and HPOINTER

Base `HSPR-0.DAT` expands to 355,356 bytes and uses 1,802 entries from `HSPR-0.TAB`. `HPOINTER.DAT` expands to 3,962 bytes with seven entries. Expansion uses `HSPR-0-D` filenames. Every planar sprite extent was checked against its paired DAT. [Audit](cd-validation.json)

The decoded DAT begins with a two-byte prefix; TAB offsets are absolute and already account for it. Sprite rows consist of `ceil(width / 8)` five-byte blocks: one transparency byte and four one-byte color planes. Read each byte high bit first; a set mask bit marks transparency, and plane weights are 1, 2, 4, 8. Rows are stored bottom to top. Discard horizontal padding beyond width. [FreeSynd sprite decoder](https://github.com/winterheart/freesynd/blob/b8c05e606d75fcd320ce02b584f4cc427799b110/src/gfx/sprite.cpp)

For each nonempty sprite, bytes required are `ceil(width / 8) * 5 * height`. Render with the relevant 16-color map palette and preserve sprite-table numbering because [ANI records](ani.md) reference it.

`HSPR-1.DAT` is an uncompressed alternate file of 355,376 bytes. The same table count does not prove pixel equality; retain its identity and the accompanying [binary INF](inf.md) until variant-selection behavior is understood. Prefer the verified HSPR-0 family for the initial profile.
