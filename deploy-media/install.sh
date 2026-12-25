#!/usr/bin/env bash
# First install only. Dedicated services; no merchant/AI configuration changes.
set -euo pipefail
umask 077
source_dir=${1:?Absolute trusted staging directory required}
[[ "$source_dir" = /* && $(id -u) -eq 0 ]] || exit 1
[[ -f "$source_dir/backend/server.py" && -f "$source_dir/deploy-media/Caddyfile" ]] || exit 1
[[ ! -e /srv/hitori-media/current && ! -L /srv/hitori-media/current ]] || { echo 'Existing deployment: review an explicit update instead.'; exit 1; }
for path in /etc/systemd/system/hitori-media.service /etc/systemd/system/hitori-media-proxy.service /etc/hitori-media/Caddyfile; do
    [[ ! -e "$path" ]] || { echo 'Dedicated configuration already exists; stop for review.'; exit 1; }
done
if ss -ltnH | awk '{print $4}' | grep -Eq ':(80|443|8791)$'; then
    echo 'Required port is occupied. No changes made.'; exit 1
fi
/usr/local/lib/hitori-ai/caddy validate --config "$source_dir/deploy-media/Caddyfile" --adapter caddyfile >/dev/null
rollback() {
    systemctl disable --now hitori-media-proxy.service hitori-media.service >/dev/null 2>&1 || true
    rm -f /etc/systemd/system/hitori-media.service /etc/systemd/system/hitori-media-proxy.service /etc/hitori-media/Caddyfile /srv/hitori-media/current
    systemctl daemon-reload
    echo 'Dedicated activation rolled back; retained new state/release for inspection. Existing services untouched.'
}
trap rollback ERR
trap 'rollback; exit 130' INT
trap 'rollback; exit 143' TERM
getent passwd hitori-media >/dev/null || useradd --system --home-dir /var/lib/hitori-media --shell /usr/sbin/nologin hitori-media
getent passwd hitori-media-proxy >/dev/null || useradd --system --home-dir /var/lib/hitori-media-proxy --shell /usr/sbin/nologin hitori-media-proxy
release=$(date -u +%Y%m%dT%H%M%SZ)
release_dir=/srv/hitori-media/releases/$release
install -d -m 0755 /srv/hitori-media /srv/hitori-media/releases "$release_dir" "$release_dir/backend" /etc/hitori-media
install -d -m 0700 -o hitori-media -g hitori-media /var/lib/hitori-media
install -d -m 0700 -o hitori-media-proxy -g hitori-media-proxy /var/lib/hitori-media-proxy
cp -R "$source_dir/backend/." "$release_dir/backend/"
find "$release_dir/backend" -type d -exec chmod 0755 {} +
find "$release_dir/backend" -type f -exec chmod 0644 {} +
install -m 0644 "$source_dir/deploy-media/Caddyfile" /etc/hitori-media/Caddyfile
install -m 0644 "$source_dir/deploy-media/hitori-media.service" /etc/systemd/system/hitori-media.service
install -m 0644 "$source_dir/deploy-media/hitori-media-proxy.service" /etc/systemd/system/hitori-media-proxy.service
ln -s "$release_dir" /srv/hitori-media/current
systemctl daemon-reload
systemctl enable --now hitori-media.service
curl --fail --silent --show-error --retry 5 --retry-connrefused --retry-delay 1 http://127.0.0.1:8791/health
systemctl enable --now hitori-media-proxy.service
curl --fail --silent --show-error --retry 12 --retry-all-errors --retry-delay 3 --connect-timeout 8 --max-time 15 https://media.157.228.191.202.sslip.io/health
trap - ERR INT TERM
printf '\nIsolated downloader installed: %s\n' "$release"
