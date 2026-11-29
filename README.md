# HITORI CUT

A personal, browser-based editor for short gameplay montages, with a reusable local sound library, public Kuaishou-link importer and real on-device soundtrack separation. Russian UI. No account, paid inference API, AI subscription, added watermark, or export counter. Public-link downloads use a separate bounded service; audio processing and editing stay on the user's device.

**Website:** https://jitteryy.github.io/hitori-cut/

## Use

1. Add 1–10 original recordings, up to five minutes and 1.5 GiB per file.
2. Add your own music and choose a 20, 25, or 30 second target.
3. Click **Подобрать моменты**. Review the suggested clips. Use **Здесь килл** to mark an action endpoint in the source, or replace/trim/reorder clips.
4. Click **Собрать MP4**, then download and check the actual result before publishing it yourself.

The final selection must be 20–30 seconds. Defaults are 1080p, 60 fps, vertical 9:16, full sharp frame over a blurred background, clean cuts, continuous music and quieter gameplay audio. 720p/30 fps is a lighter option. Landscape export and center-cropping are also available.

A JSON project saves settings, filenames and edit decisions, **not the media**. Keep original files. Reopen the JSON and reconnect the same originals, then attach music separately.

## Faster montage workflow

- **Собрать черновик MP4** analyzes the loaded recordings, creates a 20–30-second plan and exports it in one pass. It is still heuristic: review the output before publishing. Cancel remains available during analysis/encoding.
- Output presets: Shorts/TikTok (vertical 1080p/60, full frame over blur), YouTube (landscape 1080p/60, contain), and quick export (vertical 720p/30). They preserve soundtrack offsets, mix, BPM and selected duration.
- The opening clip favors a manual mark, otherwise the best measured activity score. **Сильный момент в начало** reorders an existing selection without changing its footage/timing; it does not recognize kills.
- Undo/redo retains up to 40 editing snapshots (up to 39 undo steps) for cuts and settings. Source/sound changes reset that history, because media Files are not stored there.
- Keyboard: **K** marks the current source moment (also works with a Russian keyboard layout), **Space** plays/pauses an unfocused source preview, arrows seek five seconds, **Ctrl/Cmd+Z** undoes and **Ctrl/Cmd+Shift+Z** redoes. Form inputs retain native keyboard editing. Manual marks are visible, seekable and removable.
- Advisory preflight flags short soundtracks, fallback-only selection, framing/upscale risks and invalid selections before export. The encoder still performs authoritative validation.

## Recoverable local drafts

Editing decisions and the selected library sound ID autosave locally after edits and on page hide. After reload, choose **Восстановить**, then reconnect the original videos. A unique name/size/duration match also supports files whose modification timestamp changed. Ambiguous matches are never guessed. Saved library audio can reconnect automatically.

Drafts contain settings, marks and cut decisions, **not video bytes**. They are browser/origin-local, not a server backup. Old or corrupt drafts are not silently overwritten; discard is explicit. Manual project JSON downloads remain available.

## Record your own narration

In **Твои звуки → Своя озвучка**, explicitly click **Записать с микрофона**. Permission is requested only then. A native AudioWorklet records up to 60 seconds of mono PCM, shows time/level, and releases microphone tracks on stop/cancel/errors. Review the WAV and choose **Сохранить в библиотеку**; it then behaves like any saved sound. Canceling a pending permission request prevents late capture.

There is no speech API, audio upload or paid inference. HTTPS/localhost, microphone permission and AudioWorklet support are required. One library sound (music **or** narration) is active at a time, alongside the gameplay audio; this is not simultaneous multi-track narration/music mixing.

## Night studio interface

The editor, Kuaishou importer and sound library share a slate-blue dark interface, self-hosted Manrope Cyrillic/Latin variable type, bold headings and larger controls. Browser/PWA chrome also uses the dark palette. Tablet settings form two groups; phones use a single column with readable inputs. No video processing or stored sound IDs were changed by the redesign. See `DESIGN.md` for palette, typography and font provenance.

## Reusable sound library

In **Твои звуки**, click **Добавить звуки** and select music, narration or sound-effect files. Files are saved in this browser's IndexedDB, not just kept in memory. If the montage has no soundtrack, the first successfully saved sound is selected. Otherwise uploading only adds to the library without replacing the active soundtrack. Use **Выбрать** to switch tracks for any later video.

- Upload up to 20 files per batch. Limits: 100 distinct sounds, 150 MiB/file, 500 MiB total, up to one hour per sound. Browser/device quotas may be smaller and are reported without claiming success.
- Search, preview, rename, delete or download an original under **Ещё**. Re-uploading identical bytes does not duplicate storage or undo a rename.
- One library sound is active per montage, using the existing start-offset and volume controls. This is not a multi-layer sound-effects timeline.
- Files/names survive normal reloads and closing the browser. **They are local to this browser profile and origin**: another browser/device or the portable localhost copy has a separate library. Nothing is uploaded or synchronized to the server.
- Manual site-data cleanup, private browsing, storage pressure or browser settings can remove local data. Keep originals separately. **Где хранятся звуки? → Защитить от автоочистки** requests persistent storage if supported; the browser may decline, and manual cleanup still deletes it.
- Project JSON stores the selected sound's name/settings, not library bytes. Removing a library item does not remove an already attached copy from the current montage.

## Kuaishou links and gentle game audio

Short shares and direct mobile video links support both Kuaishou `photo` and `long-video` pages. Paste the complete **Share** message, including Chinese/English text; Chinese quote/bracket wrappers around the URL are handled too. Only public single-video pages on the approved hosts are accepted; profile pages, login-only/private videos and access restrictions are not bypassed.

**Download format:** the default is now **1080p / 60 fps**. This is a real H.264/AAC MP4 conversion on the device, not just a renamed quality label. Full source duration (up to 301 seconds), full frame/HUD and proportions are retained: 4:3 becomes 1440x1080, 16:9 becomes 1920x1080, portrait 9:16 becomes 1080x1920. Choose **Оригинальный размер** to keep the platform stream without picture re-encoding.

**Source quality versus output format:** the downloader ranks the public primary video's H264/HEVC renditions by explicit metadata; native FPS is used only when provided. Output 1080p/60 does not recover details missing from a 576p source or invent motion missing from 30 fps. Upscaling/frame repetition is disclosed in each result. Native Full HD/60 requires a genuinely suitable original.

The converter first uses native browser WebCodecs H.264 encoding with high-quality full-frame scaling, preferring hardware acceleration and retaining encoded AAC audio. Every output sample has an explicit rational 60fps timestamp; missing motion is repeated, not invented. Its preferred video bitrate is 12 Mbps and adapts to the complete duration/audio budget, with a hard 242 MiB output limit and eight-minute native deadline. Native encoding uses bounded decoder/encoder queues and streaming Blob parts rather than keeping a whole MP4 in WebAssembly memory.

Both native and software output must pass the same actual dimensions, SAR, nominal 60fps, audio-presence and duration checks before an HD result is presented. The software fallback uses Lanczos, H.264 CRF18/superfast with duration-derived VBV bounds, AAC192k, an output-size guard and a 30-minute overall deadline. It can be much slower; keep the tab open. Input is limited to 250 MiB. Extreme aspect ratios are rejected, not cropped. Canceling a per-result **Подготовить 1080p / 60 fps** upgrade retains its source.

The processed native-size file is retained for the editor to avoid double video re-encoding. The handoff selects 1080p/60 export settings; a compatible H.264 fallback is used if the original codec cannot play in the browser. When the native cleaned file differs from the HD download, its additional download link supplies the media needed for project restoration. A failed conversion is explicitly marked as not 1080p/60; the source remains distinguishable and can be retried.

Open **Kuaishou · скачать и очистить**, paste up to ten public links/share messages, and click **Обработать ссылки**. Direct link: https://jitteryy.github.io/hitori-cut/#kuaishou

The downloader reads public share-page streams, ranks the available renditions and copies the selected MP4. No resolution is invented or upscaled. It does not use login cookies, bypass CAPTCHA, paywalls, DRM or private access. Some links will fail if Kuaishou changes its page format or restricts public access.

**Watermark scope:** a direct platform stream may omit a platform-added watermark. Burned-in creator names/logos/text are **not removed, inpainted or certified absent**. The UI labels this honestly. Do not represent somebody else's footage as your own.

With cleanup enabled, MRX (default) or TIGER estimates dialogue, music and effects together. The output is **no longer the destructive effects-only stem**. A conservative shared spectral mask attenuates the **original complex audio signal**, retaining its phase/stereo relationship, protecting estimated game transients and keeping unclassified residual sounds. It does not generate replacement shots or restore absent detail. Estimated background defaults: music12%, dialogue3%, naturalness/original floor8%; these are model-mix settings, not measured guarantees for a voice in the real recording.

**Подстроить музыку и голос** changes the balance after inference, without running the model or encoding video again. **Голос тише** increases suppression; **Больше естественности** trades more background leakage for gentler attenuation. Both native editor audio and the existing HD download are updated with video stream-copy. Original/result comparison retains playback position. The four temporary Float32 WAV caches preserve model cancellation peaks without PCM16 clipping, are included in the 600MiB retained-media budget, and disappear when the result/tab is removed. Download the finished MP4 before closing the tab.

All speech, including Chinese commentary and in-game speech, is estimated as dialogue rather than translated. These soundtrack models were not trained specifically for PUBG. Speech/music can overlap game sounds and cannot be perfectly separated; compare before publishing. Functional/measurement checks do not constitute a subjective listening guarantee.

- Models run in a worker using single-thread ONNX Runtime Web/WASM, without COOP/COEP or a GPU requirement.
- MRX weights: 31.3 MB; TIGER: 7.3 MB; same-origin ONNX runtime: about 15 MB. Model bytes and notices are pinned and SHA-256 checked. No audio is sent to external AI services.
- Desktop browsers with several GB of free RAM are recommended. Around 3 GB can be required; CPU processing may take much longer than the recording. Keep the tab open. Cleanup caps input at 250 MiB, five minutes and 128 MiB decoded PCM.
- During the audio-cleanup stage video is stream-copied (`-c:v copy`) while only the replacement audio is encoded to AAC. Optional 1080p/60 delivery then re-encodes video explicitly. Stereo channels are preserved, not collapsed to mono. Original and processed MP4 downloads remain available; errors are not presented as successful cleanup.
- Results survive switching between editor/import tabs. Retained original + processed results are capped at 600 MiB; download and remove old results when the budget is full.

The public downloader has conservative resource limits: one download worker, bounded queue/cache, 250 MiB per video, a 120-second share-page deadline followed by one shared eight-minute CDN-media budget across all rendition attempts, a separate eight-minute client-transfer bound, ten-minute expiry, at most two file-read attempts per job and one active reader. The browser separates its eleven-minute server-resolution budget from the eight-minute transfer budget, and retries one interrupted/truncated transfer using the same cached job, not another upstream import. The isolated HTTPS proxy uses TCP HTTP/1.1 or HTTP/2 rather than HTTP/3 for these large downloads. Admission is capped at 24 jobs per rolling day and 12 per hour. Behind the shipped loopback proxy the hourly limit is shared, not a user identity. These are download-service safeguards, **not an export quota**. Received files are deleted through the client API cleanup; stale jobs expire automatically.

The static editor and audio models can work from the portable local copy. **Fetching a new Kuaishou link still requires internet and an available downloader.** Backend source is included under `backend/`; it is not hosted by GitHub Pages. See `backend/README.md` and `deploy-media/README.md` for operation. A website/free DNS provider or Kuaishou itself can change; this is not a promise of permanent service availability.

## Important limitations

- This is **not a kill-recognition model**. Action selection uses approximate audio transients and sparse visual motion. It can select movement or gunfire without a kill. Manual marks are the reliable correction.
- Full browser audio decoding is deliberately capped at 24 MiB / 90 seconds for a video, and 24 MiB / 180 seconds for music. Longer/larger recordings use bounded visual sampling instead. Music can still be used in the export when automatic tempo detection is unavailable.
- Visual analysis samples at most 60 frames per recording. Short events can be missed. Automatic tempo and beat alignment are approximate, not perfect music understanding.
- Short music is padded with silence after it ends, not silently repeated. Choose a long enough music section.
- Export re-encodes the selected video using H.264, CRF 18 with Lanczos scaling, and AAC audio. It is not lossless or a guarantee of unchanged quality. 60 fps cannot add real motion detail absent from a 30 fps source. Platforms apply their own compression.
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

Click **Сохранить офлайн** on the website. It caches the app, video encoder, audio models and runtime (roughly 130 MB in this build) in that browser. Revisit the same URL offline. The browser may evict storage or clear it with site data; the downloadable release is the stronger backup. Uploaded recordings and output files are not cached by the service worker.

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

`postinstall` vendors pinned single-thread FFmpeg, audio models, ONNX runtime assets and license texts. Model/runtime assets are served from the same origin; no external inference API is used. React, FFmpeg and the audio models are bundled, not fetched from a third-party model host at runtime. Link import uses the configured separate media endpoint; it never uploads your locally selected recordings or audio to a model service.

Create a portable built archive:

```sh
npm run build
python scripts/package-offline.py
```

## GitHub Pages

This source is a standalone repository; it contains no shop configuration, Telegram sessions, tokens, or recordings. The base path is `/hitori-cut/`. Enable Pages with the GitHub Actions source. `.github/workflows/pages.yml` tests, builds and deploys `dist` on pushes to `main`.

There is no need to commit generated WASM or `dist`. The workflow obtains pinned dependencies using `package-lock.json`. The prebuilt offline release contains the complete runtime so it remains usable without future package downloads.

## Privacy and safety

Locally selected media stays in object URLs and worker memory. There is no analytics beacon, advertising tracker, user database, or video-upload endpoint. For Kuaishou import, the link is sent to the dedicated downloader, which fetches a public stream into a private temporary cache and transfers it to the browser. Model separation never uploads audio. Hosting still processes ordinary request technical data. Cancelling encoding terminates the worker; later work starts a fresh one. Inputs and outputs are not persisted by the app. Download projects/results yourself before closing the page.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the GPL-licensed FFmpeg engine, wrapper and React licenses, corresponding source locations and rebuild information.
