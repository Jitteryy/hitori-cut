"""Offline safety, parser, lifecycle and loopback HTTP contract tests."""
import io
import http.client
import json
from pathlib import Path
import socket
import struct
import tempfile
import threading
import time
import unittest
from unittest.mock import Mock, patch

import kuaishou_service as s

URL = 'https://www.kuaishou.com/short-video/example123'
MP4 = struct.pack('>I', 24) + b'ftypisom' + b'\0\0\0\0isomiso2' + b'\0' * 1024
PAGE = '<title>Public video</title><script>window.state=' + json.dumps({
    'photo': {'manifest': {'representation': [
        {'url': 'https://v1.kwaicdn.com/source_b_one.mp4?a=1', 'height': 480, 'avgBitrate': 900},
        {'url': 'https://v1.kwaicdn.com/source_hd15_one.mp4?a=2', 'height': 720, 'avgBitrate': 2000},
    ]}}}) + ';</script>'


class Response:
    def __init__(self, body=b'', status=200, headers=None):
        self.body = io.BytesIO(body)
        self.status = status
        self.headers = headers or {}
        self.closed = False
        self.fp = None

    def getheader(self, name, default=None):
        return self.headers.get(name, default)

    def read1(self, size):
        return self.body.read(size)

    def close(self):
        self.closed = True


class FakeNetwork:
    def __init__(self, page=PAGE, media=MP4, headers=None):
        self.html = page
        self.media = media
        self.headers = headers or {'Content-Type': 'video/mp4', 'Content-Length': str(len(media))}
        self.urls = []
        self.closed = False

    def page(self, url, deadline):
        return self.html

    def open(self, url, media, deadline):
        self.urls.append(url)
        return Mock(), Response(self.media, headers=self.headers)

    blocks = staticmethod(s.Network.blocks)

    def close(self):
        self.closed = True


class SafetyTests(unittest.TestCase):
    def test_supported_share_text(self):
        for url in (URL, 'https://www.kuaishou.com/f/token', 'https://v.kuaishou.com/abc_123/',
                    'https://m.gifshow.com/fw/photo/token',
                    'https://v.m.chenzhongtech.com/fw/long-video/token?shareToken=public-token'):
            self.assertEqual(s.parse_share_text('分享文字 ' + url + '。'), url)
        for value in (URL + ' ' + URL, URL + ' https://example.org/a', '', 3, URL + '#frag',
                      'https://m.gifshow.com/login'):
            with self.subTest(value=value), self.assertRaises(s.ImportFailure):
                s.parse_share_text(value)

    def test_ssrf_url_rejections(self):
        bad = [
            'file:///etc/passwd', 'http://www.kuaishou.com/f/id',
            'https://www.kuaishou.com:443/f/id', 'https://user:pass@www.kuaishou.com/f/id',
            'https://www.kuaishou.com/f/id#fragment', 'https://www.kuaishou.com.evil.test/f/id',
            'https://evilkwai.net/a.mp4', 'https://127.0.0.1/a.mp4', 'https://[::1]/a.mp4',
            'https://evil.test/a.mp4', 'https://v1.kwaicdn.com\\@127.0.0.1/a.mp4',
            'https://v1.kwaicdn.com/a.mp4\r\nX:1', 'https://www.kuaishou.com./f/id',
        ]
        for url in bad:
            with self.subTest(url=url), self.assertRaises(s.ImportFailure):
                s.validate_url(url, media=True)
        for url in ('https://v1.kwaicdn.com/a.mp4', 'https://a.ksc1.yximgs.com/upic/a.mp4',
                    'https://m.gifshow.com/fw/photo/id'):
            self.assertTrue(s.validate_url(url, media=True))

    def test_share_redirect_path_policy(self):
        self.assertTrue(s.validate_url('https://m.gifshow.com/fw/photo/abc'))
        with self.assertRaises(s.ImportFailure):
            s.validate_url('https://www.kuaishou.com/login')

    def test_delegated_mobile_share_host_accepts_only_public_video_paths(self):
        target = 'https://v.m.chenzhongtech.com/fw/photo/example123?shareToken=public-token'
        self.assertEqual(s.validate_url(target).hostname, 'v.m.chenzhongtech.com')
        self.assertEqual(s.parse_share_text(target), target)
        for url in ('https://v.m.chenzhongtech.com/login',
                    'https://v.m.chenzhongtech.com/fw/photo/',
                    'https://v.m.chenzhongtech.com.evil.test/fw/photo/example123',
                    'https://other.chenzhongtech.com/fw/photo/example123',
                    'https://v.m.chenzhongtech.com:443/fw/photo/example123',
                    'http://v.m.chenzhongtech.com/fw/photo/example123'):
            with self.subTest(url=url), self.assertRaises(s.ImportFailure):
                s.validate_url(url)
        # Adding a share-page target must not authorize it as an arbitrary media CDN.
        with self.assertRaises(s.ImportFailure):
            s.validate_url('https://v.m.chenzhongtech.com/video.mp4', media=True)

    def test_short_share_to_delegated_mobile_page_revalidates_and_pins(self):
        n = s.Network()
        first, second = Mock(), Mock()
        first.getresponse.return_value = Response(status=302, headers={
            'Location': 'https://v.m.chenzhongtech.com/fw/photo/example123?shareToken=public-token'})
        second.getresponse.return_value = Response(PAGE.encode(), headers={'Content-Type': 'text/html'})
        try:
            with patch.object(s, 'public_addresses', return_value=['8.8.8.8']) as dns, \
                    patch.object(s, 'PinnedHTTPSConnection', side_effect=[first, second]) as connect:
                page = n.page('https://v.kuaishou.com/share-token', time.monotonic() + 10)
                self.assertEqual([call.args[0] for call in dns.call_args_list],
                                 ['v.kuaishou.com', 'v.m.chenzhongtech.com'])
                self.assertEqual([call.args[:2] for call in connect.call_args_list],
                                 [('v.kuaishou.com', '8.8.8.8'), ('v.m.chenzhongtech.com', '8.8.8.8')])
                self.assertEqual(s.parse_page(page)[1][0]['height'], 720)
                self.assertNotIn('Cookie', second.request.call_args.kwargs['headers'])
        finally:
            n.close()

    def test_mobile_share_redirect_cannot_reach_private_addresses(self):
        n = s.Network()
        connection = Mock()
        connection.getresponse.return_value = Response(status=302, headers={
            'Location': 'https://v.m.chenzhongtech.com/fw/photo/example123'})
        try:
            with patch.object(s, 'public_addresses', side_effect=[['8.8.8.8'], s.ImportFailure('private')]) as dns, \
                    patch.object(s, 'PinnedHTTPSConnection', return_value=connection) as connect:
                with self.assertRaises(s.ImportFailure):
                    n.open('https://v.kuaishou.com/share-token', False, time.monotonic() + 10)
                self.assertEqual(dns.call_count, 2)
                self.assertEqual(connect.call_count, 1)
        finally:
            n.close()

    def test_long_video_paths_and_wrapped_share_messages(self):
        for host in ('v.m.chenzhongtech.com', 'm.gifshow.com'):
            target = f'https://{host}/fw/long-video/public-video?shareToken=public-token'
            self.assertEqual(s.parse_share_text('分享【' + target + '】 视频描述'), target)
            self.assertEqual(s.validate_url(target).path, '/fw/long-video/public-video')
            if host == 'v.m.chenzhongtech.com':
                with self.assertRaises(s.ImportFailure):
                    s.validate_url(target, media=True)
            for path in ('/fw/long-video/', '/fw/long-video/id/extra', '/fw/live/id', '/login'):
                with self.subTest(host=host, path=path), self.assertRaises(s.ImportFailure):
                    s.validate_url('https://' + host + path)
        self.assertEqual(s.parse_share_text('https://v.kuaishou.com/LongClip 中文描述 "游戏" This work has been played in Kwai and open 【Kwai】to view!'),
                         'https://v.kuaishou.com/LongClip')

    def test_long_video_redirect_revalidates_pins_and_extracts_primary(self):
        n = s.Network()
        first, second = Mock(), Mock()
        first.getresponse.return_value = Response(status=302, headers={
            'Location': 'https://v.m.chenzhongtech.com/fw/long-video/public-video?shareToken=public-token'})
        second.getresponse.return_value = Response(PAGE.encode(), headers={'Content-Type': 'text/html'})
        try:
            with patch.object(s, 'public_addresses', return_value=['8.8.8.8']) as dns, \
                    patch.object(s, 'PinnedHTTPSConnection', side_effect=[first, second]) as connect:
                page = n.page('https://v.kuaishou.com/LongClip', time.monotonic() + 10)
                self.assertEqual([call.args[0] for call in dns.call_args_list],
                                 ['v.kuaishou.com', 'v.m.chenzhongtech.com'])
                self.assertEqual(connect.call_args_list[1].args[:2], ('v.m.chenzhongtech.com', '8.8.8.8'))
                self.assertEqual(second.request.call_args.args[1], '/fw/long-video/public-video?shareToken=public-token')
                self.assertEqual(s.parse_page(page)[1][0]['height'], 720)
                self.assertNotIn('Cookie', second.request.call_args.kwargs['headers'])
        finally:
            n.close()

    def test_long_video_redirect_rejects_private_dns(self):
        n = s.Network()
        connection = Mock()
        connection.getresponse.return_value = Response(status=302, headers={
            'Location': 'https://v.m.chenzhongtech.com/fw/long-video/public-video'})
        try:
            with patch.object(s, 'public_addresses', side_effect=[['8.8.8.8'], s.ImportFailure('private')]), \
                    patch.object(s, 'PinnedHTTPSConnection', return_value=connection) as connect:
                with self.assertRaises(s.ImportFailure):
                    n.open('https://v.kuaishou.com/LongClip', False, time.monotonic() + 10)
                self.assertEqual(connect.call_count, 1)
        finally:
            n.close()

    def test_private_and_mixed_dns_rejected(self):
        for address in ('127.0.0.1', '10.2.3.4', '192.168.1.2', '169.254.169.254', '0.0.0.0',
                        '100.64.0.1', '224.0.0.1', '192.0.0.8', '192.88.99.1', '::1', 'fc00::1', 'fe80::1', '::ffff:8.8.8.8',
                        '2002:0808:0808::1', '2001:db8::1'):
            info = [(socket.AF_INET, socket.SOCK_STREAM, 6, '', ('8.8.8.8', 443)),
                    (socket.AF_INET, socket.SOCK_STREAM, 6, '', (address, 443))]
            with self.subTest(address=address), patch.object(s.socket, 'getaddrinfo', return_value=info):
                with self.assertRaises(s.ImportFailure):
                    s.public_addresses('v1.kwaicdn.com')
        with patch.object(s.socket, 'getaddrinfo', return_value=[
                (socket.AF_INET, socket.SOCK_STREAM, 6, '', ('8.8.8.8', 443))]):
            self.assertEqual(s.public_addresses('v1.kwaicdn.com'), ['8.8.8.8'])

    def test_connection_pins_ip_and_tls_sni(self):
        context = Mock()
        with patch.object(s.ssl, 'create_default_context', return_value=context), \
                patch.object(s.socket, 'create_connection') as create:
            conn = s.PinnedHTTPSConnection('v1.kwaicdn.com', '8.8.8.8', 3)
            conn.connect()
            create.assert_called_once_with(('8.8.8.8', 443), 3)
            context.wrap_socket.assert_called_once_with(create.return_value, server_hostname='v1.kwaicdn.com',
                                                       do_handshake_on_connect=False)
            context.wrap_socket.return_value.do_handshake.assert_called_once()
            watchdog = conn._watchdog
            conn.close()
            self.assertTrue(watchdog.finished.is_set())

    def test_absolute_watchdog_interrupts_trickled_headers_and_chunk_framing(self):
        class Transport:
            def __init__(self, sock):
                self.sock = sock
                self.shutdown_called = threading.Event()

            def do_handshake(self):
                pass

            def shutdown(self, how):
                self.shutdown_called.set()
                self.sock.shutdown(how)

            def __getattr__(self, name):
                return getattr(self.sock, name)

        for phase in ('headers', 'chunk-framing'):
            with self.subTest(phase=phase):
                client, upstream = socket.socketpair()
                client.settimeout(.25)
                transport = Transport(client)
                stop = threading.Event()
                prefix = (b'HTTP/1.1 200 OK\r\nX-Trickle: ' if phase == 'headers' else
                          b'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\nConnection: close\r\n\r\n')
                def trickle():
                    try:
                        upstream.sendall(prefix)
                        # Continuous progress defeats a .25s socket timeout, but
                        # must NOT extend the absolute .25s import deadline.
                        for _ in range(200):
                            if stop.wait(.01):
                                break
                            upstream.sendall(b'1')
                    except OSError:
                        pass
                    finally:
                        upstream.close()
                writer = threading.Thread(target=trickle, daemon=True)
                writer.start()
                context = Mock()
                context.wrap_socket.return_value = transport
                conn = None
                response = None
                started = time.monotonic()
                try:
                    with patch.object(s.ssl, 'create_default_context', return_value=context), \
                            patch.object(s.socket, 'create_connection', return_value=client):
                        conn = s.PinnedHTTPSConnection('v1.kwaicdn.com', '8.8.8.8', .25)
                        conn.deadline = started + .25
                        conn.request('GET', '/', headers={'Connection': 'close'})
                        if phase == 'headers':
                            with self.assertRaises((OSError, http.client.HTTPException, s.ImportFailure)):
                                conn.getresponse()
                        else:
                            response = conn.getresponse()
                            # getresponse's internal Connection: close cleanup
                            # must not disarm the watchdog before body framing.
                            self.assertIsNotNone(conn._watchdog)
                            with self.assertRaises(s.ImportFailure):
                                list(s.Network.blocks(conn, response, 1024, conn.deadline))
                    self.assertTrue(transport.shutdown_called.is_set())
                    self.assertLess(time.monotonic() - started, 1.2)
                finally:
                    stop.set()
                    if response:
                        response.close()
                    if conn:
                        conn.close()
                        self.assertIsNone(conn._watchdog)
                    client.close()
                    writer.join(timeout=2)

    def test_an_address_with_foreign_letters_fails_alone(self):
        network = s.Network()
        self.addCleanup(network.close)
        with patch.object(s, 'public_addresses', return_value=['93.184.216.34']), self.assertRaises(s.ImportFailure):
            network.open('https://v1.kwaicdn.com/\u89c6\u9891.mp4', True, time.monotonic() + 5)

    def test_redirect_rechecks_dns_even_same_host(self):
        n = s.Network()
        try:
            conn = Mock()
            conn.getresponse.return_value = Response(status=302, headers={'Location': '/f/next'})
            with patch.object(s, 'public_addresses', side_effect=[['8.8.8.8'], s.ImportFailure('private')]) as dns, \
                    patch.object(s, 'PinnedHTTPSConnection', return_value=conn) as connect:
                with self.assertRaises(s.ImportFailure):
                    n.open('https://www.kuaishou.com/f/first', False, time.monotonic() + 10)
                self.assertEqual(dns.call_count, 2)
                self.assertEqual(connect.call_count, 1)
        finally:
            n.close()

    def test_redirect_forbidden_host_or_too_many(self):
        for location in ('https://evil.test/a', 'https://www.kuaishou.com/f/again'):
            n = s.Network()
            try:
                conn = Mock()
                conn.getresponse.side_effect = lambda: Response(status=302, headers={'Location': location})
                with patch.object(s, 'public_addresses', return_value=['8.8.8.8']), \
                        patch.object(s, 'PinnedHTTPSConnection', return_value=conn) as connect:
                    with self.assertRaises(s.ImportFailure):
                        n.open('https://www.kuaishou.com/f/start', False, time.monotonic() + 10)
                    self.assertLessEqual(connect.call_count, 6)
            finally:
                n.close()

    def test_byte_bounds_and_truncation(self):
        for body, headers, limit in ((b'123456', {}, 5), (b'', {'Content-Length': '6'}, 5),
                                     (b'12', {'Content-Length': '5'}, 5),
                                     (b'', {'Content-Length': '-1'}, 5)):
            conn = Mock()
            response = Response(body, headers=headers)
            with self.assertRaises(s.ImportFailure):
                list(s.Network.blocks(conn, response, limit, time.monotonic() + 10))
            self.assertTrue(response.closed)
            conn.close.assert_called()
        with self.assertRaises(s.ImportFailure):
            list(s.Network.blocks(Mock(), Response(b'a'), 10, time.monotonic() - 1))

    def test_html_bound(self):
        n = s.Network()
        conn = Mock()
        try:
            with patch.object(n, 'open', return_value=(conn, Response(b'x' * 33, headers={'Content-Type': 'text/html'}))), \
                    patch.object(s, 'HTML_LIMIT', 32):
                with self.assertRaises(s.ImportFailure):
                    n.page(URL, time.monotonic() + 10)
        finally:
            n.close()

    def test_reject_upstream_auth_and_compression(self):
        for response in (Response(status=403), Response(headers={'Content-Encoding': 'gzip'})):
            n = s.Network()
            try:
                conn = Mock()
                conn.getresponse.return_value = response
                with patch.object(s, 'public_addresses', return_value=['8.8.8.8']), \
                        patch.object(s, 'PinnedHTTPSConnection', return_value=conn):
                    with self.assertRaises(s.ImportFailure):
                        n.open(URL, False, time.monotonic() + 10)
            finally:
                n.close()


class ResolverTests(unittest.TestCase):
    def test_a_stuck_name_lookup_does_not_hold_the_next_import(self):
        release = threading.Event()
        def lookup(host):
            if host == 'v.kuaishou.com':
                release.wait(5)
            raise s.ImportFailure('Нашёлся ' + host)
        network = s.Network()
        try:
            with patch.object(s, 'public_addresses', lookup):
                with self.assertRaisesRegex(s.ImportFailure, 'DNS'):
                    network.open('https://v.kuaishou.com/AbCd', False, time.monotonic() + 1)
                with self.assertRaisesRegex(s.ImportFailure, 'Нашёлся www'):
                    network.open('https://www.kuaishou.com/short-video/3xsample', False, time.monotonic() + 2)
        finally:
            release.set()
            network.close()


class ParserTests(unittest.TestCase):
    def test_json_ranking_and_escaped_urls(self):
        title, streams = s.parse_page(PAGE)
        self.assertEqual(title, 'Public video')
        self.assertEqual(streams[0]['height'], 720)
        self.assertEqual(streams[0]['bitrate'], 2000)
        self.assertEqual(len(streams), 2)
        page = '<script>window.x={"u":"https:\\/\\/v1.kwaicdn.com\\/v_hd15.mp4?a=1\\u0026b=2"}</script>'
        self.assertEqual(s.parse_page(page)[1][0]['url'], 'https://v1.kwaicdn.com/v_hd15.mp4?a=1&b=2')

    def test_primary_720_excludes_recommended_1080_ads_and_global_fallback(self):
        def photo(identity, name, height):
            return {'photoId': identity, 'manifest': {'representation': [
                {'url': 'https://v1.kwaicdn.com/' + name + '.mp4', 'height': height}]}}
        page = '<meta property="og:video" content="https://v1.kwaicdn.com/wrong_hd15.mp4">'
        page += '<script>' + json.dumps({
            'photo': photo('111', 'target', 720),
            'recommended': [{'photo': photo('222', 'recommended', 1080)}],
            'adModel': {'photo': photo('333', 'advert', 2160)},
            'unrelated': 'https://v1.kwaicdn.com/other_hd15.mp4',
        }) + '</script>'
        streams = s.parse_page(page)[1]
        self.assertEqual([stream['url'] for stream in streams], ['https://v1.kwaicdn.com/target.mp4'])
        self.assertEqual(streams[0]['height'], 720)
        # An empty explicit primary must fail, not fall back to a recommendation.
        for empty_primary in ({'photoId': '111', 'mainMvUrls': []}, {'photoId': '111'}):
            with self.subTest(primary=empty_primary), self.assertRaises(s.ImportFailure):
                s.parse_page('<script>' + json.dumps({'photo': empty_primary,
                                                     'recommended': photo('222', 'wrong', 1080)}) + '</script>')

    def test_odd_text_beside_the_video_does_not_stop_the_import(self):
        def page(caption, head=''):
            photo = {'photoId': '111', 'caption': caption,
                     'mainMvUrls': [{'url': 'https://v1.kwaicdn.com/clip.mp4'}]}
            return head + '<script>' + json.dumps({'photo': photo, 'note': caption}) + '</script>'
        plain = s.parse_page(page('plain'))[1]
        # A caption that was cut in the middle of an emoji, and tags whose attributes have no value.
        for text in (page('[\u73ab\u7470] fight \ud83d'), page('{ \udc4d'),
                     page('plain', '<meta property="og:title" content><meta name><meta content>')):
            with self.subTest(text=ascii(text)):
                self.assertEqual(s.parse_page(text)[1], plain)

    def test_multiple_unlinked_primary_photo_identities_fail_closed(self):
        def photo(identity):
            return {'photoId': identity, 'mainMvUrls': [{'url': 'https://v1.kwaicdn.com/' + identity + '.mp4'}]}
        for roots in ({'first': {'photo': photo('111')}, 'second': {'photo': photo('222')}},
                      {'photo': [photo('111'), photo('222')]}):
            with self.subTest(roots=roots), self.assertRaises(s.ImportFailure):
                s.parse_page('<script>' + json.dumps(roots) + '</script>')

    def test_live_primary_shape_numeric_id_manifest_and_mainmvurls(self):
        # Sanitized structural fixture: the real share has an opaque SSR cache key,
        # a numeric internal photoId (NOT its public URL token), and both sources.
        photo = {'photoId': '1234567890123456789', 'width': 1280, 'height': 720,
                 'mainMvUrls': [{'url': 'https://v1.kwaicdn.com/standard_b_a.mp4'}],
                 'manifest': {'adaptationSet': [{'representation': [
                     {'url': 'https://v1.kwaicdn.com/primary_hd15.mp4', 'height': 720, 'avgBitrate': 2547}
                 ]}]}}
        page = '<script>window.INIT_STATE=' + json.dumps({'opaque-cache-key': {'result': 1, 'photo': photo}}) + ';</script>'
        streams = s.parse_page(page)[1]
        self.assertEqual(len(streams), 2)
        self.assertEqual(streams[0]['height'], 720)
        self.assertEqual(streams[0]['bitrate'], 2547)
        self.assertTrue(streams[0]['url'].endswith('/primary_hd15.mp4'))

    def test_normalized_apollo_primary_photo_and_json_video_resource(self):
        def ref(identity):
            return {'type': 'id', 'generated': False, 'id': identity, 'typename': 'Photo'}
        def manifest(url, height, fps, bitrate):
            return {'adaptationSet': [{'representation': [
                {'url': url, 'height': height, 'width': 1920, 'frameRate': fps, 'avgBitrate': bitrate}]}]}
        cache = {
            'ROOT_QUERY': {'visionVideoDetail': ref('detail')},
            'detail': {'photo': ref('primary')},
            'primary': {'id': 'public-primary', 'manifest': ref('manifest'),
                        'videoResource': {'type': 'json', 'json': {
                            'h264': manifest('https://v1.kwaicdn.com/h264.mp4', 720, 60, 4000),
                            'hevc': manifest('https://v1.kwaicdn.com/hevc.mp4', 1080, 60, 2000),
                        }}},
            'manifest': {'adaptationSet': [ref('adaptation')]},
            'adaptation': {'representation': [ref('representation')]},
            'representation': {'url': 'https://v1.kwaicdn.com/default.mp4', 'height': 576, 'frameRate': 30},
            # Unlinked cache records are not independently declared primary photos.
            'unlinked-detail': {'photo': ref('unlinked')},
            'unlinked': {'id': 'other', 'manifest': manifest('https://v1.kwaicdn.com/other.mp4', 4320, 120, 9000)},
        }
        page = '<script>window.__APOLLO_STATE__=' + json.dumps({'defaultClient': cache, 'clients': {}}) + ';</script>'
        streams = s.parse_page(page)[1]
        self.assertEqual(len(streams), 3)
        self.assertEqual(streams[0]['url'], 'https://v1.kwaicdn.com/hevc.mp4')
        self.assertEqual(streams[0]['fps'], 60)
        self.assertFalse(any('other.mp4' in stream['url'] for stream in streams))

    def test_apollo_references_stay_in_same_cache_and_cycles_are_bounded(self):
        ref = lambda identity: {'type': 'id', 'generated': False, 'id': identity, 'typename': 'Photo'}
        for rendition in (ref('cycle'), ref('missing')):
            cache = {'ROOT_QUERY': {'detail': ref('detail')}, 'detail': {'photo': ref('primary')},
                     'primary': {'id': 'primary', 'manifest': rendition},
                     'cycle': ref('cycle')}
            page = '<script>' + json.dumps({'defaultClient': cache, 'clients': {
                'elsewhere': {'missing': {'url': 'https://v1.kwaicdn.com/wrong.mp4'}}}}) + '</script>'
            with self.subTest(rendition=rendition), self.assertRaises(s.ImportFailure):
                s.parse_page(page)
        nested = {'url': 'https://v1.kwaicdn.com/too-deep.mp4'}
        for _ in range(66):
            nested = {'nested': nested}
        with self.assertRaises(s.ImportFailure):
            s.parse_page('<script>' + json.dumps({'defaultClient': {
                'ROOT_QUERY': {'detail': ref('detail')}, 'detail': {'photo': ref('primary')},
                'primary': {'id': 'primary', 'manifest': nested}}}) + '</script>')

    def test_primary_video_resource_codec_manifests_include_higher_hevc(self):
        def resource(identity, height):
            return {'photoId': identity, 'videoResource': {
                'h264': {'adaptationSet': [{'representation': [
                    {'url': 'https://v1.kwaicdn.com/h264.mp4', 'height': 720,
                     'width': 1280, 'frameRate': 60, 'avgBitrate': 5000}]}]},
                'hevc': json.dumps({'adaptationSet': [{'representation': [
                    {'url': 'https://v1.kwaicdn.com/hevc.mp4', 'height': height,
                     'width': 1920, 'frameRate': 30, 'avgBitrate': 2000}]}]}),
                'preview': {'url': 'https://v1.kwaicdn.com/not-a-rendition.mp4', 'height': 9000},
            }}
        page = '<script>' + json.dumps({
            'photo': resource('primary', 1080),
            'recommended': {'photo': resource('other', 2160)},
            'adModel': {'photo': resource('advert', 4320)},
            'unrelated': 'https://v1.kwaicdn.com/unrelated_hd15.mp4',
        }) + '</script>'
        streams = s.parse_page(page)[1]
        self.assertEqual(len(streams), 2)
        self.assertEqual(streams[0]['url'], 'https://v1.kwaicdn.com/hevc.mp4')
        self.assertEqual((streams[0]['width'], streams[0]['height'], streams[0]['fps']), (1920, 1080, 30))
        # Codec preference must not trump an explicitly higher native resolution.
        self.assertEqual(streams[1]['fps'], 60)

    def test_encoded_video_resource_and_unchanged_media_host_policy(self):
        resource = json.dumps({'H264': {'adaptationSet': [{'representation': [
            {'url': 'https://v1.kwaicdn.com/offered.mp4', 'height': 1080, 'fps': 60},
            {'url': 'https://evil.test/rejected.mp4', 'height': 2160},
            {'url': 'https://v.m.chenzhongtech.com/rejected.mp4', 'height': 2160},
        ]}]}})
        page = '<script>' + json.dumps({'photo': {'photoId': 'primary', 'videoResource': resource}}) + '</script>'
        streams = s.parse_page(page)[1]
        self.assertEqual(len(streams), 1)
        self.assertEqual(streams[0]['fps'], 60)
        # The additional resource decoding consumes the existing shared JSON budget.
        with patch.object(s, 'JSON_PARSE_BUDGET', len(page.encode())):
            with self.assertRaises(s.ImportFailure):
                s.parse_page(page)

    def test_a_script_too_large_to_read_never_gives_a_foreign_video(self):
        main = {'photo': {'photoId': 'primary', 'mainMvUrls': [{'url': 'https://v1.kwaicdn.com/main.mp4'}], 'note': 'x' * 400}}
        page = '<script>window.__STATE__=' + json.dumps(main) + '</script><i>"https://v1.kwaicdn.com/foreign.mp4"</i>'
        self.assertEqual([item['url'] for item in s.parse_page(page)[1]], ['https://v1.kwaicdn.com/main.mp4'])
        code = '<script>' + 'run();' * 100 + '</script><i>"https://v1.kwaicdn.com/only.mp4"</i>'
        with patch.object(s, 'JSON_PARSE_BUDGET', 200):
            with self.assertRaises(s.ImportFailure):
                s.parse_page(page)
            # A large script without videos hides nothing.
            self.assertEqual([item['url'] for item in s.parse_page(code)[1]], ['https://v1.kwaicdn.com/only.mp4'])
        # The same with JSON inside a string of a script that was read.
        inner = '<script>' + json.dumps({'state': json.dumps(main)}) + '</script><i>"https://v1.kwaicdn.com/foreign.mp4"</i>'
        self.assertEqual([item['url'] for item in s.parse_page(inner)[1]], ['https://v1.kwaicdn.com/main.mp4'])
        with patch.object(s, 'JSON_PARSE_BUDGET', 900), self.assertRaises(s.ImportFailure):
            s.parse_page(inner)

    def test_a_page_of_the_largest_size_is_read_to_the_end(self):
        main = {'photo': {'photoId': 'primary', 'mainMvUrls': [{'url': 'https://v1.kwaicdn.com/main.mp4'}]}}
        other = {'photo': {'photoId': 'other', 'mainMvUrls': [{'url': 'https://v1.kwaicdn.com/other.mp4'}]}}
        size = s.HTML_LIMIT - 1024
        page = '<meta property="og:video" content="https://v1.kwaicdn.com/meta.mp4"><script>' + json.dumps(
            {'state': json.dumps({**main, 'note': 'x' * size})}) + '</script>'
        self.assertLess(len(page), s.HTML_LIMIT)
        self.assertEqual([item['url'] for item in s.parse_page(page)[1]], ['https://v1.kwaicdn.com/main.mp4'])
        # A small second photo does not take the place of the first one: nobody knows which is meant.
        with self.assertRaises(s.ImportFailure):
            s.parse_page(page + '<script>' + json.dumps(other) + '</script>')

    def test_video_resource_primary_ambiguity_and_empty_codec_fail_closed(self):
        def photo(identity):
            return {'photoId': identity, 'videoResource': {'hevc': {'representation': [
                {'url': 'https://v1.kwaicdn.com/offered.mp4', 'height': 1080}]}}}
        with self.assertRaises(s.ImportFailure):
            s.parse_page('<script>' + json.dumps({'photo': [photo('first'), photo('second')]}) + '</script>')
        for resource in ({'preview': {'url': 'https://v1.kwaicdn.com/wrong.mp4'}}, {}, 'invalid JSON'):
            with self.subTest(resource=resource), self.assertRaises(s.ImportFailure):
                s.parse_page('<script>' + json.dumps({
                    'photo': {'photoId': 'primary', 'videoResource': resource},
                    'recommended': {'photo': photo('other')},
                    'url': 'https://v1.kwaicdn.com/fallback.mp4',
                }) + '</script>')

    def test_explicit_resolution_then_native_fps_then_bitrate(self):
        entries = [
            {'url': 'https://v1.kwaicdn.com/high-bitrate.mp4', 'height': 1080, 'fps': 30, 'bitrate': 9000},
            {'url': 'https://v1.kwaicdn.com/native60.mp4', 'height': 1080, 'frameRate': '60/1', 'bitrate': 3000},
            {'url': 'https://v1.kwaicdn.com/native60-better.mp4', 'height': 1080, 'frame_rate': 60, 'bitrate': 4000},
            {'url': 'https://v1.kwaicdn.com/lower.mp4', 'height': 720, 'fps': 120, 'bitrate': 9999},
            {'url': 'https://v1.kwaicdn.com/named60fps.mp4', 'height': 1080, 'bitrate': 99999},
        ]
        streams = s.parse_page('<script>' + json.dumps(entries) + '</script>')[1]
        self.assertEqual(streams[0]['url'], 'https://v1.kwaicdn.com/native60-better.mp4')
        self.assertEqual(streams[1]['fps'], 60)
        self.assertEqual(next(x for x in streams if 'named60fps' in x['url'])['fps'], 0)
        self.assertAlmostEqual(s.frame_rate('60000/1001'), 59.94005994)
        for invalid in (True, False, '60fps', '60/0', '0/1', 'NaN', -30, 1000):
            with self.subTest(invalid=invalid):
                self.assertEqual(s.frame_rate(invalid), 0)

    def test_resolution_width_precedes_fps_at_the_same_height(self):
        page = '<script>' + json.dumps([
            {'url': 'https://v1.kwaicdn.com/narrow.mp4', 'height': 1080, 'width': 1440, 'fps': 60},
            {'url': 'https://v1.kwaicdn.com/full.mp4', 'height': 1080, 'width': 1920, 'fps': 30},
        ]) + '</script>'
        self.assertEqual(s.parse_page(page)[1][0]['url'], 'https://v1.kwaicdn.com/full.mp4')

    def test_backup_urls_keep_only_their_representation_quality(self):
        page = '<script>' + json.dumps({'photo': {'photoId': 'primary', 'manifest': {'representation': [
            {'url': 'https://v1.kwaicdn.com/first.mp4', 'height': 1080, 'width': 1920,
             'frameRate': 60, 'avgBitrate': 4000,
             'backupUrl': ['https://v2.kwaicdn.com/first.mp4']},
            {'url': 'https://v1.kwaicdn.com/second.mp4',
             'backupUrl': ['https://v2.kwaicdn.com/second.mp4']},
        ]}}}) + '</script>'
        streams = s.parse_page(page)[1]
        self.assertEqual(len(streams), 4)
        for stream in streams:
            expected = (1080, 1920, 60, 4000) if 'first.mp4' in stream['url'] else (0, 0, 0, 0)
            self.assertEqual(tuple(stream[key] for key in ('height', 'width', 'fps', 'bitrate')), expected)

    def test_sanitized_live_public_576p30_variants_do_not_claim_1080_or_60(self):
        page = '<script>' + json.dumps({'opaque-cache-key': {'photo': {
            'photoId': 'primary', 'width': 768, 'height': 576,
            'manifest': {'adaptationSet': [{'representation': [
                {'url': 'https://v23-3.kwaicdn.com/first.mp4', 'width': 768, 'height': 576,
                 'frameRate': 30, 'avgBitrate': 1579, 'backupUrl': ['https://v1.kwaicdn.com/first.mp4']},
                {'url': 'https://v23-3.kwaicdn.com/second.mp4', 'width': 768, 'height': 576,
                 'frameRate': 30, 'avgBitrate': 865, 'backupUrl': ['https://v1.kwaicdn.com/second.mp4']},
            ]}]},
        }}}) + '</script>'
        streams = s.parse_page(page)[1]
        self.assertEqual(len(streams), 4)
        self.assertTrue(all((stream['width'], stream['height'], stream['fps']) == (768, 576, 30)
                            for stream in streams))
        self.assertEqual([stream['bitrate'] for stream in streams], [1579, 1579, 865, 865])

    def test_json_encoded_manifest(self):
        page = '<script>' + json.dumps({'manifest': json.dumps({
            'representation': [{'url': 'https://v1.kwaicdn.com/a.mp4', 'height': 1080, 'bitrate': 4000}]
        })}) + '</script>'
        self.assertEqual(s.parse_page(page)[1][0]['height'], 1080)

    def test_height_then_bitrate_then_suffix(self):
        entries = [
            {'url': 'https://v1.kwaicdn.com/b_hd15.mp4', 'height': 480, 'bitrate': 9999},
            {'url': 'https://v1.kwaicdn.com/b.mp4', 'height': 1080, 'bitrate': 3000},
            {'url': 'https://v1.kwaicdn.com/c.mp4', 'height': 1080, 'bitrate': 4000},
        ]
        streams = s.parse_page('<script>' + json.dumps(entries) + '</script>')[1]
        self.assertTrue(streams[0]['url'].endswith('/c.mp4'))
        unknown = '<script>' + json.dumps(['https://v1.kwaicdn.com/x_b_a.mp4',
                                          'https://v1.kwaicdn.com/x_hd15.mp4']) + '</script>'
        self.assertIn('hd15', s.parse_page(unknown)[1][0]['url'])

    def test_quality_precedes_watermark_preference_but_equal_streams_prefer_clean(self):
        page = '<script>' + json.dumps([
            {'url': 'https://v1.kwaicdn.com/high.mp4', 'height': 1080, 'watermark': True},
            {'url': 'https://v1.kwaicdn.com/clean.mp4', 'height': 720, 'watermark': False},
            {'url': 'https://v1.kwaicdn.com/unknown.mp4', 'height': 2160},
        ]) + '</script>'
        streams = s.parse_page(page)[1]
        self.assertEqual([x['url'].rsplit('/', 1)[1] for x in streams],
                         ['unknown.mp4', 'high.mp4', 'clean.mp4'])
        page = '<script>' + json.dumps({'noWatermarkUrl': 'https://v1.kwaicdn.com/offered.mp4',
                                        'watermarkUrl': 'https://v1.kwaicdn.com/marked.mp4'}) + '</script>'
        self.assertTrue(s.parse_page(page)[1][0]['url'].endswith('/offered.mp4'))

    def test_meta_and_no_forged_urls(self):
        page = '<meta property="og:video" content="https://v1.kwaicdn.com/a.mp4?x=1&amp;y=2">'
        streams = s.parse_page(page)[1]
        self.assertEqual(streams[0]['url'], 'https://v1.kwaicdn.com/a.mp4?x=1&y=2')
        with self.assertRaises(s.ImportFailure):
            s.parse_page('<script>{"url":"https://evil.test/a.mp4"}</script>')
        with self.assertRaises(s.ImportFailure):
            s.parse_page('<html>Login or captcha</html>')

    def test_mp4_magic(self):
        self.assertTrue(s.mp4_header(MP4))
        for body in (b'<html>captcha</html>', b'ftyp', b'\0' * 32,
                     struct.pack('>I', 999999) + b'ftypisom' + b'\0' * 4):
            self.assertFalse(s.mp4_header(body))


def cached_files(store):
    return [path for path in store.root.iterdir() if path.name != '.owner']


class CacheDirectoryTests(unittest.TestCase):
    def test_single_owner_and_crash_recovery(self):
        with tempfile.TemporaryDirectory() as parent:
            stale = Path(parent) / (s.CACHE_PREFIX + 'old')
            stale.mkdir()
            (stale / '.owner').write_text(s.CACHE_MARKER, encoding='ascii', newline='')
            (stale / 'old.part').write_bytes(b'partial')
            unrelated = Path(parent) / (s.CACHE_PREFIX + 'not-ours')
            unrelated.mkdir()
            (unrelated / 'keep').write_text('not ours')
            cache = s.CacheDirectory(parent)
            try:
                self.assertFalse(stale.exists())
                self.assertTrue((unrelated / 'keep').exists())
                with self.assertRaises(RuntimeError):
                    s.CacheDirectory(parent)
            finally:
                cache.close()
            self.assertFalse(cache.root.exists())
            second = s.CacheDirectory(parent)
            second.close()


class StoreTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.net = FakeNetwork()
        self.now = [1000000.]
        self.store = s.Store(self.temp.name, self.net, clock=lambda: self.now[0])

    def tearDown(self):
        self.store.close()
        self.temp.cleanup()

    def ready(self, ip='test-client'):
        job = self.store.submit(URL, ip)
        self.store.queue.join()
        return self.store.get(job['id'])

    def test_job_lifecycle_cleanup_and_owned_directory(self):
        unrelated = Path(self.temp.name) / 'do-not-touch.txt'
        unrelated.write_text('owned by another service')
        job = self.ready()
        self.assertEqual(job['state'], 'ready')
        self.assertEqual(job['bytes'], len(MP4))
        self.assertEqual(job['watermark'], 'unverified-source')
        self.assertEqual(job['quality'], '720p')
        self.assertTrue(all(not key.startswith('_') for key in job))
        opened = self.store.open_file(job['id'])
        with opened[0] as file:
            self.assertEqual(file.read(), MP4)
        self.assertTrue(self.store.delete(job['id']))
        self.assertIsNone(self.store.get(job['id']))
        self.assertEqual(cached_files(self.store), [])
        self.assertTrue(unrelated.exists())

    def test_file_token_has_two_starts_and_one_active_reader(self):
        job = self.ready()
        first, _ = self.store.open_file(job['id'])
        try:
            for _ in range(5):
                self.assertIsNone(self.store.open_file(job['id']))
        finally:
            self.store.release_file(job['id'], first)
        second, _ = self.store.open_file(job['id'])
        # No bytes need to be read: aborting a transfer still consumes its start.
        self.store.release_file(job['id'], second)
        for _ in range(5):
            self.assertIsNone(self.store.open_file(job['id']))
        self.assertEqual(self.store.jobs[job['id']]['_file_starts'], 2)
        self.assertFalse(any(key.startswith('_') for key in self.store.get(job['id'])))
        self.assertTrue(self.store.delete(job['id']))

    def test_delete_closes_active_readers_to_bound_disk_usage(self):
        job = self.ready()
        file, _ = self.store.open_file(job['id'])
        self.assertFalse(file.closed)
        self.store.delete(job['id'])
        self.assertTrue(file.closed)
        self.assertEqual(cached_files(self.store), [])

    def test_ttl_removes_file_and_job(self):
        job = self.ready()
        self.now[0] += s.TTL + 1
        self.assertIsNone(self.store.get(job['id']))
        self.assertEqual(cached_files(self.store), [])

    def test_rate_limits_12_hour_and_24_day(self):
        for _ in range(12):
            job = self.ready()
            self.store.delete(job['id'])
        with self.assertRaises(s.AdmissionFailure):
            self.store.submit(URL, 'test-client')
        self.now[0] += 3601
        for _ in range(12):
            job = self.ready()
            self.store.delete(job['id'])
        with self.assertRaises(s.AdmissionFailure):
            self.store.submit(URL, 'another-client')
        self.assertTrue(all(isinstance(x[1], bytes) for x in self.store.admissions))

    def test_bad_media_cleanup(self):
        self.net.media = b'<html>access denied</html>'
        self.net.headers = {'Content-Type': 'text/html'}
        job = self.ready()
        self.assertEqual(job['state'], 'error')
        self.assertNotIn('bytes', job)
        self.assertEqual(cached_files(self.store), [])

    def test_queue_and_cache_reservation_bounds(self):
        entered, release = threading.Event(), threading.Event()
        original = self.net.page
        def block(*args):
            entered.set()
            self.assertTrue(release.wait(5))
            return original(*args)
        self.net.page = block
        try:
            self.store.submit(URL, 'first')
            self.assertTrue(entered.wait(2))
            self.store.submit(URL, 'second')
            with self.assertRaises(s.AdmissionFailure):
                self.store.submit(URL, 'third')  # 3 * 250 MiB would exceed 600 MiB reservation.
            self.assertLessEqual(self.store.queue.qsize(), 2)
        finally:
            release.set()
            self.store.queue.join()

    def test_media_bounds_and_magic_cleanup(self):
        self.net.media = b'<html>not a video</html>'
        self.net.headers = {'Content-Type': 'video/mp4'}
        self.assertEqual(self.ready()['state'], 'error')
        self.assertEqual(cached_files(self.store), [])
        self.net.media = MP4
        self.net.headers = {'Content-Type': 'video/mp4'}
        with patch.object(s, 'MEDIA_LIMIT', 32):
            self.assertEqual(self.ready()['state'], 'error')
        self.assertEqual(cached_files(self.store), [])

    def test_queue_limit_even_when_cache_has_space(self):
        entered, release = threading.Event(), threading.Event()
        def block(*args):
            entered.set()
            self.assertTrue(release.wait(5))
            return PAGE
        self.net.page = block
        try:
            with patch.object(s, 'CACHE_LIMIT', 10 * s.MEDIA_LIMIT):
                self.store.submit(URL, 'first')
                self.assertTrue(entered.wait(2))
                self.store.submit(URL, 'second')
                self.store.submit(URL, 'third')
                with self.assertRaises(s.AdmissionFailure):
                    self.store.submit(URL, 'fourth')
                self.assertEqual(self.store.queue.qsize(), 2)
        finally:
            release.set()
            self.store.queue.join()

    def test_cancelled_jobs_give_their_place_in_the_queue_back(self):
        entered, release = threading.Event(), threading.Event()
        def block(*args):
            entered.set()
            self.assertTrue(release.wait(5))
            return PAGE
        self.net.page = block
        try:
            with patch.object(s, 'CACHE_LIMIT', 10 * s.MEDIA_LIMIT):
                self.store.submit(URL, 'first')
                self.assertTrue(entered.wait(2))
                for _ in range(3):
                    self.assertTrue(self.store.delete(self.store.submit(URL, 'second')['id']))
                self.assertEqual(self.store.submit(URL, 'third')['state'], 'queued')
        finally:
            release.set()
            self.store.queue.join()

    def test_a_failed_stream_does_not_count_as_received(self):
        seen, original = [], self.net.open
        def attempt(*args):
            seen.append(next(iter(self.store.jobs.values())).get('bytes'))
            # The first stream breaks off, its file is deleted.
            self.net.headers = {'Content-Type': 'video/mp4', 'Content-Length': str(len(MP4) + (len(seen) == 1))}
            return original(*args)
        self.net.open = attempt
        self.assertEqual(self.ready()['state'], 'ready')
        self.assertEqual(seen, [None, None])

    def test_free_space_is_counted_for_every_pending_job(self):
        entered, release = threading.Event(), threading.Event()
        def block(*args):
            entered.set()
            self.assertTrue(release.wait(5))
            return PAGE
        self.net.page = block
        try:
            with patch.object(s.shutil, 'disk_usage', return_value=Mock(free=2 * s.MEDIA_LIMIT)):
                self.store.submit(URL, 'first')
                self.assertTrue(entered.wait(2))
                with self.assertRaisesRegex(s.AdmissionFailure, 'места'):
                    self.store.submit(URL, 'second')
        finally:
            release.set()
            self.store.queue.join()

    def test_a_late_failure_can_still_be_read(self):
        def late(*args):
            self.now[0] += s.TTL + 1
            raise s.ImportFailure('Источник не ответил.')
        self.net.page = late
        job = self.ready()
        self.assertIsNotNone(job)
        self.assertEqual((job['state'], job['error']), ('error', 'Источник не ответил.'))
        self.assertEqual(job['expiresAt'], int((self.now[0] + s.TTL) * 1000))

    def test_delete_active_cannot_publish(self):
        entered, release = threading.Event(), threading.Event()
        def block(*args):
            entered.set()
            self.assertTrue(release.wait(5))
            return PAGE
        self.net.page = block
        job = self.store.submit(URL, 'first')
        try:
            self.assertTrue(entered.wait(2))
            self.assertTrue(self.store.delete(job['id']))
        finally:
            release.set()
            self.store.queue.join()
        self.assertIsNone(self.store.get(job['id']))
        self.assertEqual(cached_files(self.store), [])


class CancelTests(unittest.TestCase):
    def test_a_deleted_import_lets_the_next_one_begin_at_once(self):
        class Transport:
            """A socket without TLS."""
            def __init__(self, sock):
                self.sock = sock

            def do_handshake(self):
                pass

            def __getattr__(self, name):
                return getattr(self.sock, name)

        client, upstream = socket.socketpair()
        upstream.settimeout(5)
        context = Mock()
        context.wrap_socket.return_value = Transport(client)
        with tempfile.TemporaryDirectory() as folder, \
                patch.object(s, 'public_addresses', return_value=['8.8.8.8', '1.1.1.1']), \
                patch.object(s.ssl, 'create_default_context', return_value=context), \
                patch.object(s.socket, 'create_connection', return_value=client) as connect:
            store = s.Store(folder, s.Network())
            try:
                job = store.submit(URL, 'first')
                # The source has taken the request and does not answer.
                self.assertIn(b'GET /', upstream.recv(4096))
                self.assertTrue(store.delete(job['id']))
                self.assertEqual(upstream.recv(4096), b'')  # Cut at once, not after its timeout.
                upstream.close()
                patience = time.monotonic() + 3
                while store.active and time.monotonic() < patience:
                    time.sleep(.01)
                self.assertIsNone(store.active)
                connect.assert_called_once()  # The second address is not tried any more.
            finally:
                upstream.close()
                store.close()
                client.close()


class SourceBudgetTests(unittest.TestCase):
    def test_media_budget_is_separate_from_page_and_shared_by_all_candidates(self):
        with tempfile.TemporaryDirectory() as folder:
            store = s.Store.__new__(s.Store)
            store.root = Path(folder)
            store.lock = threading.RLock()
            store.stopped = threading.Event()
            store.clock = lambda: 0
            store.network = Mock()
            store.network.page.return_value = PAGE
            job = {'id': 'b' * 48, '_url': URL, '_cancel': threading.Event()}
            deadlines = []
            def download(_job, stream, deadline):
                deadlines.append(deadline)
                if len(deadlines) == 1:
                    raise s.ImportFailure('First offered source unavailable')
                path = store.root / (job['id'] + '.part')
                path.write_bytes(MP4)
                return path, len(MP4)
            store._download = download
            with patch.object(s.time, 'monotonic', side_effect=[0, 100, 101]):
                store._process(job)
            self.assertEqual(store.network.page.call_args.args[1], 120)
            self.assertEqual(deadlines, [580, 580])
            self.assertEqual(job['state'], 'ready')
            self.assertEqual(job['bytes'], len(MP4))
            self.assertEqual(s.MEDIA_FETCH_TIME, 480)


class TransferTests(unittest.TestCase):
    def handler(self, file, size):
        handler = s.Handler.__new__(s.Handler)
        handler.path = '/v1/jobs/' + 'a' * 48 + '/file'
        handler.headers = {}
        handler._guard = Mock(return_value=True)
        handler.server = Mock()
        handler.server.store.open_file.return_value = (file, {'bytes': size, 'fileName': 'test.mp4'})
        handler.connection = Mock()
        handler.wfile = io.BytesIO()
        handler.send_response = Mock()
        handler.send_header = Mock()
        handler.end_headers = Mock()
        return handler

    def test_client_transfer_has_separate_absolute_budget_below_ttl(self):
        file = io.BytesIO(MP4)
        handler = self.handler(file, len(MP4))
        try:
            with patch.object(s.time, 'monotonic', side_effect=[0, 0, 130, 131]):
                handler.do_GET()
            self.assertEqual(handler.wfile.getvalue(), MP4)
            handler.server.store.release_file.assert_called_once_with('a' * 48, file)
            self.assertLess(s.FILE_TRANSFER_TIME, s.TTL)
            self.assertEqual(s.WALL_TIME, 120)
        finally:
            file.close()

    def test_truncation_logs_only_safe_numeric_diagnostics_and_releases_reader(self):
        file = io.BytesIO(MP4)
        handler = self.handler(file, len(MP4) + 10)
        try:
            with patch('builtins.print') as output:
                handler.do_GET()
            event = json.loads(output.call_args.args[0])
            self.assertEqual(set(event), {'event', 'kind', 'bytes_sent', 'expected_bytes', 'seconds'})
            self.assertEqual(event['event'], 'media_transfer_incomplete')
            self.assertEqual(event['bytes_sent'], len(MP4))
            self.assertEqual(event['expected_bytes'], len(MP4) + 10)
            handler.server.store.release_file.assert_called_once_with('a' * 48, file)
        finally:
            file.close()

    def test_deleted_reader_is_released_without_a_request_traceback(self):
        file = io.BytesIO(MP4)
        file.close()
        handler = self.handler(file, len(MP4))
        with patch('builtins.print') as output:
            handler.do_GET()
        self.assertEqual(json.loads(output.call_args.args[0])['kind'], 'ValueError')
        handler.server.store.release_file.assert_called_once_with('a' * 48, file)


class HTTPTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.store = s.Store(self.temp.name, FakeNetwork())
        self.server = s.Server(('127.0.0.1', 0), self.store)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()
        self.store.close()
        self.temp.cleanup()

    def request(self, method, path, body=None, headers=None):
        conn = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=5)
        conn.request(method, path, body, headers or {})
        response = conn.getresponse()
        result = response.status, dict(response.getheaders()), response.read()
        conn.close()
        return result

    def test_full_http_contract(self):
        origin = 'https://jitteryy.github.io'
        status, headers, body = self.request('GET', '/health', headers={'Origin': origin})
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body), {'ok': True})
        self.assertEqual(headers['Access-Control-Allow-Origin'], origin)
        status, _, body = self.request('POST', '/v1/import', json.dumps({'url': URL}),
                                      {'Content-Type': 'application/json', 'Origin': origin})
        self.assertEqual(status, 202)
        job = json.loads(body)
        path = '/v1/jobs/' + job['id']
        self.store.queue.join()
        status, _, body = self.request('GET', path)
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)['state'], 'ready')
        status, headers, body = self.request('GET', path + '/file')
        self.assertEqual(status, 200)
        self.assertEqual(headers['Content-Type'], 'video/mp4')
        self.assertEqual(body, MP4)
        self.assertEqual(self.request('DELETE', path)[0], 204)
        self.assertEqual(self.request('GET', path)[0], 404)
        self.assertEqual(self.request('GET', path + '/file')[0], 404)

    def test_http_file_token_cannot_be_replayed_unboundedly(self):
        job = self.store.submit(URL, 'test-client')
        self.store.queue.join()
        route = '/v1/jobs/' + job['id'] + '/file'
        for forwarded_ip in ('8.8.8.8', '1.1.1.1'):
            status, _, body = self.request('GET', route, headers={'X-Forwarded-For': forwarded_ip})
            self.assertEqual(status, 200)
            self.assertEqual(body, MP4)
            # The reader needs a moment to finish.
            stop = time.monotonic() + 2
            while self.store.jobs[job['id']]['_readers'] and time.monotonic() < stop:
                time.sleep(.01)
        for _ in range(3):
            self.assertEqual(self.request('GET', route)[0], 404)
        self.assertEqual(self.request('DELETE', '/v1/jobs/' + job['id'])[0], 204)
        self.assertEqual(cached_files(self.store), [])

    def test_cors_exact_and_host_protection(self):
        self.assertLessEqual({'https://jitteryy.github.io', 'https://hitori-cut.pages.dev'}, s.ORIGINS)
        for origin in s.ORIGINS:
            status, headers, _ = self.request('GET', '/health', headers={'Origin': origin})
            self.assertEqual((status, headers['Access-Control-Allow-Origin']), (200, origin))
        for origin in ('https://evil.test', 'null', 'https://jitteryy.github.io.evil.test',
                       'https://other.pages.dev', 'https://hitori-cut.pages.dev.evil.test',
                       'https://trial.hitori-cut.pages.dev', 'http://hitori-cut.pages.dev',
                       'http://localhost:5173', 'http://localhost:8789/'):
            status, headers, _ = self.request('GET', '/health', headers={'Origin': origin})
            self.assertEqual(status, 403)
            self.assertNotIn('Access-Control-Allow-Origin', headers)
        self.assertEqual(self.request('GET', '/health', headers={'Host': 'evil.test'})[0], 403)
        self.assertEqual(self.request('OPTIONS', '/v1/import', headers={
            'Origin': 'http://localhost:8789', 'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'content-type'})[0], 204)
        self.assertEqual(self.request('OPTIONS', '/v1/import', headers={
            'Origin': 'http://localhost:8789', 'Access-Control-Request-Method': 'POST',
            'Access-Control-Request-Headers': 'authorization'})[0], 403)

    def test_bad_api_requests(self):
        for body in ('not json', '[]', '{}', '{"url":42}', '{"url":"https://evil.test"}'):
            self.assertEqual(self.request('POST', '/v1/import', body,
                                         {'Content-Type': 'application/json'})[0], 400)
        self.assertEqual(self.request('POST', '/v1/import', 'x' * 8193,
                                     {'Content-Type': 'application/json'})[0], 413)
        self.assertEqual(self.request('POST', '/v1/import', '{}')[0], 415)
        self.assertEqual(self.request('GET', '/v1/jobs/../../etc/passwd')[0], 404)
        self.assertEqual(self.request('GET', '/health?x=1')[0], 404)
        with self.assertRaises(ValueError):
            s.Server(('0.0.0.0', 0), self.store)


if __name__ == '__main__':
    unittest.main()
