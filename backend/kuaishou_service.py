"""Bounded public Kuaishou importer. Python 3.10+, standard library only."""
from __future__ import annotations

import argparse
from collections import OrderedDict
import concurrent.futures
import hashlib
import html
from html.parser import HTMLParser
import http.client
import ipaddress
import json
import os
from pathlib import Path
import queue
import re
import secrets
import signal
import shutil
import socket
import ssl
import struct
import tempfile
import threading
import time
from urllib.parse import parse_qs, quote, urljoin, urlsplit
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HTML_LIMIT = 6 * 1024 * 1024
# The scripts of the largest page, and the JSON inside their strings twice: for the main photo and for its streams.
JSON_PARSE_BUDGET = 3 * HTML_LIMIT
MEDIA_LIMIT = 250 * 1024 * 1024
CACHE_LIMIT = 600 * 1024 * 1024
TTL = 600
WALL_TIME = 120
# CDN media may be much slower than the small public share page. One bound for all renditions.
MEDIA_FETCH_TIME = 480
# Slow client downloads have a separate absolute bound, shorter than the ready-file TTL.
FILE_TRANSFER_TIME = 480
REDIRECT_LIMIT = 5
USER_AGENT = ('Mozilla/5.0 (iPhone; CPU iPhone OS 16_0 like Mac OS X) '
              'AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.0 Mobile/15E148 Safari/604.1')
ORIGINS = frozenset(['https://jitteryy.github.io', 'https://hitori-cut.pages.dev'] + [
    f'http://{host}:{port}' for host in ('127.0.0.1', 'localhost')
    for port in (8789, 5178, 5180)])
SHARE_HOSTS = frozenset(('www.kuaishou.com', 'v.kuaishou.com', 'm.gifshow.com',
                         'v.m.chenzhongtech.com'))
# A suffix match always includes a dot boundary. Never accept arbitrary CDN hosts.
MEDIA_SUFFIXES = ('kwai.net', 'yximgs.com', 'kwaicdn.com', 'gifshow.com', 'kuaishou.com')
REDIRECT_CODES = (301, 302, 303, 307, 308)
CACHE_MARKER = 'hitori-kuaishou-public-cache-v1\n'
CACHE_PREFIX = 'hitori-kuaishou-'


class CacheDirectory:
    """Single owner and crash recovery, never a sweep of arbitrary data-dir contents."""
    def __init__(self, parent):
        parent = Path(parent).resolve()
        parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        self.lockfile = (parent / '.hitori-kuaishou.lock').open('a+b')
        try:
            if os.name == 'nt':
                import msvcrt
                self.lockfile.seek(0)
                if self.lockfile.read(1) == b'':
                    self.lockfile.write(b'0')
                    self.lockfile.flush()
                self.lockfile.seek(0)
                msvcrt.locking(self.lockfile.fileno(), msvcrt.LK_NBLCK, 1)
            else:
                import fcntl
                fcntl.flock(self.lockfile.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.lockfile.close()
            raise RuntimeError('Another importer already owns this data directory') from None
        for candidate in parent.glob(CACHE_PREFIX + '*'):
            marker = candidate / '.owner'
            try:
                if (candidate.is_dir() and not candidate.is_symlink() and not marker.is_symlink() and
                        marker.stat().st_size == len(CACHE_MARKER) and
                        marker.read_text(encoding='ascii') == CACHE_MARKER):
                    shutil.rmtree(candidate)
            except OSError:
                pass
        self.root = Path(tempfile.mkdtemp(prefix=CACHE_PREFIX, dir=parent))
        (self.root / '.owner').write_text(CACHE_MARKER, encoding='ascii', newline='')

    def close(self):
        shutil.rmtree(self.root, ignore_errors=True)
        if os.name == 'nt':
            import msvcrt
            self.lockfile.seek(0)
            msvcrt.locking(self.lockfile.fileno(), msvcrt.LK_UNLCK, 1)
        self.lockfile.close()


class ImportFailure(Exception):
    """Safe user-facing failure; never include upstream URLs, response bodies or IPs."""


class AdmissionFailure(ImportFailure):
    def __init__(self, message, status=429):
        super().__init__(message)
        self.status = status


def validate_url(url: str, media=False):
    if (not isinstance(url, str) or len(url) > 8192 or
            re.search(r'[\s\x00-\x1f\x7f\\]', url)):
        raise ImportFailure('Некорректная ссылка.')
    try:
        parts = urlsplit(url)
        host = parts.hostname or ''
        if (parts.scheme != 'https' or parts.username is not None or
                parts.password is not None or parts.port is not None or
                '#' in url or not host.isascii() or parts.netloc.lower() != host or
                not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*', host)):
            raise ValueError()
    except ValueError:
        raise ImportFailure('Допустимы только обычные HTTPS-ссылки без порта и фрагмента.') from None
    allowed = (any(host == suffix or host.endswith('.' + suffix) for suffix in MEDIA_SUFFIXES)
               if media else host in SHARE_HOSTS)
    if not allowed:
        raise ImportFailure('Этот адрес не входит в список публичных серверов Kuaishou.')
    if not media:
        patterns = {
            'www.kuaishou.com': r'/(?:short-video|f)/[A-Za-z0-9_-]+/?',
            'v.kuaishou.com': r'/[A-Za-z0-9_-]+/?',
            'm.gifshow.com': r'/fw/(?:photo|long-video)/[A-Za-z0-9_-]+/?',
            'v.m.chenzhongtech.com': r'/fw/(?:photo|long-video)/[A-Za-z0-9_-]+/?',
        }
        if not re.fullmatch(patterns[host], parts.path):
            raise ImportFailure('Нужна публичная ссылка на одно видео Kuaishou.')
    return parts


def parse_share_text(text):
    if not isinstance(text, str) or len(text) > 4096:
        raise ImportFailure('Вставьте одну ссылку Kuaishou (до 4096 символов).')
    urls = re.findall(r'https?://[^\s<>"\'\u201c\u201d\u2018\u2019\u3010\u3011\u300a\u300b\u300c\u300d\u300e\u300f]+', text)
    if len(urls) != 1:
        raise ImportFailure('Вставьте ровно одну публичную ссылку Kuaishou.')
    url = urls[0].rstrip('.,;!?)\u3002\uff0c\uff1b\uff01\uff09\u3011\u300b')
    # The same narrow public-video policy applies to pasted mobile URLs and redirects.
    validate_url(url)
    return url


def public_addresses(host):
    try:
        addresses = list(dict.fromkeys(info[4][0] for info in
                                      socket.getaddrinfo(host, 443, type=socket.SOCK_STREAM)))
        if not addresses:
            raise ValueError()
        for address in addresses:
            ip = ipaddress.ip_address(address)
            # IPv4-mapped IPv6, 6to4 and Teredo complicate routing; do not use them.
            if (not ip.is_global or ip.is_multicast or ip.is_unspecified or
                    (isinstance(ip, ipaddress.IPv4Address) and
                     (ip in ipaddress.ip_network('192.0.0.0/24') or
                      ip in ipaddress.ip_network('192.88.99.0/24'))) or
                    (isinstance(ip, ipaddress.IPv6Address) and
                     (ip not in ipaddress.ip_network('2000::/3') or
                      ip.ipv4_mapped or ip.sixtofour or ip.teredo))):
                raise ValueError()
        return addresses
    except (OSError, ValueError):
        raise ImportFailure('Не удалось безопасно определить публичный адрес сервера.') from None


class Cancel(threading.Event):
    """The stop of one import. It also cuts the connection that the import is waiting for."""
    conn = None

    def cut(self, conn):
        self.conn = conn
        if self.is_set():
            conn._expire()

    def set(self):
        super().set()
        if self.conn is not None:
            self.conn._expire()


class Deadline(float):
    """A moment of time.monotonic(). For a cancelled import it has already come."""
    cancel = None


def remaining(deadline):
    cancel = getattr(deadline, 'cancel', None)
    if cancel is not None and cancel.is_set():
        raise ImportFailure('Импорт отменён.')
    value = deadline - time.monotonic()
    if value <= 0:
        raise ImportFailure('Истёк срок сетевого запроса к источнику видео.')
    return min(12, value)


class PinnedHTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, host, address, timeout):
        super().__init__(host, port=443, timeout=timeout, context=ssl.create_default_context())
        self.address = address
        self.deadline = time.monotonic() + timeout
        self._transport_lock = threading.Lock()
        self._transport = None
        self._watchdog = None
        self._expired = False
        self._receiving_headers = False

    def _expire(self):
        # A per-read timeout is insufficient: HTTP header/chunk parsers can keep
        # receiving tiny increments forever inside one getresponse()/read1().
        with self._transport_lock:
            self._expired = True
            if self._transport is not None:
                try:
                    self._transport.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass

    def connect(self):
        # No second hostname lookup, proxy support, cookies, credentials or custom CA bypass.
        raw = socket.create_connection((self.address, 443), self.timeout)
        with self._transport_lock:
            self._transport = raw
            self._watchdog = threading.Timer(max(0, self.deadline - time.monotonic()), self._expire)
            self._watchdog.daemon = True
            self._watchdog.start()
        try:
            # Install the TLS transport BEFORE the potentially blocking handshake.
            wrapped = self._context.wrap_socket(raw, server_hostname=self.host,
                                                do_handshake_on_connect=False)
            with self._transport_lock:
                self._transport = wrapped
                self.sock = wrapped
                if self._expired:
                    wrapped.shutdown(socket.SHUT_RDWR)
            wrapped.do_handshake()
        except BaseException:
            self.close()
            raw.close()
            raise

    def getresponse(self):
        self._receiving_headers = True
        response = None
        try:
            response = super().getresponse()
            remaining(self.deadline)
            return response
        except BaseException:
            self._receiving_headers = False
            if response is not None:
                response.close()
            self.close()
            raise
        finally:
            self._receiving_headers = False

    def close(self):
        if self._receiving_headers:
            # http.client calls close() to detach a Connection: close response.
            # Keep our transport reference and watchdog alive for its BODY too.
            self.sock = None
            return
        with self._transport_lock:
            if self._watchdog is not None:
                self._watchdog.cancel()
                self._watchdog = None
            transport, self._transport = self._transport, None
            if transport is not None:
                transport.close()
        super().close()


# The first eight variants remain stable for older clients and catalog references.
# Only the server rotates the additional fixed searches, never user input.
BASE_TOPICS = ('PUBG地铁逃生科技击杀集锦', '国际服地铁逃生锁头打图', 'pubg地铁逃生科技打架集锦',
               'pubg地铁逃生开科技实战一穿四', 'PUBG地铁逃生透视自瞄素材', 'pubg地铁逃生m4击杀秀',
               'PUBG地铁逃生自瞄实战', '地铁逃生科技追踪反馈稳定外挂打图')
# Target footage with visible player markers rather than ordinary kill montages.
EXTRA_TOPICS = ('地铁逃生iOS绘制实战', '地铁逃生ios内核实战', '地铁逃生文件上色击杀',
                '地铁逃生ios改文件实战', 'PUBG地铁逃生改文件高风险', '地铁逃生VN实战',
                'pubg地铁逃生绘制直装实战', '地铁逃生内核黄体', 'PUBG地铁逃生白体实战',
                '地铁逃生透视自瞄第一视角', '地铁逃生科技打图', '和平精英地铁逃生科技打图',
                'PUBG地铁逃生辅助骨骼透视实战', '地铁逃生VN文件战神', '地铁逃生模拟器宙斯',
                '地铁逃生夏普追踪实战', '地铁逃生绘制追踪实战素材', '地铁逃生枭东ios免越狱',
                '地铁逃生直装绘制实战', '和平精英地铁逃生辅助透视红骨骼',
                'PUBG地铁逃生红色骨骼透视', 'PUBG国际服地铁逃生全图绘制追踪',
                '和平精英地铁逃生骨骼绘制', 'PUBG地铁逃生人物黄体实战', '地铁逃生绿体实战') + tuple(
    prefix + action
    for action in ('人物绘制实战', '透视方框射线', '骨骼标记实战', '方框射线实战', '巡查员人物透视',
                   '人物染色透视', '方框骨骼实战', '辅助绘制击杀', '天线透视实战', '骨骼射线追踪',
                   'ESP实战', '人物上色绘制', '科技透视实战素材', '全图透视击杀', '科技方框绘制',
                   '红色透视实战', '子弹追踪绘制', '透视自瞄实战视频', '绘制骨骼距离', '追踪透视打图')
    for prefix in ('PUBG地铁逃生', '地铁逃生', 'PUBG国际服地铁逃生', '和平精英地铁逃生')) + tuple(
    prefix + action
    for action in ('改文件打架', '改文件红体', 'ios上色实战', '改文件白体', '宙斯实战',
                   'ios追踪反馈', '直装打图', '人物发光实战', '美化上色击杀', 'vn打图',
                   '夏普打架', '魔改文件实战', '白体范围实战', 'ios绘制击杀', '黄体打图')
    for prefix in ('地铁逃生', 'PUBG地铁逃生'))
DISCOVER_URLS = tuple('https://semlp-partner.kuaishou.com/dynamic?query=' + quote(topic)
                      for topic in BASE_TOPICS + EXTRA_TOPICS)
FEED_CAPACITY = 600
FEED_TTL = 6 * 3600
FEED_INTERVAL = 30
DISCOVER_LIMIT = 512 * 1024


def discovery_preview(entries, token):
    """Select a browser-only preview. Do not resolve or request this URL here."""
    for entry in entries[:8]:
        url = entry.get('url') if isinstance(entry, dict) else None
        if (not isinstance(url, str) or len(url) > 4096 or not url.isascii() or
                re.search(r'[\x00-\x20\x7f\\#]', url)):
            continue
        try:
            parts = urlsplit(url)
            if (parts.scheme != 'https' or not re.fullmatch(
                    r'(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:kwimgs\.com|yximgs\.com|kwaicdn\.com|kwai\.net)',
                    parts.netloc) or not re.fullmatch(r'/upic/(?:[A-Za-z0-9_=-]+/)*[A-Za-z0-9_=-]+\.mp4', parts.path)):
                continue
            keys = parse_qs(parts.query, keep_blank_values=True, max_num_fields=64).get('clientCacheKey', [])
            if len(keys) == 1 and re.fullmatch(re.escape(token) + r'(?:_[a-z0-9]+)*\.mp4', keys[0]):
                return url
        except ValueError:
            continue
    return None


def discovery_items(page):
    """Read public SSR cards, without fetching CDN URLs or exposing raw upstream metadata."""
    def text(v, limit):
        return ' '.join(v.split())[:limit] if isinstance(v, str) and not re.search(r'[\ud800-\udfff]', v) else ''

    marker = re.search(r'<script\b[^<>]{0,256}>\s*window\.INIT_STATE\s*=\s*', page)
    try:
        state = json.JSONDecoder().raw_decode(page, marker.end())[0] if marker else None
    except (ValueError, RecursionError):
        state = None
    items = {}
    for data in (state.values() if isinstance(state, dict) else ()):
        if not isinstance(data, dict) or not isinstance(data.get('photoList'), list):
            continue
        for card in data['photoList'][:32]:
            if not isinstance(card, dict):
                continue
            # Both the poster and video on the SAME card carry the public photo token.
            # logPid is an internal numeric identifier, not the canonical share token.
            def tokens(field, ext):
                values = card.get(field)
                if not isinstance(values, list):
                    return set()
                return {m[1] for entry in values[:8] if isinstance(entry, dict)
                        for m in [re.search(r'[?&]clientCacheKey=(3x[a-z0-9]{13})(?:_[a-z0-9]+)*\.' + ext + r'(?:&|$)',
                                            text(entry.get('url'), 4096))] if m}
            ids = tokens('photoViewUrl', 'jpg') & tokens('mainUrl', 'mp4')
            title = text(card.get('photoTitle'), 280)
            if len(ids) != 1 or not title:
                continue
            token = ids.pop()
            item = {'id': token, 'url': 'https://www.kuaishou.com/short-video/' + token, 'title': title}
            preview = discovery_preview(card['mainUrl'], token)
            if preview:
                item['preview'] = preview
            author = text(card.get('userNickName'), 80)
            if author:
                item['author'] = author
            ms = card.get('durationMls')
            if type(ms) is int and 0 < ms <= 86400000:
                item['duration'] = ms / 1000
            tags = list(dict.fromkeys(re.findall(r'#([^\s#]{1,48})(?=\s|#|$)', title)))[:8]
            if tags:
                item['tags'] = tags
            items.setdefault(token, item)
            if len(items) == 12:
                break
        break
    if not items:
        raise ImportFailure('Источник не вернул публичных видеокарточек для этой подборки.')
    return list(items.values())


class Discovery:
    def __init__(self):
        self.lock = threading.Lock()
        self.cache = {}
        self.retry = {}
        self.active = False
        # First discovery order is independent of refresh order. No signed URL
        # or media is stored on disk; cursors are unique across process restarts.
        self.feed = OrderedDict()
        self.revision = time.time_ns() // 1000
        self.updated = None

    def _expire(self, now):
        for key in [key for key, (_, seen, _) in self.feed.items() if now - seen >= FEED_TTL]:
            del self.feed[key]

    def _publish(self, items, now):
        self._expire(now)
        self.revision += 1
        self.updated = now
        for item in items:
            previous = self.feed.get(item['id'])
            if previous and previous[2].get('preview') and not item.get('preview'):
                continue
            self.feed[item['id']] = (self.revision, now, item)
        while len(self.feed) > FEED_CAPACITY:
            self.feed.popitem(last=False)

    def snapshot(self, since):
        with self.lock:
            now = time.monotonic()
            self._expire(now)
            if since > self.revision:
                since = 0
            return {'items': [item for rev, _, item in reversed(self.feed.values()) if rev > since],
                    'revision': self.revision,
                    'age': int(now - self.updated) if self.updated is not None else None}

    def collect(self, network, stop):
        # Warm the overlay-specific searches before the legacy montage queries.
        variant, failures = len(BASE_TOPICS), 0
        while not stop.is_set():
            try:
                self.get(variant, network)
                failures = 0
                delay = 5 if len(self.feed) < 80 else FEED_INTERVAL
            except AdmissionFailure:
                delay = FEED_INTERVAL
            except Exception:
                # A broken upstream must not kill the only collector or flood it
                # with retries. Never log source bodies, captions or signed URLs.
                failures = min(5, failures + 1)
                delay = min(600, FEED_INTERVAL * 2 ** (failures - 1))
            variant = (variant + 1) % len(DISCOVER_URLS)
            stop.wait(delay)

    def get(self, variant, network):
        now = time.monotonic()
        with self.lock:
            cached = self.cache.get(variant)
            if cached and cached[0] > now:
                return cached[1]
            if self.active or self.retry.get(variant, 0) > now:
                raise AdmissionFailure('Поиск сейчас занят или недавно был недоступен. Повторите позже.')
            self.active = True
            self.retry[variant] = now + 60
        try:
            items = discovery_items(network.discovery_page(variant, now + 15))
            with self.lock:
                finished = time.monotonic()
                if variant < len(BASE_TOPICS):
                    self.cache[variant] = (finished + 600, items)
                self._publish(items, finished)
            return items
        finally:
            with self.lock:
                self.active = False


class Network:
    def __init__(self):
        # Bound DNS work even when the OS resolver stalls. Admission is separately budgeted.
        # A lookup cannot be interrupted, so a stuck one must not be the only place.
        self.resolver = concurrent.futures.ThreadPoolExecutor(max_workers=4, thread_name_prefix='dns')

    def close(self):
        self.resolver.shutdown(wait=False, cancel_futures=True)

    def open(self, url, media, deadline, *, discovery=False):
        for redirect in range(REDIRECT_LIMIT + 1):
            if discovery:
                if url not in DISCOVER_URLS:
                    raise ImportFailure('Недопустимый источник поиска.')
                parts = urlsplit(url)
            else:
                parts = validate_url(url, media=media)
            lookup = self.resolver.submit(public_addresses, parts.hostname)
            try:
                addresses = lookup.result(timeout=min(5, remaining(deadline)))
            except concurrent.futures.TimeoutError:
                lookup.cancel()
                raise ImportFailure('Сервер не ответил на запрос DNS.') from None
            conn = None
            for address in addresses:
                try:
                    conn = PinnedHTTPSConnection(parts.hostname, address, remaining(deadline))
                    conn.deadline = deadline
                    if isinstance(getattr(deadline, 'cancel', None), Cancel):
                        deadline.cancel.cut(conn)
                    target = parts.path or '/'
                    if parts.query:
                        target += '?' + parts.query
                    conn.request('GET', target, headers={
                        'User-Agent': USER_AGENT, 'Accept-Language': 'zh-CN,zh;q=0.9',
                        'Accept-Encoding': 'identity', 'Accept': '*/*', 'Connection': 'close'})
                    response = conn.getresponse()
                    break
                except (OSError, http.client.HTTPException, UnicodeError):
                    if conn:
                        conn.close()
                    conn = None
            if conn is None:
                raise ImportFailure('Публичный сервер недоступен или TLS-проверка не пройдена.')
            if response.status in REDIRECT_CODES:
                location = response.getheader('Location')
                response.close()
                conn.close()
                if discovery:
                    raise ImportFailure('Публичный источник поиска запросил перенаправление.')
                if not location or redirect == REDIRECT_LIMIT:
                    raise ImportFailure('Слишком много перенаправлений или неверная ссылка.')
                url = urljoin(url, location)
                # Re-check host, URL and all IPs at EVERY redirect, including same-host redirects.
                validate_url(url, media=media)
                continue
            if response.status != 200:
                response.close()
                conn.close()
                raise ImportFailure('Видео недоступно публично. Вход и обход ограничений не поддерживаются.')
            if response.getheader('Content-Encoding', 'identity').lower() not in ('', 'identity'):
                response.close()
                conn.close()
                raise ImportFailure('Сервер вернул неподдерживаемое сжатие.')
            return conn, response
        raise ImportFailure('Слишком много перенаправлений.')

    @staticmethod
    def blocks(conn, response, limit, deadline):
        try:
            try:
                size = int(response.getheader('Content-Length') or 0)
            except ValueError:
                raise ImportFailure('Сервер сообщил некорректный размер файла.') from None
            if size < 0 or size > limit:
                raise ImportFailure('Видео или страница превышает допустимый размер.')
            received = 0
            while True:
                timeout = remaining(deadline)
                # HTTPResponse may own the socket after Connection: close.
                if response.fp and getattr(response.fp, 'raw', None):
                    response.fp.raw._sock.settimeout(timeout)
                block = response.read1(min(64 * 1024, limit - received + 1))
                remaining(deadline)
                if not block:
                    break
                received += len(block)
                if received > limit:
                    raise ImportFailure('Видео или страница превышает допустимый размер.')
                yield block
            if size and received != size:
                raise ImportFailure('Публичный сервер прервал передачу файла.')
        except (OSError, http.client.HTTPException):
            raise ImportFailure('Передача прервана или превышено время ожидания.') from None
        finally:
            response.close()
            conn.close()

    def discovery_page(self, variant, deadline):
        conn, response = self.open(DISCOVER_URLS[variant], False, deadline, discovery=True)
        if response.getheader('Content-Type', '').lower().split(';')[0].strip() != 'text/html':
            response.close()
            conn.close()
            raise ImportFailure('Источник поиска вернул не HTML-страницу.')
        return b''.join(self.blocks(conn, response, DISCOVER_LIMIT, deadline)).decode('utf-8', 'replace')

    def page(self, url, deadline):
        conn, response = self.open(url, False, deadline)
        content_type = response.getheader('Content-Type', '').lower()
        if content_type and not ('text/html' in content_type or 'application/xhtml+xml' in content_type):
            response.close()
            conn.close()
            raise ImportFailure('Ссылка не ведёт на публичную страницу видео.')
        return b''.join(self.blocks(conn, response, HTML_LIMIT, deadline)).decode('utf-8', 'replace')


class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.scripts = []
        self.script = None
        self.in_title = False
        self.title = ''
        self.metadata = []

    def handle_starttag(self, tag, attrs):
        # An attribute without a value comes as None.
        attrs = {key: value or '' for key, value in attrs}
        if tag == 'script':
            self.script = []
        elif tag == 'title':
            self.in_title = True
        elif tag == 'meta':
            name = attrs.get('property', attrs.get('name', '')).lower()
            content = attrs.get('content', '')
            if name in ('og:video', 'og:video:url', 'og:video:secure_url'):
                self.metadata.append({'url': content})
            if name == 'og:title':
                self.title = content

    def handle_data(self, data):
        if self.script is not None:
            self.script.append(data)
        if self.in_title:
            self.title += data

    def handle_endtag(self, tag):
        if tag == 'script' and self.script is not None:
            self.scripts.append(''.join(self.script))
            self.script = None
        elif tag == 'title':
            self.in_title = False


def number(value):
    try:
        result = float(value)
        return result if 0 < result < 1e10 else 0
    except (TypeError, ValueError, OverflowError):
        return 0


def frame_rate(value):
    """Only explicit, bounded metadata; never infer FPS from a URL or label."""
    if isinstance(value, bool):
        return 0
    if isinstance(value, str) and len(value) <= 32 and re.fullmatch(r'\d+(?:\.\d+)?/\d+(?:\.\d+)?', value):
        numerator, denominator = value.split('/')
        value = number(numerator) / number(denominator) if number(denominator) else 0
    result = number(value)
    return result if result <= 240 else 0


def video_resource_manifests(value, json_budget):
    """Restrict a photo's videoResource to explicitly offered codec manifests."""
    if isinstance(value, str):
        size = len(value.encode('utf-8', 'surrogatepass'))
        if size > json_budget:
            return {}, json_budget
        json_budget -= size
        try:
            value = json.loads(value)
        except (ValueError, RecursionError):
            return {}, json_budget
    if not isinstance(value, dict):
        return {}, json_budget
    return {key: manifest for key, manifest in value.items()
            if str(key).lower() in ('h264', 'hevc', 'h265')}, json_budget


def known_quality(url):
    path = urlsplit(url).path.lower()
    if re.search(r'(?:hd15|_hd|1080p)', path):
        return 3
    if '720p' in path:
        return 2
    if '_b_' in path:
        return 1
    return 0


def excluded_media_branch(key):
    name = re.sub(r'[^a-z0-9]', '', str(key).lower())
    return (name.startswith(('recommend', 'related', 'suggested', 'advert', 'sponsor')) or
            bool(re.match(r'^ad(?:[A-Z_]|$)', str(key))) or
            name in ('ad', 'ads', 'adinfo', 'adphoto', 'adphotos', 'adlist', 'adfeed', 'aditems',
                     'commercial', 'commercials', 'promotion', 'promotions'))


def apollo_reference(value, cache):
    """Resolve only Apollo's exact reference shape within the same SSR cache."""
    if (isinstance(value, dict) and value.get('type') == 'id' and
            set(value) <= {'type', 'generated', 'id', 'typename'} and
            isinstance(value.get('id'), str) and isinstance(cache, dict)):
        return cache.get(value['id'])
    return None


def apollo_media_value(value, cache, budget, depth=0, references=frozenset()):
    """Expand rendition references, not a cache-wide search for arbitrary media."""
    budget[0] -= 1
    if budget[0] < 0 or depth > 64:
        raise ImportFailure('Слишком сложная страница видео.')
    target = apollo_reference(value, cache)
    if (isinstance(value, dict) and value.get('type') == 'id' and
            set(value) <= {'type', 'generated', 'id', 'typename'}):
        if target is None:
            return {}
        identity = value['id']
        if identity in references:
            return {}
        return apollo_media_value(target, cache, budget, depth + 1, references | {identity})
    if isinstance(value, dict):
        if value.get('type') == 'json' and set(value) == {'type', 'json'}:
            return apollo_media_value(value['json'], cache, budget, depth + 1, references)
        return {key: apollo_media_value(child, cache, budget, depth + 1, references)
                for key, child in value.items() if not excluded_media_branch(key)}
    if isinstance(value, list):
        return [apollo_media_value(child, cache, budget, depth + 1, references) for child in value]
    return value


def primary_media_scopes(roots, json_budget):
    """Find an unambiguous public photo, without equating numeric IDs to URL tokens."""
    stack = []
    for value in roots:
        cache = value.get('defaultClient') if isinstance(value, dict) else None
        # Normalized records are not independent videos: follow only this query's
        # reachable graph, never scan unrelated cached photos/recommendations.
        stack.append((cache.get('ROOT_QUERY', {}) if isinstance(cache, dict) else value,
                      False, cache))
    resolved = set()
    rendition_budget = [100000]
    scopes = []
    blocked = unread = False
    visited = 0
    while stack:
        item, named_photo, cache = stack.pop()
        target = apollo_reference(item, cache)
        if target is not None:
            reference = (id(cache), item['id'], named_photo)
            if reference in resolved:
                continue
            resolved.add(reference)
            item = target
        visited += 1
        if visited > 100000:
            raise ImportFailure('Слишком сложная страница видео.')
        if isinstance(item, dict):
            fields = {str(key).lower().replace('_', ''): key for key in item}
            has_media = any(field in fields for field in ('mainmvurls', 'manifest', 'videoresource'))
            is_primary = ((named_photo and (has_media or 'photoid' in fields or 'id' in fields)) or
                          (has_media and 'photoid' in fields))
            if is_primary:
                identity = None
                for field in ('photoid', 'id'):
                    value = item.get(fields.get(field))
                    if isinstance(value, (str, int)) and not isinstance(value, bool):
                        identity = (field, str(value))
                        break
                # Only rendition fields and their quality/cleanliness context belong
                # to this scope; unrelated MP4s elsewhere in the photo are not streams.
                allowed = {'mainmvurls', 'manifest', 'videoresource', 'height', 'width', 'videoheight', 'videowidth',
                           'bitrate', 'avgbitrate', 'bandwidth', 'fps', 'framerate', 'avgframerate',
                           'watermark', 'haswatermark', 'iswatermark', 'nowatermark'}
                scopes.append((identity, {
                    key: apollo_media_value(value, cache, rendition_budget) if isinstance(cache, dict) else value
                    for key, value in item.items() if str(key).lower().replace('_', '') in allowed}))
            for key, value in item.items():
                if excluded_media_branch(key):
                    blocked = True
                    continue
                name = str(key).lower().replace('_', '')
                # A manifest cannot establish another photo identity. Its encoded
                # JSON is decoded later by the bounded rendition extractor.
                if is_primary and name in ('manifest', 'mainmvurls', 'videoresource'):
                    continue
                stack.append((value, name in ('photo', 'mainphoto', 'currentphoto', 'photodetail'), cache))
        elif isinstance(item, list):
            stack.extend((value, named_photo, cache) for value in item)
        elif isinstance(item, str) and item.lstrip().startswith(('{', '[')):
            # Text that was cut in the middle of an emoji has no bytes in plain UTF-8.
            size = len(item.encode('utf-8', 'surrogatepass'))
            if size <= json_budget:
                json_budget -= size
                try:
                    stack.append((json.loads(item), named_photo, cache))
                except (ValueError, RecursionError):
                    pass
            else:
                unread = unread or '.mp4' in item
    if unread and not scopes:
        raise ImportFailure('Слишком сложная страница видео.')
    if len(scopes) > 1:
        identities = [identity for identity, _ in scopes]
        if any(identity is None for identity in identities) or len(set(identities)) != 1:
            raise ImportFailure('На странице несколько видео; исходное видео не удалось определить безопасно.')
    return ([scope for _, scope in scopes] if scopes else roots), bool(scopes), blocked, json_budget


def parse_page(source):
    """Extract JSON/SSR and metadata, never evaluate JavaScript or fabricate stream URLs."""
    parser = PageParser()
    parser.feed(source)
    decoder = json.JSONDecoder()
    roots = list(parser.metadata)
    json_budget = JSON_PARSE_BUDGET
    unread = False
    for script in parser.scripts:
        if len(script.encode('utf-8')) > json_budget:
            unread = unread or '.mp4' in script
            continue
        # JSON scripts and assignments such as window.__APOLLO_STATE__ = {...}.
        # raw_decode is only attempted at top-level container starts, not every nested brace.
        position = 0
        attempts = 0
        while position < len(script) and attempts < 128:
            match = re.search(r'[\[{]', script[position:])
            if not match:
                break
            start = position + match.start()
            attempts += 1
            try:
                value, end = decoder.raw_decode(script, start)
                roots.append(value)
                json_budget -= len(script[start:end].encode('utf-8'))
                position = end
            except (ValueError, RecursionError):
                position = start + 1
    roots, primary_scope, blocked_branches, json_budget = primary_media_scopes(roots, json_budget)
    # The requested video may be in the part that was left unread. Any other one of the page would be foreign.
    if unread and not primary_scope:
        raise ImportFailure('Слишком сложная страница видео.')
    candidates = {}
    visited = 0
    stack = [(root, {}) for root in roots]
    while stack:
        item, context = stack.pop()
        visited += 1
        if visited > 100000:
            raise ImportFailure('Слишком сложная страница видео.')
        if isinstance(item, dict):
            lower = {str(k).lower(): v for k, v in item.items()}
            local = dict(context)
            # Prefer an explicitly offered non-watermarked rendition, but never claim
            # pixel-level verification. Do not infer this from download/play URL names.
            for flag in ('watermark', 'haswatermark', 'iswatermark'):
                if type(lower.get(flag)) is bool:
                    local['clean'] = -1 if lower[flag] else 1
            if lower.get('nowatermark') is True:
                local['clean'] = 1
            for target, keys in (
                ('height', ('height', 'videoheight', 'video_height')),
                ('width', ('width', 'videowidth', 'video_width')),
                ('bitrate', ('bitrate', 'avgbitrate', 'bit_rate', 'bandwidth')),
            ):
                for key in keys:
                    val = number(lower.get(key))
                    if val:
                        local[target] = val
                        break
            for key in ('fps', 'framerate', 'frame_rate', 'avgframerate', 'avg_frame_rate'):
                fps = frame_rate(lower.get(key))
                if fps:
                    local['fps'] = fps
                    break
            # Do not borrow a sibling representation's dimensions, FPS or bitrate.
            for key, val in item.items():
                if excluded_media_branch(key):
                    continue
                child = dict(local)
                field = str(key).lower().replace('_', '')
                if field == 'videoresource':
                    val, json_budget = video_resource_manifests(val, json_budget)
                if field in ('nowatermarkurl', 'nowatermarkplayurl', 'playurlwithoutwatermark', 'unwatermarkedurl'):
                    child['clean'] = 1
                elif field in ('watermarkurl', 'watermarkedurl'):
                    child['clean'] = -1
                if isinstance(val, list) and field not in ('backupurl', 'backupurls'):
                    child = {'clean': child.get('clean', 0)}
                stack.append((val, child))
        elif isinstance(item, list):
            stack.extend((value, context) for value in item)
        elif isinstance(item, str):
            value = html.unescape(item)
            if value.lstrip().startswith(('{', '[')) and len(value.encode('utf-8', 'surrogatepass')) <= json_budget:
                json_budget -= len(value.encode('utf-8', 'surrogatepass'))
                try:
                    stack.append((json.loads(value), context))
                except (ValueError, RecursionError):
                    pass
            if not value.startswith('https://'):
                continue
            try:
                parts = validate_url(value, media=True)
            except ImportFailure:
                continue
            if not parts.path.lower().endswith('.mp4'):
                continue
            entry = {'url': value, 'height': context.get('height', 0),
                     'width': context.get('width', 0), 'fps': context.get('fps', 0),
                     'bitrate': context.get('bitrate', 0)}
            # An explicitly clean rendition must not displace a higher-quality public stream.
            entry['rank'] = (entry['height'], entry['width'], entry['fps'], entry['bitrate'],
                             known_quality(value), context.get('clean', 0))
            if value not in candidates or entry['rank'] > candidates[value]['rank']:
                candidates[value] = entry
                if len(candidates) > 1024:
                    raise ImportFailure('Страница предлагает слишком много потоков.')
    # Some SSR templates expose escaped URL string literals without a JSON object.
    # Decode JSON string escapes, rather than guessing by URL rewriting.
    fallback_source = '' if primary_scope or blocked_branches else source
    for match in re.finditer(r'"(https:(?:[^"\\]|\\.){1,8192})"', fallback_source):
        try:
            value = json.loads('"' + match.group(1) + '"')
            parts = validate_url(html.unescape(value), media=True)
            if parts.path.lower().endswith('.mp4'):
                value = html.unescape(value)
                candidates.setdefault(value, {'url': value, 'height': 0, 'width': 0, 'fps': 0, 'bitrate': 0,
                                              'rank': (0, 0, 0, 0, known_quality(value), 0)})
                if len(candidates) > 1024:
                    break
        except (ValueError, ImportFailure):
            continue
    if not candidates:
        raise ImportFailure('Публичный MP4 не найден. Видео удалено, ограничено или требует входа/капчи.')
    title = re.sub(r'[\x00-\x1f\x7f]', '', html.unescape(parser.title)).strip()[:200]
    return title or 'Видео Kuaishou', sorted(candidates.values(), key=lambda item: item['rank'], reverse=True)


def mp4_header(block):
    """Require an ISO BMFF ftyp box at the start; reject HTML and invalid box sizes."""
    if len(block) < 16 or block[4:8] != b'ftyp':
        return False
    size = struct.unpack('>I', block[:4])[0]
    return 16 <= size <= 4096 and block[8:12] in (
        b'isom', b'iso2', b'iso4', b'iso5', b'iso6', b'mp41', b'mp42', b'avc1', b'M4V ', b'dash')


class Store:
    def __init__(self, data_dir, network=None, clock=time.time):
        self.cache = CacheDirectory(data_dir)
        self.root = self.cache.root
        self.network = network if network is not None else Network()
        self.clock = clock
        self.lock = threading.RLock()
        self.jobs = {}
        self.queue = queue.Queue()  # submit() bounds the waiting jobs; cancelled ones do not count.
        self.active = None
        self.stopped = threading.Event()
        self.salt = secrets.token_bytes(32)
        self.admissions = []
        self.worker = threading.Thread(target=self._run, daemon=True, name='import-worker')
        self.worker.start()

    def _prune(self):
        now = self.clock()
        for key, job in list(self.jobs.items()):
            if job['_expires'] <= now and key != self.active:
                self._unlink(job)
                del self.jobs[key]
        self.admissions = [(stamp, iphash) for stamp, iphash in self.admissions if stamp > now - 86400]

    def _unlink(self, job):
        # Close readers too: unlinked-but-open files must not escape the disk budget.
        for reader in job.get('_readers', set()):
            reader.close()
        job.get('_readers', set()).clear()
        # Both paths are generated by this service, never from request data or upstream titles.
        for suffix in ('.mp4', '.part'):
            try:
                (self.root / (job['id'] + suffix)).unlink(missing_ok=True)
            except OSError:
                pass  # A reader on Windows may temporarily hold a deleted file; close() retries.

    @staticmethod
    def public(job):
        return {key: value for key, value in job.items() if not key.startswith('_')}

    def submit(self, text, ip):
        url = parse_share_text(text)
        with self.lock:
            self._prune()
            now = self.clock()
            digest = hashlib.sha256(self.salt + ip.encode()).digest()
            if len(self.admissions) >= 24:
                raise AdmissionFailure('Дневной лимит импорта исчерпан. Попробуйте завтра.')
            if sum(stamp > now - 3600 and hashed == digest for stamp, hashed in self.admissions) >= 12:
                raise AdmissionFailure('Лимит: 12 импортов в час. Попробуйте позже.')
            # Reservations include a possible full 250 MiB for every pending job.
            reserved = sum(job.get('bytes', 0) if job['state'] == 'ready' else
                           MEDIA_LIMIT if job['state'] in ('queued', 'resolving', 'downloading') else 0
                           for job in self.jobs.values())
            if reserved + MEDIA_LIMIT > CACHE_LIMIT:
                raise AdmissionFailure('Кэш занят. Удалите предыдущий импорт или подождите.', 503)
            if sum(job['state'] == 'queued' and key != self.active for key, job in self.jobs.items()) >= 2:
                raise AdmissionFailure('Очередь заполнена. Попробуйте позже.', 503)
            # The jobs ahead have not written their files yet, or only a part of them.
            ahead = sum(MEDIA_LIMIT - job.get('bytes', 0) for job in self.jobs.values()
                        if job['state'] in ('queued', 'resolving', 'downloading'))
            if shutil.disk_usage(self.root).free < ahead + MEDIA_LIMIT + 64 * 1024 * 1024:
                raise AdmissionFailure('Недостаточно места для безопасного импорта.', 503)
            job_id = secrets.token_hex(24)
            job = {'id': job_id, 'state': 'queued', 'progress': 0,
                   'message': 'Ожидание импорта', 'expiresAt': int((now + TTL) * 1000),
                   'watermark': 'unverified-source', '_url': url, '_expires': now + TTL,
                   '_cancel': Cancel()}
            self.jobs[job_id] = job
            self.admissions.append((now, digest))
            self.queue.put_nowait(job_id)
            return self.public(job)

    def get(self, job_id):
        with self.lock:
            self._prune()
            job = self.jobs.get(job_id)
            return self.public(job) if job else None

    def delete(self, job_id):
        with self.lock:
            self._prune()
            job = self.jobs.pop(job_id, None)
            if not job:
                return False
            job['_cancel'].set()
            self._unlink(job)
            return True

    def open_file(self, job_id):
        with self.lock:
            self._prune()
            job = self.jobs.get(job_id)
            if not job or job['state'] != 'ready':
                return None
            readers = job.setdefault('_readers', set())
            readers.difference_update(reader for reader in tuple(readers) if reader.closed)
            # The opaque token is not an unlimited bandwidth capability. Count starts,
            # including aborted transfers, atomically across ALL clients/IPs.
            if readers or job.get('_file_starts', 0) >= 2:
                return None
            job['_file_starts'] = job.get('_file_starts', 0) + 1
            try:
                file = (self.root / (job_id + '.mp4')).open('rb')
                readers.add(file)
                return file, self.public(job)
            except OSError:
                return None

    def release_file(self, job_id, file):
        file.close()
        with self.lock:
            job = self.jobs.get(job_id)
            if job:
                job.get('_readers', set()).discard(file)

    def _update(self, job, **fields):
        with self.lock:
            if job['_cancel'].is_set() or self.stopped.is_set():
                raise ImportFailure('Импорт отменён.')
            job.update(fields)

    def _download(self, job, stream, deadline):
        conn, response = self.network.open(stream['url'], True, deadline)
        content_type = response.getheader('Content-Type', '').split(';')[0].strip().lower()
        if content_type not in ('video/mp4', 'application/octet-stream', 'binary/octet-stream', ''):
            response.close()
            conn.close()
            raise ImportFailure('Публичный сервер вернул не MP4.')
        try:
            size = int(response.getheader('Content-Length') or 0)
        except ValueError:
            response.close()
            conn.close()
            raise ImportFailure('Некорректный размер видео.') from None
        received = 0
        prefix = bytearray()
        path = self.root / (job['id'] + '.part')
        blocks = self.network.blocks(conn, response, MEDIA_LIMIT, deadline)
        try:
            with path.open('wb') as output:
                for block in blocks:
                    self._update(job)
                    if len(prefix) < 16:
                        prefix.extend(block[:16 - len(prefix)])
                        if len(prefix) == 16 and not mp4_header(prefix):
                            raise ImportFailure('Сервер вернул неверный MP4 (возможно страницу ограничения).')
                    output.write(block)
                    received += len(block)
                    self._update(job, bytes=received, progress=min(.98, .1 + .88 * received / (size or MEDIA_LIMIT)))
            if not mp4_header(prefix) or received < struct.unpack('>I', prefix[:4])[0]:
                raise ImportFailure('Пустой или некорректный MP4.')
            return path, received
        finally:
            blocks.close()
            response.close()
            conn.close()

    def _process(self, job):
        deadline = Deadline(time.monotonic() + WALL_TIME)
        deadline.cancel = job['_cancel']
        self._update(job, state='resolving', progress=.02, message='Поиск публичного видео')
        title, streams = parse_page(self.network.page(job['_url'], deadline))
        deadline = Deadline(time.monotonic() + MEDIA_FETCH_TIME)
        deadline.cancel = job['_cancel']
        self._update(job, state='downloading', progress=.1, message='Загрузка лучшего доступного потока', title=title)
        failure = None
        # A failed top rendition can fall back to another actual offered source; never mutate a URL.
        for stream in streams[:8]:
            try:
                path, received = self._download(job, stream, deadline)
                with self.lock:
                    self._update(job)
                    path.replace(self.root / (job['id'] + '.mp4'))
                    expiry = self.clock() + TTL
                    quality = (f"{int(stream['height'])}p" if stream['height'] else
                               'HD (по источнику)' if known_quality(stream['url']) >= 3 else 'По источнику')
                    self._update(job, state='ready', progress=1, message='Видео готово; водяной знак не проверен',
                                 bytes=received, fileName='kuaishou-' + job['id'][:12] + '.mp4',
                                 quality=quality, expiresAt=int(expiry * 1000), _expires=expiry)
                return
            except ImportFailure as exc:
                failure = exc
                with self.lock:
                    self._unlink(job)
                    job.pop('bytes', None)  # The next stream needs the whole room again.
                if job['_cancel'].is_set() or self.stopped.is_set():
                    raise
                remaining(deadline)
        raise failure or ImportFailure('Публичный MP4 недоступен.')

    def _run(self):
        while not self.stopped.is_set():
            try:
                job_id = self.queue.get(timeout=1)
            except queue.Empty:
                with self.lock:
                    self._prune()
                continue
            with self.lock:
                self._prune()
                job = self.jobs.get(job_id)
                self.active = job_id
            try:
                if job:
                    self._process(job)
            except Exception as exc:
                if job:
                    with self.lock:
                        self._unlink(job)
                        if not job['_cancel'].is_set():
                            message = str(exc) if isinstance(exc, ImportFailure) else 'Не удалось импортировать публичное видео.'
                            # The page needs time to read the reason, however long the import took.
                            expiry = self.clock() + TTL
                            job.update(state='error', progress=0, message=message, error=message,
                                       expiresAt=int(expiry * 1000), _expires=expiry)
                            job.pop('bytes', None)
            finally:
                with self.lock:
                    if job:
                        job.pop('_url', None)
                        if job['_cancel'].is_set():
                            self._unlink(job)
                    self.active = None
                self.queue.task_done()

    def close(self):
        self.stopped.set()
        with self.lock:
            for job in self.jobs.values():
                job['_cancel'].set()
                self._unlink(job)
        self.worker.join(timeout=14)
        self.network.close()
        if self.worker.is_alive():
            # A bounded in-flight socket may still unwind. Never remove unrelated parent files.
            threading.Thread(target=self._finish_close, daemon=True).start()
        else:
            self.cache.close()

    def _finish_close(self):
        self.worker.join()
        self.cache.close()


class Server(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address, store):
        if address[0] != '127.0.0.1':
            raise ValueError('The service must bind to 127.0.0.1 only')
        self.store = store
        self.discovery = Discovery()
        self.slots = threading.BoundedSemaphore(8)
        super().__init__(address, Handler)

    def process_request(self, request, client_address):
        if not self.slots.acquire(blocking=False):
            request.close()
            return
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()

    def handle_error(self, request, client_address):
        # Fixed event only: no IPs, URLs, titles, request headers or tracebacks.
        print('{"event":"media_request_failed"}', flush=True)


class Handler(BaseHTTPRequestHandler):
    server_version = 'KuaishouPublic/1'
    sys_version = ''

    def setup(self):
        super().setup()
        self.connection.settimeout(12)

    def log_message(self, format, *args):
        pass

    def _origin(self):
        origin = self.headers.get('Origin')
        return not origin or origin in ORIGINS

    def _headers(self, status, content_type='application/json; charset=utf-8', length=0):
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(length))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Vary', 'Origin')
        origin = self.headers.get('Origin')
        if origin in ORIGINS:
            self.send_header('Access-Control-Allow-Origin', origin)
            self.send_header('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length')
        self.end_headers()

    def _json(self, status, value):
        data = json.dumps(value, ensure_ascii=False).encode('utf-8')
        self._headers(status, length=len(data))
        self.wfile.write(data)

    def _guard(self):
        # Host protection also prevents DNS-rebinding browser access to the loopback service.
        host = self.headers.get('Host', '')
        allowed_hosts = {'127.0.0.1:' + str(self.server.server_port),
                         'localhost:' + str(self.server.server_port)}
        if host not in allowed_hosts or not self._origin():
            self._json(403, {'error': 'Источник запроса не разрешён.'})
            return False
        return True

    def _job_route(self):
        match = re.fullmatch(r'/v1/jobs/([a-f0-9]{48})(/file)?', self.path)
        return match.groups() if match else (None, None)

    def do_OPTIONS(self):
        if not self._guard():
            return
        if self.headers.get('Access-Control-Request-Method', '') not in ('GET', 'POST', 'DELETE'):
            self._json(403, {'error': 'Метод не разрешён.'})
            return
        requested = self.headers.get('Access-Control-Request-Headers', '')
        if any(header.strip().lower() != 'content-type' for header in requested.split(',') if header.strip()):
            self._json(403, {'error': 'Заголовок не разрешён.'})
            return
        self.send_response(204)
        origin = self.headers.get('Origin')
        if origin in ORIGINS:
            self.send_header('Access-Control-Allow-Origin', origin)
        self.send_header('Vary', 'Origin')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Max-Age', '600')
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_POST(self):
        if not self._guard():
            return
        if self.path != '/v1/import':
            self._json(404, {'error': 'Не найдено.'})
            return
        if (self.headers.get('Content-Type', '').split(';')[0].strip().lower() != 'application/json' or
                self.headers.get('Transfer-Encoding')):
            self._json(415, {'error': 'Нужен JSON без потокового кодирования.'})
            return
        try:
            raw_length = self.headers.get_all('Content-Length', [])
            if len(raw_length) != 1:
                raise ValueError()
            length = int(raw_length[0])
            if not 0 < length <= 8192:
                self._json(413, {'error': 'Запрос слишком большой.'})
                return
            data = self.rfile.read(length)
            if len(data) != length:
                raise ValueError()
            payload = json.loads(data)
            if not isinstance(payload, dict) or set(payload) != {'url'}:
                raise ValueError()
            # Trust only the socket peer, NEVER spoofable X-Forwarded-For / X-Real-IP.
            job = self.server.store.submit(payload['url'], self.client_address[0])
            self._json(202, job)
        except AdmissionFailure as exc:
            self._json(exc.status, {'error': str(exc)})
        except ImportFailure as exc:
            self._json(400, {'error': str(exc)})
        except (ValueError, UnicodeError, RecursionError):
            self._json(400, {'error': 'Некорректный JSON-запрос.'})

    def do_GET(self):
        if not self._guard():
            return
        if self.path.partition('?')[0] == '/api/kuaishou/discover':
            feed = re.fullmatch(r'/api/kuaishou/discover\?feed=1(?:&since=([0-9]{1,16}))?', self.path)
            if feed:
                self._json(200, self.server.discovery.snapshot(int(feed[1] or '0')))
                return
            variant = re.fullmatch(r'/api/kuaishou/discover(?:\?variant=([0-7]))?', self.path)
            if not variant:
                self._json(400, {'error': 'Параметр variant должен быть целым от 0 до 7.'})
                return
            try:
                items = self.server.discovery.get(int(variant[1] or '0'), self.server.store.network)
                self._json(200, {'items': items})
            except AdmissionFailure as exc:
                self._json(exc.status, {'error': str(exc)})
            except ImportFailure as exc:
                self._json(502, {'error': str(exc)})
            return
        if self.path == '/health':
            self._json(200, {'ok': True})
            return
        job_id, file_route = self._job_route()
        if job_id and file_route:
            opened = self.server.store.open_file(job_id)
            if not opened:
                self._json(404, {'error': 'Файл не готов, уже скачивается, истёк или лимит скачиваний исчерпан.'})
                return
            file, job = opened
            started = time.monotonic()
            sent = 0
            try:
                self.send_response(200)
                self.send_header('Content-Type', 'video/mp4')
                self.send_header('Content-Length', str(job['bytes']))
                self.send_header('Content-Disposition', 'attachment; filename="' + job['fileName'] + '"')
                self.send_header('Cache-Control', 'no-store')
                self.send_header('X-Content-Type-Options', 'nosniff')
                self.send_header('Referrer-Policy', 'no-referrer')
                self.send_header('Vary', 'Origin')
                origin = self.headers.get('Origin')
                if origin in ORIGINS:
                    self.send_header('Access-Control-Allow-Origin', origin)
                    self.send_header('Access-Control-Expose-Headers', 'Content-Disposition, Content-Length')
                self.end_headers()
                deadline = time.monotonic() + FILE_TRANSFER_TIME
                while True:
                    self.connection.settimeout(remaining(deadline))
                    block = file.read(64 * 1024)
                    if not block:
                        break
                    self.wfile.write(block)
                    sent += len(block)
                if sent != job['bytes']:
                    raise ImportFailure('Неполная передача файла.')
            except (OSError, ValueError, ImportFailure) as exc:
                print(json.dumps({'event': 'media_transfer_incomplete', 'kind': type(exc).__name__,
                                  'bytes_sent': sent, 'expected_bytes': job['bytes'],
                                  'seconds': round(time.monotonic() - started, 2)}), flush=True)
            finally:
                self.server.store.release_file(job_id, file)
            return
        job = self.server.store.get(job_id) if job_id else None
        self._json(200, job) if job else self._json(404, {'error': 'Задание не найдено или истекло.'})

    def do_DELETE(self):
        if not self._guard():
            return
        job_id, file_route = self._job_route()
        if job_id and not file_route and self.server.store.delete(job_id):
            self._headers(204)
        else:
            self._json(404, {'error': 'Задание не найдено или истекло.'})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--bind', default='127.0.0.1', choices=['127.0.0.1'])
    parser.add_argument('--port', type=int, default=8791)
    parser.add_argument('--data-dir', default=os.environ.get('HITORI_MEDIA_DATA', './data'))
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error('port must be 1..65535')
    def terminate(_signum, _frame):
        raise KeyboardInterrupt()
    signal.signal(signal.SIGTERM, terminate)
    store = Store(args.data_dir)
    try:
        with Server((args.bind, args.port), store) as server:
            stop = threading.Event()
            collector = threading.Thread(target=server.discovery.collect, args=(store.network, stop),
                                         daemon=True, name='discovery')
            collector.start()
            try:
                server.serve_forever(poll_interval=.5)
            finally:
                stop.set()
                collector.join(timeout=1)
    except KeyboardInterrupt:
        pass
    finally:
        store.close()


if __name__ == '__main__':
    main()
