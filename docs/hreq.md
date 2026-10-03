# HREQ DAT — planar HUD font resource

`HREQ.DAT` expands from 2,719 to 30,720 bytes and is identical across the four game roots. The original-engine reconstruction explicitly lists the resource. [SyndicatFX assembly data references](https://github.com/swfans/syndicatfx/blob/36320614c4c76363a9d225ab5022123ca70cfd83/src/syndre.sx)

Historical reverse engineering proposes 8 × 16 glyphs represented by four planes in 16-byte row blocks plus spare bytes, but its description is incomplete and marked with unknowns. Treat that as a starting hypothesis, not a fully validated schema. [libsyndicate research](https://icculus.org/libsyndicate/libsyndicate.html)

This pass verified the RNC envelope and decoded size only. A production port still needs to determine glyph count, record stride, relevant bits within each row, transparency, and character mapping through the original renderer or a rendered comparison. Keep these original bytes available even if an initial port uses another original font family.
