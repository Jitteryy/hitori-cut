# HITORI CUT

A personal, browser-based editor for short gameplay montages. Russian UI. No account, paid API, AI subscription, watermark, upload server, or export counter.

**Website:** https://jitteryy.github.io/hitori-cut/

## Use

1. Add 1–10 original recordings, up to five minutes and 1.5 GiB per file.
2. Add your own music and choose a 20, 25, or 30 second target.
3. Click **Подобрать моменты**. Review the suggested clips. Use **Здесь килл** to mark an action endpoint in the source, or replace/trim/reorder clips.
4. Click **Собрать MP4**, then download and check the actual result before publishing it yourself.

The final selection must be 20–30 seconds. Defaults are 1080p, 60 fps, vertical 9:16, full sharp frame over a blurred background, clean cuts, continuous music and quieter gameplay audio. 720p/30 fps is a lighter option. Landscape export and center-cropping are also available.

A JSON project saves settings, filenames and edit decisions, **not the media**. Keep original files. Reopen the JSON and reconnect the same originals, then attach music separately.

## Important limitations

- This is **not a kill-recognition model**. Action selection uses approximate audio transients and sparse visual motion. It can select movement or gunfire without a kill. Manual marks are the reliable correction.
- Full browser audio decoding is deliberately capped at 24 MiB / 90 seconds for a video, and 24 MiB / 180 seconds for music. Longer/larger recordings use bounded visual sampling instead. Music can still be used in the export when automatic tempo detection is unavailable.
- Visual analysis samples at most 60 frames per recording. Short events can be missed. Automatic tempo and beat alignment are approximate, not perfect music understanding.
- Short music is padded with silence after it ends, not silently repeated. Choose a long enough music section.
- Export re-encodes the selected video using H.264, CRF 19, and AAC audio. It is not lossless or a guarantee of unchanged quality. 60 fps cannot add real motion detail absent from a 30 fps source. Platforms apply their own compression.
- Browser-native decoding must support each source for analysis/preview. Standard H.264 MP4 is recommended. HEVC/MKV support varies.
- Prefer current desktop Chrome or Edge. 1080p/60 fps can be slow and memory-intensive; keep the tab open. Phones may run out of memory. Choose 720p/30 fps if needed.
- The single-thread WebAssembly engine does not need SharedArrayBuffer, COOP/COEP headers, or a backend. WORKERFS reads original files in slices. Where unavailable, the copying fallback rejects files over 64 MiB rather than copying gigabytes into memory.
- Use only footage and music you have permission to publish. No rights are granted to third-party tracks. The app does not publish, spam, or guarantee sales/views.

## Keep a copy independent of hosting

GitHub Pages and browser storage are not guaranteed forever. There are two backups:

### Built offline release (recommended)

Download `hitori-cut-offline.zip` from the repository's Releases, extract it, and run `start-windows.cmd`. Python 3 or Node.js must be installed. The launcher serves the included **prebuilt** editor on `http://127.0.0.1:8789/hitori-cut/`; no npm, account, internet connection, or model is required. Keep its terminal open while editing.

Other systems:

```sh
python3 serve-local.py
# or
node serve-local.mjs
```

Do not open `index.html` with `file://`: browser workers need HTTP(S), including local loopback HTTP.

### Browser offline cache

Click **Сохранить офлайн** on the website. It caches the app and roughly 32 MiB encoder in that browser. Revisit the same URL offline. The browser may evict storage or clear it with site data; the downloadable release is the stronger backup. Uploaded recordings and output files are not cached by the service worker.

## Develop and build

Node.js 22.12+ (24 recommended):

```sh
npm ci
npm test
npm run dev
# http://127.0.0.1:5178/hitori-cut/

npm run build
python serve-local.py
```

`postinstall` vendors pinned single-thread FFmpeg assets and license texts. All runtime assets are served from the same origin; no CDN, video upload, or remote inference is used. React and FFmpeg are bundled, not requested from third-party domains at runtime.

Create a portable built archive:

```sh
npm run build
python scripts/package-offline.py
```

## GitHub Pages

This source is a standalone repository; it contains no shop configuration, Telegram sessions, tokens, or recordings. The base path is `/hitori-cut/`. Enable Pages with the GitHub Actions source. `.github/workflows/pages.yml` tests, builds and deploys `dist` on pushes to `main`.

There is no need to commit generated WASM or `dist`. The workflow obtains pinned dependencies using `package-lock.json`. The prebuilt offline release contains the complete runtime so it remains usable without future package downloads.

## Privacy and safety

Media remains in local object URLs and worker memory. There is no analytics beacon, advertising tracker, user database, or upload endpoint. Hosting still processes ordinary asset-request technical data. Cancelling encoding terminates the worker; later work starts a fresh one. Inputs and outputs are not persisted by the app. Download projects/results yourself before closing the page.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the GPL-licensed FFmpeg engine, wrapper and React licenses, corresponding source locations and rebuild information.
