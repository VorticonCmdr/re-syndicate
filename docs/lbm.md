# LBM — IFF packed bitmap

The CD root contains `X.LBM`, 52,176 bytes. Its signature is `FORM`, the declared form length is 52,168, and the form type is **`PBM `**. This is a packed indexed bitmap, not an ILBM planar image.

The observed BMHD chunk declares 320 × 200, eight planes/bits, and compression value 1. CMAP has 768 bytes and contains eight-bit RGB values such as 255; these must not be interpreted as the six-bit VGA components in HPAL files.

Use an IFF/PBM-aware decoder with chunk padding and ByteRun handling. SDL_image's LBM implementation recognizes the PBM variant. [SDL_image LBM decoder](https://github.com/libsdl-org/SDL_image/blob/main/src/IMG_lbm.c)

This image was identified from its header, not rendered. Its role in launcher presentation and its pixel orientation remain to be checked against the original program. It is not a required substitute for gameplay tiles or sprites.
