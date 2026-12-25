# Isolated public-link downloader deployment

The browser editor remains on GitHub Pages. This separate Python 3.10+ / Caddy service only retrieves public Kuaishou MP4 streams. Audio ML runs in the browser, **never on the small VPS**.

## Installed layout

- Python: `/srv/hitori-media/current/backend/server.py`, listening only on `127.0.0.1:8791`.
- Python state/cache: `/var/lib/hitori-media`, owned by a dedicated non-login `hitori-media` user.
- HTTPS proxy: `hitori-media-proxy.service`, dedicated `hitori-media-proxy` user/state, configuration `/etc/hitori-media/Caddyfile`.
- Public endpoint: `https://media.157.228.191.202.sslip.io`.
- Existing reviewed Caddy executable: `/usr/local/lib/hitori-ai/caddy`. The disabled old AI service/configuration is not enabled or edited.

The first-install script requires trusted staged code, root, unused 80/443/8791 ports and the existing Caddy executable. It refuses to overwrite an existing deployment. ERR/INT/TERM activation rollback stops/removes only the two new dedicated units, config and current symlink; new state/releases are retained for inspection. It does not restart or change merchant services.

The deployment was checked on the existing Ubuntu Python 3.10 host with the backend's mocked test suite before activation. The final primary-photo-scope update passed all 35 tests on the target before switching its dedicated release. `FunPayCardinal@onyx.service` and `playerok-universal.service` remained active. Initial idle memory observations were approximately 11 MiB Python / 20 MiB proxy; these are observations, not maximum-use claims.

## Resource limits and trust boundaries

- Python: 160 MiB hard memory ceiling, 25% of one CPU; proxy: 128 MiB and 20% CPU.
- No server-side FFmpeg, Torch, GPU inference, model downloads, package installation or new paid service.
- HTTPS only, bounded redirects, strict public share/CDN host allowlists, public-IP checks and TLS-SNI-preserving IP pinning. Every redirect is revalidated. The socket watchdog applies the absolute upstream deadline, including HTTP framing.
- One download worker, bounded request slots/queue, 250 MiB/file, 600 MiB reserved cache budget, 120-second public-page deadline, one shared 480-second CDN-media deadline across candidates, a separate 480-second ready-file transfer deadline, ten-minute expiry.
- Large video delivery uses TCP HTTP/1.1 and HTTP/2. HTTP/3 is disabled on this dedicated proxy, and `Alt-Svc: clear` removes previously advertised QUIC routes. This is a transport reliability mitigation; do not infer that every interrupted transfer was caused by QUIC.
- 24 admissions per rolling day; 12 per rolling hour/socket-peer hash. **Behind the loopback proxy the hourly bucket is shared.** This is intentionally conservative, not authenticated per-user billing. Admission counters are in memory and reset on service restart.
- Each opaque job permits two file-read starts and one concurrent reader. DELETE/expiry cancels active readers. CORS is not authentication; opaque random job IDs and hard resource budgets limit exposure of the deliberately public endpoint.
- Caddy rewrites `Host` to the loopback backend. Preserve that setting: backend Host checks otherwise reject requests. Spoofable forwarded client-IP headers are not trusted by the Python service.
- Public pages/streams only. Login cookies, private content, CAPTCHA, DRM and paywalls are not bypassed. No request bodies, signed media URLs or personal fields are logged by the Python application. Caddy may retain ordinary technical error context.

## Checks and stopping

Run these commands on the server, not in a Windows shell:

```sh
systemctl is-active hitori-media.service hitori-media-proxy.service
curl --fail http://127.0.0.1:8791/health
curl --fail https://media.157.228.191.202.sslip.io/health
systemctl show hitori-media.service hitori-media-proxy.service -p MemoryCurrent
```

To disable only the new importer:

```sh
systemctl disable --now hitori-media-proxy.service hitori-media.service
```

The static local video editor remains usable. For source updates, review and stage a new dedicated release, run backend tests on the target, preserve the state directories, switch only the importer release and restart only `hitori-media.service`. Review proxy changes separately. Never rerun first-install as a blind update or install a heavyweight model on this host.

Free wildcard DNS, certificate issuance, hosting and upstream page formats are external dependencies and may change. No permanent-availability guarantee is made.
