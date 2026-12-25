# Public Kuaishou importer

Original Python 3.10+ standard-library implementation. No dependencies, AI, FFmpeg,
browser, cookies, platform credentials, proxy environment variables, or third-party
extractor code. The reference shell script was read to identify share-page formats;
none of its implementation is incorporated here.

## Run

```sh
HITORI_MEDIA_DATA=/var/lib/hitori-media \
  python3 /srv/hitori-media/current/backend/server.py
```

Defaults: `127.0.0.1:8791`. CLI: `--port`, `--data-dir` (overrides
`HITORI_MEDIA_DATA`), `--bind 127.0.0.1` only. Without an environment variable, data
is under `./data` relative to the existing service working directory. Use a private,
service-owned data directory, not a shared writable directory. Only a marked,
exclusive `hitori-kuaishou-*` temporary child contains video files. A file lock
prevents multiple importers using the same data directory. On restart, only marked
children belonging to this importer are reclaimed; unrelated files stay untouched.
SIGTERM/SIGINT clean up this process's cache. Job metadata and rate-limit hashes
are memory-only and reset on restart; cached files are not restored as jobs.

No deployment, SSH, TLS configuration, or merchant-service changes are included.
A reverse proxy must forward **`Host: 127.0.0.1:8791`** to pass the local Host
check. Preserve the real browser `Origin`; do not fabricate an allowed origin.
The public hostname is an ingress concern, not an allowed backend Host header.

## API

- `GET /health` → `200 {"ok":true}`
- `GET /api/kuaishou/discover?feed=1&since=0` returns a snapshot of up to 600 unique
  public cards, a numeric `revision` and `age` (seconds since last successful search,
  or null during startup). Pass that revision as `since` to receive just new and
  refreshed cards. No upstream request is made by this endpoint. The service runs
  one collector thread even without browsers connected; it rotates 143 fixed searches,
  waits 5 seconds between requests during warmup (under 80 cards), then 30 seconds,
  backing off to 10 minutes on repeated source failures. The rolling feed lives only
  in memory, expires cards after six hours without sightings and warms up on restart.
- `GET /api/kuaishou/discover?variant=0` → `200 {"items":[...]}`. Variants `0..7`
  select fixed PUBG Mobile / Metro Royale Chinese search terms (default `0`). Each
  item has `id`, canonical `https://www.kuaishou.com/short-video/<id>` URL, `title`,
  and optionally `author`, `duration` in seconds, `tags` and `preview`. This reads current public
  video metadata from `https://semlp-partner.kuaishou.com/dynamic` — not links to
  search pages, paid search, a seed catalog, or a promise of availability/quality.
  No API key, cookies or JS execution. The poster and video on the same SSR card must
  agree on the public token. `preview` is a temporary MP4 URL from that
  same card: exact matching `clientCacheKey`, HTTPS, no credentials/port/fragment,
  `/upic/` path, subdomains only of `kwimgs.com`, `yximgs.com`, `kwaicdn.com`, or
  `kwai.net`. Discovery never fetches or logs this URL. Do not persist previews;
  use the stable canonical `url` for saving/importing.
  Errors: `400` invalid variant, `429` another lookup in flight or recent failed attempt,
  `502` source unavailable or no usable cards. As with import, Host/Origin guards apply.
  Forward this exact route at ingress with the query intact and allow at least 20s
  for upstream headers. Response JSON is not cached by browsers/proxies.
- `POST /v1/import`, JSON `{ "url": "share link or share text" }` → `202 ImportJob`
- `GET /v1/jobs/<id>` → `200 ImportJob` (or `404` after deletion/expiry)
- `GET /v1/jobs/<id>/file` → streamed `video/mp4`, attachment with generated filename;
  `404` when not ready, already streaming, expired or the token's download budget
  is exhausted. Full-file GET only; no Range protocol. At most **two started
  transfers per job token**, with **one active reader**; aborted transfers also
  consume a start. GET does not auto-delete: the frontend should DELETE finally.
- `DELETE /v1/jobs/<id>` → `204`; cancellation also removes partial files.

`ImportJob` matches `src/import-contracts.ts` (read-only): opaque 48-hex-character
ID; `queued/resolving/downloading/ready/error`; progress `0..1`; Russian `message`;
optional title, bytes, fileName, quality, error; `expiresAt` is Unix milliseconds.
Every job has `watermark: "unverified-source"`. A ready result uses a filename
unrelated to upstream titles. Errors expose no upstream URLs or response bodies.

Accepted pasted links: HTTPS `www.kuaishou.com/short-video/<id>`,
`www.kuaishou.com/f/<id>`, `v.kuaishou.com/<id>`, and the exact mobile hosts
`m.gifshow.com` / `v.m.chenzhongtech.com` with `/fw/photo/<id>` or
`/fw/long-video/<id>`. The same narrow public-video paths are supported for
redirects and direct pasted mobile links. Share text must contain exactly one
HTTP(S) URL; ordinary Chinese quotation/bracket wrappers are delimiters, not
part of the URL. Parent domains, sibling hosts and arbitrary mobile paths are
not accepted. No new media domain was added; `v.m.chenzhongtech.com` remains
ineligible as a media CDN.
Input fragments, explicit ports
(including 443), credentials, local URLs, and non-HTTPS upstreams are rejected.

The extractor reads public JSON/SSR and OG video metadata without executing JS.
It also follows bounded, reachable Apollo primary-photo references and reads explicit
H264/HEVC `videoResource` manifests. Backup URLs retain their rendition metadata.
Within the existing watermark preference, candidates rank by dimensions, explicitly
provided FPS, then bitrate; FPS is never guessed from a URL or a quality label.
When an explicit primary photo exists, only its `manifest` and `mainMvUrls`
renditions are considered; recommendation/related/ad branches and unrelated OG or
raw MP4 literals cannot re-enter through a global fallback. Multiple independent
primary photo identities fail closed unless their internal identities agree.
Numeric internal `photoId` values are never compared to public URL tokens. An
empty/unsupported primary also fails rather than selecting another video's URL.
It ranks explicitly offered public streams by representation height, width, native
frame rate, bitrate and then known quality suffixes. Explicitly non-watermarked
streams only win when quality otherwise ties; nothing is removed from the video.
It never rewrites a URL to manufacture a clean rendition, crops/removes pixels,
or bypasses login, captcha, payment, region controls, encryption or DRM. An
unavailable/changed/restricted page fails safely. MP4 MIME and the opening ISO BMFF
`ftyp` signature are checked, not a full codec/decode audit.

## Bounds and security

- Discovery: fixed HTTPS request URLs, no redirects, existing public-only DNS
  checks and pinned TLS transport, 15s absolute network deadline, 512 KiB uncompressed
  HTML, up to 12 items per variant. At most one discovery fetch globally at once;
  10-minute successful cache for the eight legacy variants, at most one attempt per variant per minute even on
  failure. Discovery does not consume job quotas or write video files.
- One download worker; queue capacity two. A conservative 250 MiB reservation for
  each pending job can reject admission before the queue fills.
- HTML: 6 MiB; structured JSON parse budget: 18 MiB; at most 1,024 stream
  candidates and 100,000 traversed metadata nodes. MP4: 250 MiB; total
  cache/reservations: 600 MiB.
- Public share-page deadline: 120 seconds, including redirects/DNS/headers/page bytes.
  Offered CDN media gets a separate 480-second deadline created exactly once after
  primary extraction; all candidate/mirror attempts share it. Slow but progressing
  media is not stopped by the old combined 120-second cap. Idle socket and absolute
  watchdog protections are retained.
  Delivery of the ready file to a slower client has a separate absolute 480-second
  deadline (still below its 600-second TTL), with the existing bounded read starts
  and one-active-reader policy unchanged. The browser retries one interrupted
  transfer using that same ready token. Partial files are never returned as success.
  Stream diagnostics contain only fixed event/type and numeric byte/time fields,
  never request IDs, URLs, headers, titles, addresses or traceback content.
  Every active upstream transport has an absolute-deadline watchdog that calls
  `socket.shutdown()` even while TLS handshake, response-header parsing or chunk
  framing is blocked inside a library call. Tiny continuous reads cannot extend
  this deadline. The watchdog survives `http.client`'s internal Connection: close
  handoff to the response body, and is cancelled in final connection cleanup.
  Each socket wait is at most 12 seconds and DNS wait at most 5 seconds. OS DNS
  resolution is isolated in one bounded executor thread (an OS lookup may outlive
  the caller's wait). No unbounded per-request DNS threads.
- At most five redirects, revalidating URL, host and **all resolved public IPs**
  every time, even for a same-host redirect. TLS connects to the validated IP,
  verifies the original hostname/certificate and sends that hostname as SNI.
- Exact share hosts; media suffix allowlist with dot boundaries:
  `kwai.net`, `yximgs.com`, `kwaicdn.com`, `gifshow.com`, `kuaishou.com`.
  This includes platform-controlled `ksc1`/`upic` hosts under those suffixes,
  **not arbitrary hosts with those words in their path/name**. Private, loopback,
  link-local, reserved, multicast and transition-address destinations are denied.
- No redirects to arbitrary login/API/CDN domains, no environment proxies, no
  cookie jar, no Referer spoofing, no signed-URL output from import jobs and no persistent
  user-data logs. The VPS does not decode discovery previews. The browser and a separate scheduled frame-index build may sample bounded prefixes of these public previews.
- Streaming uses 64 KiB chunks, no whole-video buffering. Eight simultaneous local
  HTTP connections maximum; slow local streams have bounded socket/total waits.
  Each job token permits only two started file transfers across all clients/IPs,
  and only one active reader. This caps output at twice the file size per accepted
  job, including aborted/replayed GETs. Changing request headers cannot reset it.
  DELETE/expiry closes active readers so open-but-unlinked files cannot escape the
  disk budget.
- Cache TTL: ten minutes after readiness; failed/queued metadata also expires.
- Admission: 24 accepted jobs in a rolling day globally, **12 per socket-peer IP
  per rolling hour**. Salted hashes exist only in memory. Forwarded IP headers are
  deliberately ignored: **behind Caddy all clients share the 12/hour limit**.
  This still accommodates a sequential batch of ten. Restart resets counters.
- A generated private job ID is the file capability; do not expose it in logs.

CORS is restricted to `https://jitteryy.github.io`, `https://hitori-cut.pages.dev`, and HTTP `127.0.0.1`/`localhost`
on ports `8789`, `5178`, `5180`, with no credentials. Other origins are rejected.
**CORS is not authentication.** Non-browser callers can omit or forge Origin; the
public endpoint is intentionally only budget-bounded. This design cannot guarantee
availability against someone deliberately consuming the small shared quota.

## Tests

```sh
cd backend
python3 -m unittest -v
```

Tests are offline `unittest` mocks plus real local ephemeral-port HTTP. They cover
URL/host/IP SSRF checks, mixed DNS answers, pinned IP and TLS SNI, redirect rechecks,
real socket-pair trickled-header/chunk-framing absolute-deadline regressions,
primary-versus-recommended/ad scoping, ambiguous primary identities, numeric-ID
live-shaped fixtures, byte/time/queue/cache/rate bounds, parser quality and explicit watermark metadata,
invalid MP4/HTML, expiry, active cancellation, crash recovery, ownership, per-token
file replay/reader bounds, HTTP and exact CORS. Tests do not call upstream or require any external tools.

Live discovery check through the local HTTP service (not a mock): all eight variants
returned six items each; cold requests took 2.2–4.6s. Variant 0 returned
`https://www.kuaishou.com/short-video/3xu9rewqhjtbkxi`; resolving its public page
with the existing importer yielded two MP4 renditions. Results change over time;
verify at public ingress after updating its route. No public API stability guarantee.

### Actual public verification (2026-11-28)

Verified locally, with ordinary iPhone Safari UA and **no auth/cookies/browser**:
public sample `https://www.kuaishou.com/short-video/3xydvb6fbge95fm` produced four
unique offered MP4 URLs. A real Store import downloaded the complete best-ranked
file, reached `ready`, read it back and deleted it: **23,903,706 bytes**, manifest
**1280×720**, quality `720p`, progress `1`, 86.4 seconds. MP4 signature passed;
`watermark` remained `unverified-source`. The owned cache was then removed.
No footage, signed URLs, title or user metadata were retained/published.

TLS hosts actually used: `www.kuaishou.com` → `m.gifshow.com` → `v1.kwaicdn.com`.
Another offered source used `v23-3.kwaicdn.com`. No additional CDN suffix was needed.
The alternate sample ending `3xtq3fk4h5t4mg9` returned a public HTML page without
an extractable public MP4 and correctly failed; no workaround was attempted.
These findings are point-in-time, from the local network, not a guarantee that
VPS egress/region or future platform markup will behave the same. Re-test after
deployment through the new ingress; do not loosen allowlists to make failures pass.
