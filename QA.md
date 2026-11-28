# Verification notes

## Automated checks

- 49 unit tests: analysis, planner, project validation, FFmpeg command construction, audio probing, output dimensions/SAR, clip boundaries and the thirty-second ceiling.
- TypeScript type check and Vite production build pass.
- `npm audit`: zero reported vulnerabilities for the locked dependency tree at verification time.

## Real browser smoke tests

Only synthetic test footage and a synthetic audio tone were used. No customer recordings or Telegram data were uploaded or included in the repository.

- Imported two 13-second H.264 MP4 files: one with audio and one silent.
- Imported a separate 40-second WAV file.
- Automatic selection created a non-overlapping 20-second timeline.
- Actual single-thread WebAssembly export produced an MP4 that the browser decoded as **720 x 1280, duration 20.0 seconds**, with mixed AAC audio.
- Repeated the workflow on the public GitHub Pages origin after caching the app, with browser network emulation set **offline**. Export succeeded without remote requests.
- Cancelled an actively encoding export. The UI recovered, no output was reported, and a new export using a fresh worker succeeded while still offline.
- Played the multi-source montage preview and observed music/video montage-time synchronization across a source transition.
- Verified the mobile layout at 390 x 844 without horizontal page overflow.
- Verified service-worker activation and caching of all runtime assets, including the WASM engine; no third-party runtime resource requests were observed.

## Scope not demonstrated by these tests

- This is not a quality evaluation on real PUBG kills. Audio/motion ranking does not identify kills reliably; manual review remains necessary.
- Synthetic small files do not demonstrate worst-case 1.5 GiB inputs, ten simultaneous five-minute sources, low-memory phones, all HEVC/MKV variants, or 1080p/60 fps performance on every device.
- Automated tests do not guarantee a platform will accept a song or promote an uploaded video.
- Hosting and browser-cache lifetime are not guaranteed. Keep the portable prebuilt release and originals.
