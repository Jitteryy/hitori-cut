# Third-party components

The original application source is MIT licensed. Bundled dependencies retain their own licenses; this file does not relicense them.

## FFmpeg WebAssembly core

- Package: `@ffmpeg/core`, exactly `0.12.10`, single-thread build.
- Declared package license: **GPL-2.0-or-later**, not MIT.
- Unmodified distribution: https://www.npmjs.com/package/@ffmpeg/core/v/0.12.10
- Upstream source and build system: https://github.com/ffmpegwasm/ffmpeg.wasm
- Source/build snapshot of core 0.12.10: https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v12.15 (commit 71aa99d37c02a7b4c435275ca9ef50e612f6efa1; the tags follow the wrapper, `v0.12.10` holds core 0.12.6)
- FFmpeg source: https://github.com/FFmpeg/FFmpeg/tree/n5.1.4 (commit 4729204c17f756e186d622060088371d10b34f7e)
- x264 source: https://github.com/ffmpegwasm/x264/tree/4-cores, a changed copy of https://code.videolan.org/videolan/x264
- GPL text: `public/licenses/ffmpeg-core-GPL-2.0.txt` (served as `licenses/ffmpeg-core-GPL-2.0.txt`).

The upstream Dockerfile/build scripts describe the FFmpeg, x264 and other linked libraries and their pinned revisions. No FFmpeg binary changes are made here. Obtain corresponding source/build recipes from the upstream repositories when rebuilding or redistributing; observe all applicable linked-library licenses and GPL obligations. The application does not claim that the engine is proprietary or entirely MIT licensed. This project is not affiliated with FFmpeg or ffmpeg.wasm.

## FFmpeg JavaScript wrapper

- Package: `@ffmpeg/ffmpeg`, exactly `0.12.15`.
- License: MIT.
- Source: https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v12.15/packages/ffmpeg
- Full upstream notice: `public/licenses/ffmpeg-wrapper-MIT.txt`.

## Native browser media toolkit

- Mediabunny, exactly 1.66.5: Mozilla Public License 2.0 (file-level copyleft); it is not relicensed as MIT.
- Full license: `public/licenses/mediabunny-MPL-2.0.txt` (included in the website/offline distribution).
- Unmodified corresponding source is included in the pinned npm source distribution: https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.5.tgz (`src/`), also available from https://github.com/Vanilagy/mediabunny . No changes are made to the dependency's source.
- WebCodecs uses browser-provided codecs on the device. No external video-conversion API or subscription is used.

## Enlargement of the picture

`src/clarity.ts` contains a GLSL port of two passes, EASU and RCAS, of AMD FidelityFX Super Resolution 1.0 (https://github.com/GPUOpen-Effects/FidelityFX-FSR), Copyright (c) 2021 Advanced Micro Devices, Inc., MIT. The port is shortened and changed; the calming pass before it and the light correction are own work. Full notice: `public/licenses/fidelityfx-fsr1-MIT.txt`. This project is not affiliated with AMD.

## React, React DOM and Scheduler

- Packages and exact versions are recorded in `package-lock.json`.
- License: MIT.
- Source: https://github.com/facebook/react
- Full notices: `public/licenses/react-MIT.txt`, `react-dom-MIT.txt`, and `scheduler-MIT.txt`.

## Fonts

Onest, Copyright 2021 The Onest Project Authors (https://github.com/googlefonts/onest), SIL Open Font License 1.1, and Martian Mono, Copyright 2021 The Martian Mono Project Authors (https://github.com/evilmartians/mono), SIL Open Font License 1.1. Unmodified variable WOFF2 subsets of Google Fonts (Onest Cyrillic and Latin, Martian Mono Latin) are bundled under `public/fonts/`; full licences: `public/licenses/onest-OFL.txt`, `public/licenses/martian-mono-OFL.txt`. Fonts are served locally, not from a runtime CDN.

Icons: paths from Phosphor Icons (https://github.com/phosphor-icons/core), Copyright 2023 Phosphor Icons, MIT, `public/licenses/phosphor-icons-MIT.txt`. Only the ones in use are bundled (`src/ui/glyphs.ts`).

Manrope, Copyright 2018 The Manrope Project Authors (https://github.com/googlefonts/manrope), SIL Open Font License 1.1: small lines burnt into the videos (`public/licenses/manrope-OFL.txt`).

Unbounded, Copyright 2022 The Unbounded Project Authors (https://github.com/googlefonts/unbounded), SIL Open Font License 1.1. The Google Fonts v12 Black WOFF2 subsets for Cyrillic and Latin are bundled in `public/fonts/` with `unbounded-OFL.txt`.

## Gunshots of the automatic edit

`public/sounds/gunshots.ogg` holds 37 short shots built for this project from CC0 1.0 recordings: The Free Firearm Sound Library (Ben Jaszczak, Brian Nelson, Kevin Heras, Matthew Nanney; https://opengameart.org/content/the-free-firearm-sound-library) and five Freesound uploads by acidsnowflake (402791), mchrpt (660978), Franki-01234 (201671), Biro2131 (867604) and klangfabrik (232954). The layering and the low thump are own work under CC0 as well. No game audio is included. Every source with its page and checksum is in `public/sounds/gunshots.json`; the notice is `public/licenses/gunshots-CC0.txt`.

## Russian voice transcription

GigaAM v3 Russian CTC, INT8 ONNX export by `istupakov` (MIT): exact sources, hashes and model/license notices are in `public/models/PROVENANCE.md`. ONNX Runtime Web 1.31.1 runs locally with its WASM backend; see `public/licenses/audio-onnxruntime-MIT.txt` and `public/licenses/audio-onnxruntime-ThirdPartyNotices.txt`.

## Russian narrator

**Built with Fish Audio.** `public/narrator/*.ogg` are the narrator's phrases, spoken beforehand by a synthetic voice with Fish Audio Drama 3 on our own runners. They are not under the MIT license of the source. The model is not part of the site. What its licence, the Fish Audio Community License 1.0 (Copyright © 39 AI, INC. All Rights Reserved.), says about such speech is in `public/licenses/narrator-NOTICE.txt`, the full text in `public/licenses/fish-audio-community-license-1.0.txt`. This project is not affiliated with or endorsed by Fish Audio.

The ready narrations of the short reel («Голос сайта») are put together from the same recorded phrases, under the same conditions.

Phrases that are not recorded are read by a small model on the device:

`tiny-voca-ru` by `egnch` (Apache-2.0) and the stress dictionary and network derived from RUAccent (MIT): exact sources, hashes and notices are in `public/models/PROVENANCE.md`, the licenses in `public/licenses/tiny-voca-ru-Apache-2.0.txt`, `public/licenses/tiny-voca-ru-NOTICE.txt` and `public/licenses/ruaccent-MIT.txt`. It runs locally on the same ONNX Runtime Web.

## Free music of the long video

`public/music/*.ogg` holds eight tunes under CC0 1.0 by HoliznaCC0, Alexander Ehlers (T&T), Joth and Sudocolon, cut into loops. Every tune with the page that proves its licence is in `public/licenses/music-CC0.txt`. One film may use up to three of them; their authors are then named in its description, although CC0 does not ask for it.

## Cut-out for the YouTube cover

U2-Net (small model `u2netp`) by Xuebin Qin and others, Apache-2.0: https://github.com/xuebinqin/U-2-Net . The unmodified ONNX file comes from https://github.com/danielgatis/rembg/releases/tag/v0.0.0 . The licence is `public/licenses/u2net-Apache-2.0.txt`, size and hash are in `public/models/PROVENANCE.md`. It runs locally in ONNX Runtime Web; no frame leaves the browser.

## Drawn and computed parts of the long video

The posters with their figures and places, the stamps, stickers, comic cards, paper cut-outs and paint are drawn by this project's own code (`src/youtube/cover-poster.ts`, `cover-figures.ts`, `effects-paint.ts`); their letters are Unbounded and Manrope from above. The sounds of the effects are computed in `src/youtube/effects-sound.ts`, the rooms behind the shots in `src/youtube/mix.ts`. No picture, sticker, meme or sound file of anybody else is used for them.

## Clip judge of the Kuaishou search

`scripts/metro/*.onnx` starts from torchvision's MobileNetV3-Large `IMAGENET1K_V2` weights (torchvision is BSD-3-Clause, https://github.com/pytorch/vision) and was fine-tuned for this project; see `scripts/metro/README.md`. It runs only in the scheduled GitHub workflow with ONNX Runtime (MIT), NumPy (BSD-3-Clause) and OpenCV (Apache-2.0). None of these files are part of the website or the offline bundle.

## Retired soundtrack-separation experiments (source only)

The regular importer no longer loads these modules or runs inference. Standard builds exclude the generated separation weights and legacy separation runtime assets. The legacy source/vendor script is retained for reference; the information below applies if those optional assets are rebuilt or redistributed.

- The original-phase gentle audio mixer directly uses `fourier-transform` 2.8.0 (MIT); its full notice is included in `public/licenses/audio-dsp-MIT.txt`.
- `@audio/neural-separate` 0.7.1, `@audio/neural-runtime`, `@audio/resample-sinc`, and `fourier-transform`: MIT; exact versions are in `package-lock.json` and notices under `public/licenses/audio-*.txt`.
- Source: https://github.com/audiojs/neural/tree/main/packages/neural-separate and the package's included `NOTICE`/export scripts.
- MRX cinematic dialogue/music/effects weights: MIT, pinned `audiojs/mrx` revision `dedc823a0bea2ed085d19e8b7f32589d35169ee8`; SHA-256 `d876c92d224f5d8cd2207d528b23369da895a6de71fb24132416fcb16f9f8424`. Original model: MERL cocktail-fork separation. Full license and model card: `audio-mrx-MIT.txt`, `audio-mrx-MODEL-CARD.md`.
- TIGER-DnR weights: Apache-2.0, pinned `audiojs/tiger-dnr` revision `1c959ab7ff8794dc5663b104ba301687ab95d2ab`; SHA-256 `2189859ac7e89cf4d9d284c6f393e737aaa2b3233ed7ee424ad622012bce7bca`. Original model: JusperLee/TIGER-DnR. Full license and model card: `audio-tiger-Apache-2.0.txt`, `audio-tiger-MODEL-CARD.md`.
- ONNX Runtime Web 1.31.1: MIT plus included third-party notices. Microsoft source: https://github.com/microsoft/onnxruntime/tree/v1.31.1 . Full notices: `audio-onnxruntime-MIT.txt`, `audio-onnxruntime-ThirdPartyNotices.txt`.

If the optional legacy assets are generated, their model files are unchanged; no training or fine-tuning is claimed. The vendor script verifies pinned model and notice checksums before publishing. Runtime inference reads only same-origin copies. Cinematic-model quality measurements are not guarantees about any PUBG recording or language. No research-only/noncommercial Demucs weights are distributed.

## Development-only tools

- fake-indexeddb 6.2.8: Apache-2.0; IndexedDB unit-test implementation only, not shipped in the browser runtime. https://github.com/dumbmatter/fakeIndexedDB

Vite, TypeScript, tsx, esbuild and type declarations are development dependencies. Their licenses and exact dependency graph are available in their npm distributions and `package-lock.json`; they are not runtime server services.

No downloaded gameplay, stock footage or paid fonts are shipped with the editor. The sounds in it are the gunshots, the eight CC0 tunes and the synthetic narrator named above, and the logo of the channel carries the Telegram sign. No test video is in the source repository or the offline package.
