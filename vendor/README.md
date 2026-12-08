# vendor/

`makefun-board.ts` is the make.fun kit's dossier library, copied byte for byte
from the official token-radar-01 kit
(`starter/vendor/makefun-board.ts`, sha256
`9ca51b6e5cd84fe46cb0efa61e2ea99365a1fb0e21f2b75e6007f977f0dc326e`).
`main.ts` imports `buildDossier` from it to write `out/dossier.json`; the
scorer runs the same file on the submitted output, so the dossier must equal
what `buildDossier('/output', { text_max_bytes: 65536 })` writes.

The kit was unpacked to `~/workspace/goals/make-fun/.kit-token-radar-01/`
(outside this repository, so it is not part of the submitted `code.zip`).
All 20 files in the kit's `kit.json` manifest verified against their sha256
and size on 2026-12-08, including `input/snapshot.json`
(`42a71213519479f3a180cc5010cbbf6bd18a2447fa0ad29e4c5122b6c9184393`).
