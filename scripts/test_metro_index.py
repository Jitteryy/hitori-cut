import json
import unittest
from unittest.mock import Mock

import numpy as np
import metro_index as m


def card(i=1):
    key = f'3x{i:013d}'
    return dict(id=key, duration=80, title='#地铁逃生 #地铁逃生ios改文件',
                preview=f'https://cdn.kwimgs.com/upic/a.mp4?clientCacheKey={key}.mp4')


def scope(dx, halo=True):
    frame = np.zeros((400, 768, 3), np.uint8)
    gold = (80, 203, 255)
    m.cv2.circle(frame, (384, 200), 174, gold, 45)
    if halo:
        m.cv2.circle(frame, (384, 200), 100, (5, 12, 255), -1)
    m.cv2.ellipse(frame, (384+dx, 200), (12, 32), 0, 0, 360, gold, -1)
    return frame


class MetroTests(unittest.TestCase):
    def test_caption_is_not_a_verdict(self):
        self.assertGreater(m.priority(card()), 0)
        for title in ('PUBG ESP gameplay', '地铁逃生 改文件 教程', '地铁逃生 透视 巡查',
                      '地铁逃生 透视 后期PS', '地铁逃生 外挂 训练场', 'Metro Royale ESP replay'):
            self.assertEqual(m.priority(dict(card(), title=title)), 0)
        self.assertFalse(m.priority(dict(card(), preview=card(2)['preview'])))

    def test_plain_metro_captions_get_scanned_after_stronger_hints(self):
        plain = dict(card(2), title='#PUBG地铁逃生')
        sample = Mock(return_value=None)
        out = m.build([plain, card()], {'checked': [card()['id']]}, set(), sample)
        self.assertEqual(out['checked'], [card()['id'], plain['id']])
        self.assertEqual(out['matches'], {})
        m.build([plain, card()], out, set(), sample)
        self.assertEqual(sample.call_count, 2)

    def test_portrait_repost_preserves_moving_scope_evidence(self):
        def frame(dx):
            vertical = np.zeros((1366, 768, 3), np.uint8)
            vertical[467:899] = m.cv2.resize(scope(dx), (768, 432))
            return m.gameplay_frame(vertical)
        self.assertEqual(m.detect((i/4, frame(i*6)) for i in range(5)), ['glow', 0])
        self.assertIsNone(m.detect((i/4, frame(0)) for i in range(5)))

    def test_repeated_motion_and_distinct_halo(self):
        self.assertEqual(m.detect((i/4, scope(6*i)) for i in range(5)), ['glow', 0])
        self.assertIsNone(m.detect((i/4, scope(0)) for i in range(5)))
        self.assertIsNone(m.detect((i/4, scope(6*i, i == 1)) for i in range(5)))

    def test_background_scan_persists_only_evidence_and_retries_errors(self):
        cards = [card(i) for i in range(5)]
        def sample(item):
            if item == cards[2]:
                raise OSError()
            return ['glow', 1.25] if item == cards[1] else None
        out = m.build(cards, {}, {cards[0]['id']}, sample)
        self.assertEqual(out['matches'], {cards[1]['id']: ['glow', 1.25, 80]})
        self.assertNotIn('https:', json.dumps(out))
        self.assertEqual(out['failed'], 1)
        retry = Mock(return_value=None)
        again = m.build(cards, out, {cards[0]['id']}, retry)
        retry.assert_called_once_with(cards[2])
        self.assertEqual(again['matches'], out['matches'])
        self.assertEqual(again['failed'], 0)
