# HITORI CUT

A personal, browser-based editor for complete gameplay videos, with a reusable local sound library, public Kuaishou-link importer and straightforward local volume/music mixing. Russian UI. No account, paid inference API, AI subscription, forced platform watermark, or export counter. An optional user-supplied transparent hsoftt logo can be embedded. Public-link downloads use a separate bounded service; audio processing and editing stay on the user's device.

**Website:** https://jitteryy.github.io/hitori-cut/

## Use

1. Add 1–10 original recordings, up to five minutes **in total** and 1.5 GiB per file.
2. Choose your own sound, volume, picture format and quality.
3. Optionally drag across the video track (or enter start/end seconds) and click **Вырезать из видео** to remove just that picture interval and its gameplay sound. Cuts can span recordings. To edit the attached audio instead, select **Музыка / озвучка**, mark the interval on that lane and click **Вырезать из звука**. Neither track's cuts change the other. The separate music track stays continuous across picture cuts; after a cut, if music is longer than the remaining footage, the last frame holds until it ends. Without cuts recordings stay whole. Click **Сохранить MP4**.
4. Download the MP4 and check it before publishing it yourself.

Defaults remain 1080p, 60 fps, vertical 9:16 with the entire sharp frame over a blurred background, continuous optional music and quieter gameplay audio (new projects: original 20%, own sound 80%). 720p/30 fps is a lighter option. Landscape and explicit picture-cropping options remain available; temporal duration is never silently shortened. If total duration exceeds 301 seconds or a resource ceiling cannot be met, export is blocked with an error, not returned as a truncated success.

A JSON project saves settings, filenames and edit decisions, **not the media**. Keep original files. Reopen the JSON and reconnect the same originals, then attach music separately.

## My videos

Open [Мои видео](https://jitteryy.github.io/hitori-cut/#videos) to play, download or remove finished videos saved in this browser. New editor exports are copied there automatically. In Kuaishou results, use **В «Мои видео»** to keep a particular version. If local storage is full or unavailable the editor still offers the finished MP4 for download. Earlier downloads are not scanned automatically: choose the files from Downloads to add them. Clearing site data deletes these local copies, so keep important MP4 files on disk.

## Complete-video workflow

- The timeline starts with one full range per recording. Manual range deletion closes the gap without changing music offsets; undo/redo, autosave and project JSON retain the kept ranges. Original files are untouched.
- Output presets remain Shorts/TikTok (vertical1080p/60, full sharp frame over blur), YouTube (landscape1080p/60, contain), and quick export (vertical720p/30). They preserve sound choices and the complete duration.
- Full export first tries native WebCodecs encoding with the chosen contain/blur/crop framing, including local MP4 inputs up to the editor's 1.5 GiB limit through bounded Blob slices; the ordinary Kuaishou quality converter retains its strict original-aspect contract. Native intermediates are remuxed without another video encode. Unsupported native capability uses a bounded software fallback; operational errors are not silently hidden.
- Full-video rendering has a250MiB combined intermediate/output cap, duration-derived bitrate bounds, 30-minute per-command software timeouts and explicit final duration verification. It preserves the final partial video frame by rounding **up**, not trimming to a short target. Low-frame-rate sources still repeat frames for60fps; no new motion/detail is invented.
- Undo/redo retains up to40 settings snapshots. The whole-video flag survives history copies, JSON, autosave and reconnect. Opening a legacy cut project preserves its sound/output settings but explicitly uses complete source recordings instead of its old cuts; the original JSON file is untouched.
- Keyboard: **Space** plays/pauses, arrows seek five seconds, **Ctrl/Cmd+Z** undoes settings, **Ctrl/Cmd+Shift+Z** redoes, **Ctrl/Cmd+S** saves the project, **Ctrl/Cmd+O** adds video, and **Ctrl/Cmd+Enter** exports MP4. Form inputs retain native editing. No kill-marking shortcut runs in whole-video mode.
- Preflight checks complete source coverage/order, file availability, duration bounds, short soundtracks and framing/upscale risks. The encoder validates again before loading/encoding.

## A simpler working desk

The editor uses a compact three-step guide, a real source/output geometry summary and a save action beside the preview instead of a floating toolbar covering other controls. Fullscreen-width layouts keep the monitor central; phones have comfortable controls and bounded sound lists. Original waveform, game sounds, own music and the hsoftt choice stay separate from source-file storage.

Long operations show actual percentage, elapsed time and cancellation — no fabricated completion estimate. Errors distinguish memory/capability/output verification and retain expandable technical details. An accidentally removed source can be returned in place with **Вернуть**. The paused blur preview refreshes after the first decoded frame and seeking; it no longer stays an empty slate until playback starts. Volume, logo visibility and crop position can be adjusted live without stopping playback. **Во весь экран** expands the complete presentation (including blur/logo), not just the raw video; export exits that mode so progress/cancel controls remain reachable. Global file drops do not navigate away and lose the editor.

New downloads keep the source's filename plus quality/optionalhsoftt suffix instead of always producing indistinguishable `hitori-cut.mp4` copies. Full-export WASM workers are released at each completed job to prevent heap accumulation across repeated edits/native-software switches.

## Your transparent hsoftt logo

The bundled transparent watermark combines the original Telegram icon with the outlined `hsoftt` lettering. The icon is artwork only, not a profile link. This changes the editor's overlay, not graphics already burned into a source video.

**Настройки → Надпись в начале** adds your text to the center of the preview and exported MP4. It starts on the first frame and fades out during the last half of the opening two seconds. Line breaks are supported; turning the option off keeps the text in your project but leaves it out of the video.

**Логотип hsoftt** is enabled by default at 45% visibility. The same proportional rectangle is used in preview, nativeCanvas encoding and the FFmpeg fallback: bottom-right with safe edge margins, 30% of portrait width / 20% of landscape width. Use **Заметность логотипа** or disable it. Settings survive projects, recovery and undo. It remains throughout the entire video without trimming or changing audio. Native encoding draws it once per newly drawn source frame, so repeated frames do not accumulate opacity; the software fallback loops the transparent PNG for the complete requested duration.

The logo is embedded in the editor's finished MP4, not just a CSS preview decoration. The Kuaishou tab can also render the TikTok profile directly. The separate original download stays untouched. This is not removal of any source's burned-in creator marks.

## Douyin → TikTok export

In **Настройки**, enable **Douyin → TikTok**, choose 30 or 60 fps and use **Сохранить MP4**. This is an optional final pass over the complete edit, not an importer or a speed change to the editing timeline. It uses a 1.04× center zoom, +3% contrast, +4% saturation, subtle temporal grain, and a single 0.3-second fade from black. Both picture and final audio mix play 2.5% faster. The Telegram + hsoftt watermark is fixed at 45% in this profile; switching it off restores the regular branding preference. Preview/timeline timing remains in edit seconds; the finished MP4 shows the actual effects. The additional software encode can take longer than an ordinary export.

The output is freshly encoded H.264/AAC rather than a video stream copy. The profile drops copied global/stream metadata, chapters and other input streams. Structural MP4 information (dimensions, timing, codec identifiers) is still required. These changes do not guarantee any particular perceptual hash, platform decision or removal of marks already present in the source image.

## Recoverable local drafts

Editing decisions and the selected library sound ID autosave locally after edits and on page hide. After reload, choose **Восстановить**, then reconnect the original videos. A unique name/size/duration match also supports files whose modification timestamp changed. Ambiguous matches are never guessed. Saved library audio can reconnect automatically.

Drafts contain settings, marks and cut decisions, **not video bytes**. They are browser/origin-local, not a server backup. Old or corrupt drafts are not silently overwritten; discard is explicit. Manual project JSON downloads remain available.

## Portable backups of your sound library

To add a private pack to the **live editor in your default browser**, run `python scripts/import-local-sounds.py "path/to/library.hitori-sounds"`. It opens Hitori Cut and offers that one file from `127.0.0.1` for up to ten minutes or until import succeeds. The music is not included in the site, sent to GitHub, or added to other browsers. If the browser asks about local network access, it is connecting to this helper on your own computer.

**Мои копии → Подготовить копию звуков** creates a `.hitori-sounds` file containing original audio bytes, display names, original filenames and bounded metadata. It is a real content backup, unlike projectJSON or the application's portable ZIP. Download the prepared copy and keep it independently of browser storage. The file is **not encrypted**; keep private recordings private.

**Восстановить из копии** verifies the complete format, exact size bounds and everySHA256 before adding anything; supported audio metadata is checked too. It adds missing sounds without clearing the library, changing already-saved names, or replacing the currently selected music. A corrupt/truncated copy is rejected; duplicate bytes are skipped. Capacity is preflighted (100tracks/500MiB). A late browser-quota/concurrency failure or cancellation during commits may leave explicitly reported already-added tracks, never delete existing data. Restored display names apply only to new records in the same IndexedDB transaction that deduplicates them.

The binary format uses a bounded UTF-8 manifest plus originalBlob parts, without base64 or a full-library ArrayBuffer. SHA hashing is sequential and limited to one≤150MiB file at a time. No sound is uploaded to any server. Archive extensions/paths never cause filesystem extraction. Application ZIPs/releases still exclude personal recordings/backups.

## Record your own narration

In **Твои звуки → Своя озвучка**, explicitly click **Записать с микрофона**. Permission is requested only then. A native AudioWorklet records up to 60 seconds of mono PCM, shows time/level, and releases microphone tracks on stop/cancel/errors. Review the WAV and choose **Сохранить в библиотеку**; it then behaves like any saved sound. Canceling a pending permission request prevents late capture.

There is no speech API, audio upload or paid inference. HTTPS/localhost, microphone permission and AudioWorklet support are required. One library sound (music **or** narration) is active at a time, alongside the gameplay audio; this is not simultaneous multi-track narration/music mixing.

### Word-by-word subtitles

In the video editor, choose a narration under **Твои звуки**, then click **Субтитры** below the selected sound. The first use loads GigaAM v3 CTC (Russian, 225 MB of INT8 weights). Inference runs on the device; the audio is never uploaded. To replace an old transcript, select **Распознать заново**. This bypasses the transcript cache and preserves existing words and edits if recognition fails or is cancelled. Words appear one at a time near the bottom in extra-bold white Unbounded, with a soft shadow and short horizontal motion trails. Preview and MP4 use the same timed animation. The preview respects the system’s reduced-motion preference. Check the preview, then use **Исправить слова** to fix an individual word or replace every exact match in this recording. Save recurring corrections to the browser dictionary explicitly to apply them to new transcriptions (for example, `патов` → `паков` in gaming narration). Recognition can still mishear words, so review the captions before exporting them into the MP4. Click **Субтитры** again to hide them.

Words follow the attached narration, not the gameplay sound: changing its start or cutting a portion re-times the captions, including over a held final frame. Project JSON and autosave store the enabled transcript, including corrections, tied to the exact sound content. Reconnect that same sound after restoring a project.

## Night studio interface

The editor, Kuaishou importer and sound library share a slate-blue dark interface, self-hosted Manrope Cyrillic/Latin variable type, bold headings and larger controls. Browser/PWA chrome also uses the dark palette. Tablet settings form two groups; phones use a single column with readable inputs. No video processing or stored sound IDs were changed by the redesign. See `DESIGN.md` for palette, typography and font provenance.

## Reusable sound library

In the video editor, **Выбрать** sets the primary soundtrack (including the voice used for subtitles). **Наложить** adds a separate library sound without replacing it. Add up to three extra sounds. In **Громкость дорожек**, adjust the source video, primary soundtrack and each added layer independently from 0% to 100%, including during playback. Set each added layer’s start time there as well. The layers play together, stop at the end of the existing edit and are mixed into the exported MP4. Removing a layer does not delete its library file. Drafts and project JSON remember layers by library ID; restore the same audio files first when moving a project to another browser.

In **Твои звуки**, click **Добавить звуки** and select music, narration or sound-effect files. Files are saved in this browser's IndexedDB, not just kept in memory. If the montage has no soundtrack, the first successfully saved sound is selected. Otherwise uploading only adds to the library without replacing the active soundtrack. Use **Выбрать** to switch tracks for any later video.

- Upload up to 20 files per batch. Limits: 100 distinct sounds, 150 MiB/file, 500 MiB total, up to one hour per sound. Browser/device quotas may be smaller and are reported without claiming success.
- Search by title/original filename; sort by recent/name/duration. Preview has an explicit player and stop state. Rename, download an original or safely confirm deletion under **Ещё**. Re-uploading identical bytes does not duplicate storage or undo a rename.
- One library sound is active per montage, using the existing start-offset and volume controls. This is not a multi-layer sound-effects timeline.
- Files/names survive normal reloads and closing the browser. **They are local to this browser profile and origin**: another browser/device or the portable localhost copy has a separate library. Nothing is uploaded or synchronized to the server.
- Manual site-data cleanup, private browsing, storage pressure or browser settings can remove local data. Keep originals separately. **Где хранятся звуки? → Защитить от автоочистки** requests persistent storage if supported; the browser may decline, and manual cleanup still deletes it.
- Project JSON stores the selected sound's name/settings, not library bytes. Removing a library item does not remove an already attached copy from the current montage.

## Kuaishou links, quieter original audio and your own sounds

Short shares and direct mobile video links support both Kuaishou `photo` and `long-video` pages. Paste the complete **Share** message, including Chinese/English text; Chinese quote/bracket wrappers around the URL are handled too. Only public single-video pages on the approved hosts are accepted; profile pages, login-only/private videos and access restrictions are not bypassed.

**Download format:** TikTok is preselected. Paste a public link, optionally select a saved voice and prepare the clip. Each link gets a separate 1080×1920/60 MP4 with the chosen mix and the editor's TikTok finishing profile, without opening the editor. Direct TikTok imports also check the first 1.5 seconds of the actual mixed file before applying the finishing effects. At most one second of a confirmed black, silent opening is skipped; early speech or visible gameplay takes precedence. When a pause is removed the result card shows its duration. The original download and the editable source keep the entire intro. The profile also slightly shortens playback (+2.5% speed). The preview and primary download refer to the finished file. An original download remains available separately. Select **1080p / 60 fps** instead to preserve the full frame, original proportions and timing, or **Как в источнике** for no picture re-encode.

**Source quality versus output format:** the downloader ranks the public primary video's H264/HEVC renditions by explicit metadata; native FPS is used only when provided. Output 1080p/60 does not recover details missing from a 576p source or invent motion missing from 30 fps. Upscaling/frame repetition is disclosed in each result. Native Full HD/60 requires a genuinely suitable original.

The converter first uses native browser WebCodecs H.264 encoding with high-quality full-frame scaling, preferring hardware acceleration and retaining encoded AAC audio. Every output sample has an explicit rational 60fps timestamp; missing motion is repeated, not invented. Its preferred video bitrate is 12 Mbps and adapts to the complete duration/audio budget, with a hard 242 MiB output limit and eight-minute native deadline. Native encoding uses bounded decoder/encoder queues and streaming Blob parts rather than keeping a whole MP4 in WebAssembly memory.

Both native and software output must pass the same actual dimensions, SAR, nominal 60fps, audio-presence and duration checks before an HD result is presented. The software fallback uses Lanczos, H.264 CRF18/superfast with duration-derived VBV bounds, AAC192k, an output-size guard and a 30-minute overall deadline. It can be much slower; keep the tab open. Input is limited to 250 MiB. Extreme aspect ratios are rejected, not cropped. Canceling a per-result **Подготовить 1080p / 60 fps** upgrade retains its source.

The processed native-size file is retained for the editor to avoid double video re-encoding. The handoff selects 1080p/60 export settings; a compatible H.264 fallback is used if the original codec cannot play in the browser. When the native cleaned file differs from the HD download, its additional download link supplies the media needed for project restoration. A failed conversion is explicitly marked as not 1080p/60; the source remains distinguishable and can be retried.

Open **Kuaishou**, paste up to ten public links/share messages, select your optional sound and click the prepare button for the selected format. Direct link: https://jitteryy.github.io/hitori-cut/#kuaishou

The downloader reads public share-page streams, ranks the available renditions and copies the selected MP4. No resolution is invented or upscaled. It does not use login cookies, bypass CAPTCHA, paywalls, DRM or private access. Some links will fail if Kuaishou changes its page format or restricts public access.

**Watermark scope:** a direct platform stream may omit a platform-added watermark. Burned-in creator names/logos/text are **not removed, inpainted or certified absent**. The UI labels this honestly. Do not represent somebody else's footage as your own.

**The regular importer no longer uses AI cleanup.** It linearly lowers **all original audio together** (default20%): gunshots, footsteps, existing music and commentary. It does not distinguish or remove any voice/music source and applies no spectral masks, gates, dynamic compression, synthetic effects or auto-boost. Changing volume still requires high-bitrate AAC encoding; that is not a bit-exact copy of the compressed original audio.

**Добавить свой звук** is available directly beside the links. It uses the same persistent browser sound library as the montage editor: upload a collection once, choose one active soundtrack, preview/rename/remove/download it later. Default own-track gain is80%; choose its start offset. The selected section begins at video time0, never loops, is padded with silence if short and trimmed at the video end. Clearing the selected sound and applying again removes the prior overlay, including on silent original footage.

The float sum is measured before any integer conversion; a single shared attenuation is applied only if required for peak safety, then decoded AAC peaks are checked. This avoids clipping without reshaping dynamics. Both native/editor and existing HD files can have audio updated with video stream-copy; video packet hashes remain unchanged. No silent multichannel downmixing: mono/stereo is supported, and mono is duplicated to stereo only when mixing it with stereo audio.

Sound files remain local. Results plus the currently loaded own track share a600MiB retained-media budget. Removing a saved library item does not erase an already selected copy; clearing site data/private mode/eviction can erase the library. Download finished videos before closing the tab. Already adjusted clips use100% clip-audio level when handed to the montage editor; an embedded own soundtrack clears the editor's separately selected music to avoid doubling it, without deleting saved library sounds.

Retired separation experiments remain in source history/files for reference, but are not imported by the regular UI. Standard builds/portable ZIPs do not include their generated model weights or ONNX runtime, and normal processing does not download/run them.

The public downloader has conservative resource limits: one download worker, bounded queue/cache, 250 MiB per video, a 120-second share-page deadline followed by one shared eight-minute CDN-media budget across all rendition attempts, a separate eight-minute client-transfer bound, ten-minute expiry, at most two file-read attempts per job and one active reader. The browser separates its eleven-minute server-resolution budget from the eight-minute transfer budget, and retries one interrupted/truncated transfer using the same cached job, not another upstream import. The isolated HTTPS proxy uses TCP HTTP/1.1 or HTTP/2 rather than HTTP/3 for these large downloads. Admission is capped at 24 jobs per rolling day and 12 per hour. Behind the shipped loopback proxy the hourly limit is shared, not a user identity. These are download-service safeguards, **not an export quota**. Received files are deleted through the client API cleanup; stale jobs expire automatically.

The static editor and local volume/music processing can work from the portable local copy. **Fetching a new Kuaishou link still requires internet and an available downloader.** Backend source is included under `backend/`; it is not hosted by GitHub Pages. See `backend/README.md` and `deploy-media/README.md` for operation. A website/free DNS provider or Kuaishou itself can change; this is not a promise of permanent service availability.

## Important limitations

- Normal export does not recognize kills or select highlights: it retains all input footage. Legacy heuristic planner source/tests are retained for compatibility, not invoked by the whole-video interface.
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
# Optional headless local launch: python serve-local.py --no-open
# Node fallback: node serve-local.mjs --no-open
```

`postinstall` vendors pinned single-thread FFmpeg and native-video dependency license texts. React, FFmpeg, the transparent logo and fonts are bundled locally. Standard builds neither download nor ship the retired separation models/ONNX runtime, and no external inference API is used. Link import uses the configured separate media endpoint; it never uploads locally selected recordings or audio.

Optional desktop-only format/memory stress check (about 1 GiB observed Node RSS for the 500 MiB case):

```sh
node --import tsx scripts/check-sound-backup.mjs 500
```

The development-only `scripts/render-matrix.browser.js` runs actual native/software render combinations after a documented local fixture is supplied. `scripts/soak-render.browser.js` adds bounded longevity/cancellation checks (default 95 minutes, metadata-only results). Neither is loaded by the app or deployed as an automatic user test.

Create a portable built archive:

```sh
npm run build
python scripts/package-offline.py
```

## GitHub Pages

This source is a standalone repository; it contains no shop configuration, Telegram sessions, tokens, or recordings. The base path is `/hitori-cut/`. Enable Pages with the GitHub Actions source. `.github/workflows/pages.yml` tests, builds and deploys `dist` on pushes to `main`.

There is no need to commit generated WASM or `dist`. The workflow obtains pinned dependencies using `package-lock.json`. The prebuilt offline release contains the complete runtime so it remains usable without future package downloads.

## Privacy and safety

Locally selected media stays in object URLs and worker memory. There is no analytics beacon, advertising tracker, user database, or video-upload endpoint. For Kuaishou import, the link is sent to the dedicated downloader, which fetches a public stream into a private temporary cache and transfers it to the browser. Standard processing uses no model separation. Hosting still processes ordinary request technical data. Cancelling encoding terminates the worker; later work starts a fresh one. Video inputs/results are not persisted by the app. Saved sound-library files and project-decision drafts are intentionally stored locally in this browser; sound backups are explicit downloads. Download projects/results yourself before closing the page.

See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for the GPL-licensed FFmpeg engine, wrapper and React licenses, corresponding source locations and rebuild information.
