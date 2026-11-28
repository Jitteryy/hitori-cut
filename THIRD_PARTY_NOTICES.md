# Third-party components

The original application source is MIT licensed. Bundled dependencies retain their own licenses; this file does not relicense them.

## FFmpeg WebAssembly core

- Package: `@ffmpeg/core`, exactly `0.12.10`, single-thread build.
- Declared package license: **GPL-2.0-or-later**, not MIT.
- Unmodified distribution: https://www.npmjs.com/package/@ffmpeg/core/v/0.12.10
- Upstream source and build system: https://github.com/ffmpegwasm/ffmpeg.wasm
- Versioned source/build snapshot: https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v0.12.10
- FFmpeg source: https://github.com/FFmpeg/FFmpeg
- x264 source: https://code.videolan.org/videolan/x264
- GPL text: `public/licenses/ffmpeg-core-GPL-2.0.txt` (served as `licenses/ffmpeg-core-GPL-2.0.txt`).

The upstream Dockerfile/build scripts describe the FFmpeg, x264 and other linked libraries and their pinned revisions. No FFmpeg binary changes are made here. Obtain corresponding source/build recipes from the upstream repositories when rebuilding or redistributing; observe all applicable linked-library licenses and GPL obligations. The application does not claim that the engine is proprietary or entirely MIT licensed. This project is not affiliated with FFmpeg or ffmpeg.wasm.

## FFmpeg JavaScript wrapper

- Package: `@ffmpeg/ffmpeg`, exactly `0.12.15`.
- License: MIT.
- Source: https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v12.15/packages/ffmpeg
- Full upstream notice: `public/licenses/ffmpeg-wrapper-MIT.txt`.

## React, React DOM and Scheduler

- Packages and exact versions are recorded in `package-lock.json`.
- License: MIT.
- Source: https://github.com/facebook/react
- Full notices: `public/licenses/react-MIT.txt`, `react-dom-MIT.txt`, and `scheduler-MIT.txt`.

## Development-only tools

Vite, TypeScript, tsx, esbuild and type declarations are development dependencies. Their licenses and exact dependency graph are available in their npm distributions and `package-lock.json`; they are not runtime server services.

No downloaded gameplay, stock footage, songs, paid fonts or third-party logos are shipped with the editor. Test media is synthetic and excluded from the source repository and offline package.
