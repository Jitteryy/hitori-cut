import http.client
import json
import threading
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch

import kuaishou_service as ks


ID = '3x94b7dwqeree8s'
CARD = {'logPid': '12345', 'photoTitle': 'highlights #PUBG #PUBG', 'userNickName': 'author',
        'durationMls': 8900,
        'photoViewUrl': [{'url': 'https://example.invalid/x?clientCacheKey=' + ID + '_ccc.jpg&k=1'}],
        'mainUrl': [{'url': 'https://example.invalid/y?clientCacheKey=' + ID + '_b.mp4'}]}


def page(cards):
    return '<script>window.INIT_STATE = ' + json.dumps({'public': {'photoList': cards}}) + ' </script>'


class DiscoveryTests(unittest.TestCase):
    def test_cards_require_consistent_public_ids_and_never_emit_media_urls(self):
        self.assertEqual(ks.discovery_items(page([dict(CARD, mainUrl=[]), CARD, CARD])), [{
            'id': ID, 'url': 'https://www.kuaishou.com/short-video/' + ID, 'title': CARD['photoTitle'],
            'author': 'author', 'duration': 8.9, 'tags': ['PUBG']}])
        for body in ('<html>login</html>', '<script>window.INIT_STATE = []',
                     page([dict(CARD, photoTitle='\udfff')]), page([dict(CARD, mainUrl=[])])):
            with self.assertRaises(ks.ImportFailure):
                ks.discovery_items(body)

    def test_preview_only_from_matching_safe_main_url(self):
        sample = 'https://txmov2.a.kwimgs.com/upic/2026/clip.mp4?clientCacheKey=' + ID + '_b.mp4'
        for unsafe in (sample.replace('https:', 'http:'), sample.replace('.com/', '.com:443/'),
                       sample.replace('.com/', '.com.example/'), sample.replace('txmov2.', 'user@'),
                       sample.replace('/upic/', '/outside/'), sample.replace('/upic/', '/upic/../'),
                       sample.replace(ID, '3xtb62gc3qmxnc2'), sample + '#fragment',
                       sample + '&clientCacheKey=' + ID + '.mp4'):
            card = dict(CARD, mainUrl=[{'url': unsafe}, *CARD['mainUrl']])
            self.assertNotIn('preview', ks.discovery_items(page([card]))[0])
        card = dict(CARD, mainUrl=[*CARD['mainUrl'], {'url': sample}])
        self.assertEqual(ks.discovery_items(page([card]))[0]['preview'], sample)

    def test_cache_and_error_retry_are_bounded(self):
        cache, net = ks.Discovery(), Mock()
        net.discovery_page.return_value = page([CARD])
        with patch.object(ks.time, 'monotonic', return_value=100) as clock:
            cache.get(0, net)
            cache.get(0, net)
            self.assertEqual(net.discovery_page.call_count, 1)
            self.assertEqual(net.discovery_page.call_args.args, (0, 115))
            clock.return_value = 701
            net.discovery_page.return_value = 'no cards'
            with self.assertRaises(ks.ImportFailure):
                cache.get(0, net)
            with self.assertRaises(ks.AdmissionFailure):
                cache.get(0, net)
            self.assertEqual(net.discovery_page.call_count, 2)
            cache.active = True
            with self.assertRaises(ks.AdmissionFailure):
                cache.get(1, net)
            self.assertEqual(net.discovery_page.call_count, 2)

    def test_fixed_destinations_and_no_discovery_redirects(self):
        net = ks.Network()
        self.addCleanup(net.close)
        with patch.object(ks, 'public_addresses', return_value=['93.184.216.34']) as dns, \
                patch.object(ks, 'PinnedHTTPSConnection') as conn:
            with self.assertRaises(ks.ImportFailure):
                net.open('https://example.invalid/', False, 100, discovery=True)
            dns.assert_not_called()
            conn.return_value.getresponse.return_value.status = 302
            with self.assertRaises(ks.ImportFailure):
                net.discovery_page(0, ks.time.monotonic() + 10)
            dns.assert_called_once_with('semlp-partner.kuaishou.com')
            self.assertEqual(conn.call_count, 1)
            with self.assertRaises(ks.ImportFailure):
                ks.validate_url(ks.DISCOVER_URLS[0])

    def test_feed_rotates_without_a_client_and_recovers_from_bad_results(self):
        cache, net, stop = ks.Discovery(), Mock(), Mock()
        stop.is_set.side_effect = [False] * 10 + [True]
        net.discovery_page.side_effect = ['unavailable'] + [page([CARD])] * 9
        cache.collect(net, stop)
        start = len(ks.BASE_TOPICS)
        self.assertEqual([c.args[0] for c in net.discovery_page.call_args_list], list(range(start, start + 10)))
        self.assertEqual(stop.wait.call_count, 10)
        self.assertEqual(cache.snapshot(0)['items'], ks.discovery_items(page([CARD])))
        self.assertEqual(len(set(ks.DISCOVER_URLS)), len(ks.DISCOVER_URLS))

    def test_feed_delta_deduplicates_bounds_and_expires(self):
        cache = ks.Discovery()
        with patch.object(ks.time, 'monotonic', return_value=100) as clock, patch.object(ks, 'FEED_CAPACITY', 2):
            cache._publish([{'id': 'a', 'preview': '1'}, {'id': 'b'}], 100)
            before = cache.snapshot(0)
            self.assertEqual([x['id'] for x in before['items']], ['b', 'a'])
            self.assertEqual(cache.snapshot(before['revision'])['items'], [])
            cache._publish([{'id': 'a', 'preview': '2'}], 100)
            self.assertEqual(cache.snapshot(before['revision'])['items'], [{'id': 'a', 'preview': '2'}])
            cache._publish([{'id': 'c'}], 100)
            self.assertEqual(cache.snapshot(0)['items'], [{'id': 'c'}, {'id': 'b'}])
            clock.return_value += ks.FEED_TTL
            self.assertEqual(cache.snapshot(0)['items'], [])

    def test_loopback_http_contract(self):
        net = Mock()
        net.discovery_page.return_value = page([CARD])
        srv = ks.Server(('127.0.0.1', 0), SimpleNamespace(network=net))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        self.addCleanup(srv.server_close)
        self.addCleanup(srv.shutdown)

        def get(query, headers=None):
            conn = http.client.HTTPConnection('127.0.0.1', srv.server_port, timeout=2)
            try:
                conn.request('GET', '/api/kuaishou/discover' + query, headers=headers or {})
                res = conn.getresponse()
                return res.status, json.loads(res.read())
            finally:
                conn.close()
        self.assertEqual(get('?variant=0', {'Origin': 'https://elsewhere.test'})[0], 403)
        for bad in ('?variant=8', '?variant=-1', '?variant=0&variant=1', '?url=https://elsewhere.test'):
            self.assertEqual(get(bad)[0], 400)
        for bad in ('?feed=1&since=-1', '?feed=1&since=0&variant=1', '?feed=1&url=x'):
            self.assertEqual(get(bad)[0], 400)
        self.assertEqual(get('?feed=1')[1]['items'], [])
        net.discovery_page.assert_not_called()
        self.assertEqual(get('?variant=7'), (200, {'items': ks.discovery_items(page([CARD]))}))
        status, feed = get('?feed=1')
        self.assertEqual(status, 200)
        self.assertEqual(feed['items'], ks.discovery_items(page([CARD])))
        self.assertEqual(get('?feed=1&since=' + str(feed['revision']))[1]['items'], [])
        self.assertEqual(net.discovery_page.call_count, 1)
        net.discovery_page.return_value = ''
        self.assertEqual(get('?variant=3')[0], 502)
        self.assertEqual(get('?variant=3')[0], 429)
