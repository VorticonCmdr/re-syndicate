# Third-party components

## RNC method 1 decoder

`src/vendor/rnc.js` is adapted from [Kartones/syndicate-map-viewer](https://github.com/Kartones/syndicate-map-viewer), commit `0c40aac74cb0d4b6d5e922a637c3e23092898371`, `readers/rnc-decompressor.js`, released under the Unlicense. Changes remove Node filesystem dependencies and add input, output, distance, size, and CRC validation for browser use. The license is retained in `src/vendor/UNLICENSE` and distributed as `licenses/rnc-UNLICENSE.txt`.

## libadlmidi-js

Music uses [libadlmidi-js 2.2.0](https://github.com/libadlmidi-js/libadlmidi-js) (LGPL-3.0), its DOSBox profile, and its libADLMIDI 1.6.2 build at `ad001c83551779934bacd642fce801c51a5b7b4c`. The library, WebAssembly loader, and binary are unmodified npm dependencies. The production build distributes their assets and `licenses/libadlmidi-js-LGPL-3.0.txt`.

Corresponding wrapper source and build instructions are available in the [2.2.0 npm package](https://www.npmjs.com/package/libadlmidi-js/v/2.2.0) and [upstream repository](https://github.com/libadlmidi-js/libadlmidi-js). Native source is available at the [pinned libADLMIDI commit](https://github.com/Wohlstand/libADLMIDI/tree/ad001c83551779934bacd642fce801c51a5b7b4c), including its emulator components and notices. Use those matching sources when replacing/rebuilding the library; Vite's unminified music worker keeps the wrapper accessible. Review upstream source-distribution requirements before public deployment.

## Format references

FreeSynd, libsyndicate, SyndicatFX, and the original AIL sources informed the format research. They are linked in individual format documents. No GPL FreeSynd implementation code is incorporated. Apart from the attributed RNC decoder, the browser format decoders here are newly written against those schemas and validated against the local originals.

Original Syndicate and American Revolt data is not distributed with this project.
