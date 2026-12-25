# Third-Party Notices — Project ZUR (`aiu-zur-visualizer`)

This document records the open-source licenses, copyright notices, and community attributions for third-party software and dev-time tooling used by `aiu-zur-visualizer`.

---

## 1. Butterchurn (`3.0.0-beta.5`)

- **Vendored File:** `./src/vendor/butterchurn.esm.js` (copied from `node_modules/butterchurn/dist/butterchurn.js`)
- **Upstream Repository:** https://github.com/jberg/butterchurn
- **Author:** Jordan Berg (`jordannealberg@gmail.com`)
- **SPDX License:** `MIT` (Copyright (c) 2013-2018 Jordan Berg; text below)
- **Components bundled inside the vendored file** (inlined by the upstream Rollup build):
  - `eel-wasm` `0.0.16` — `MIT` — Jordan Eldredge — https://github.com/captbaritone/eel-wasm
  - `@assemblyscript/loader` `0.17.x` — `Apache-2.0` — https://github.com/AssemblyScript/assemblyscript (license text: https://www.apache.org/licenses/LICENSE-2.0)
  - `ecma-proposal-math-extensions` `0.0.2` — `MIT` — https://github.com/tc39/proposal-math-extensions
  - FXAA shader adapted from `glsl-fxaa` — `MIT` — https://github.com/mattdesl/glsl-fxaa

```text
MIT License

Copyright (c) 2013-2018 Jordan Berg

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 2. Butterchurn Presets (`3.0.0-beta.4`) & MilkDrop2 Preset Authors

- **Staged Files:** `./presets/*.json` and `./presets/manifest.json`
- **Upstream Repository:** https://github.com/jberg/butterchurn-presets
- **Package Wrapper Author:** Jordan Berg (`jordannealberg@gmail.com`)
- **SPDX License (package):** `MIT` (Copyright (c) 2013-2018 Jordan Berg; text below).
- **Individual presets:** the package does not state a separate license for the original `.milk` preset content. Authorship is retained verbatim in each `originalKey` / `title` in `./presets/manifest.json`. Treat preset redistribution terms as unverified.
- **Preset authors represented in `./presets/`** (handles as they appear in the preset titles):
  - Flexi
  - martin
  - Geiss
  - Rovastar
  - Eo.S.
  - Stahlregen
  - Cope
  - Aderrasi
  - Plus collaborating authors named in each preset title.

```text
MIT License

Copyright (c) 2013-2018 Jordan Berg

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

---

## 3. Flash-Guard (`0.2.0`) — Dev-Only Photosensitivity Sieve

- **Scope:** Dev-time headless optical & WCAG 2.3.1 strobe verification only (`devDependencies` in `package.json`; intentionally excluded from runtime `sw.js` and production browser assets).
- **Upstream Repository:** https://github.com/zz-plant/stims/tree/main/packages/flash-guard
- **SPDX License:** `Unlicense` (Public Domain)

```text
This is free and unencumbered software released into the public domain.

Anyone is free to copy, modify, publish, use, compile, sell, or
distribute this software, either in source code form or as a compiled
binary, for any purpose, commercial or non-commercial, and by any
means.

In jurisdictions that recognize copyright laws, the author or authors
of this software dedicate any and all copyright interest in the
software to the public domain. We make this dedication for the benefit
of the public at large and to the detriment of our heirs and
successors. We intend this dedication to be an overt act of
relinquishment in perpetuity of all present and future rights to this
software under copyright law.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS BE LIABLE FOR ANY CLAIM, DAMAGES OR
OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.

For more information, please refer to <https://unlicense.org>
```
