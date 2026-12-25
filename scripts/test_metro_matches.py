import json
import struct
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import metro_index as m
import metro_matches as w
from test_metro_index import NOW, FakeJudge, card, run

LENGTH = 900


def long_card(i=1, **fields):
    return card(i, duration=LENGTH, **fields)


def recording(overlay, game=lambda share: 90, ratio=16 / 9):
    """`overlay` and `game` give the numbers of the network for every moment, 0 to 1, of the recording."""
    def read(c, count=w.FRAMES, skip=()):
        # The second look falls between the frames of the first one.
        times = [round(c['duration'] * (i + (.25 if skip else .5)) / count, 2) for i in range(count)]
        frames = np.zeros((count, m.HEIGHT, m.WIDTH, 3), np.uint8)
        for frame, at in zip(frames, times):
            frame[..., 0], frame[..., 1] = overlay(at / c['duration']), game(at / c['duration'])
        return times, frames, ratio
    return read


ALWAYS = recording(lambda share: 95)


def go(cards, read, matches=None, state=None, seconds=60, now=NOW, **options):
    state = {'whole': cards} | (state or {})
    options = {'weight': lambda link: 181.5, 'alive': lambda item: True} | options
    return w.build(matches or {}, state, FakeJudge(), now, seconds, read=read, **options), state


class MatchTests(unittest.TestCase):
    def test_a_match_with_a_cheat_all_the_way_is_published_like_a_clip(self):
        matches, state = go([long_card()], ALWAYS)
        item, = matches['items']
        self.assertEqual((matches['version'], matches['updated'], item['id'], item['d'], item['x'], item['b']), (2, NOW, long_card()['id'], LENGTH, 1.78, 181.5))
        self.assertLessEqual({'t', 'a', 'p', 'n', 's', 'z', 'c', 'f', 'r', 'm', 'v'}, set(item))
        self.assertNotIn('?', item['p'])
        self.assertEqual((len(item['m']), state['whole'], state['checked']), (12, [], [item['id'][2:]]))
        self.assertGreater(item['m'][-1], .9 * LENGTH)

    def test_what_is_not_a_whole_match_with_a_cheat_stays_out(self):
        for name, read in {'no cheat': recording(lambda share: 5),
                           'one fight with a cheat': recording(lambda share: 95 if .4 < share < .75 else 5),
                           'a cheat now and then': recording(lambda share: 95 if int(share * 96) % 8 == 0 else 5),
                           'half of it is menus': recording(lambda share: 95, lambda share: 95 if share < .55 else 20),
                           'upright picture': recording(lambda share: 95, ratio=.56)}.items():
            matches, state = go([long_card()], read)
            self.assertEqual((name, matches['items'], state['whole'], len(state['checked'])), (name, [], [], 1))

    def test_a_long_recording_is_looked_at_closely_only_after_a_hint(self):
        for overlay, expected in (5, [(24, 0)]), (95, [(24, 0), (72, 24)]):
            calls = []

            def read(c, count=w.FRAMES, skip=()):
                calls.append((count, len(skip)))
                return recording(lambda share: overlay)(c, count, skip)
            go([long_card()], read)
            self.assertEqual(calls, expected)

    def test_time_and_failures_leave_work_for_the_next_round(self):
        def broken(*_):
            struct.unpack('>I', b'')
        cards = [long_card(1), long_card(2)]
        self.assertEqual(go(cards, ALWAYS, seconds=-1)[1]['whole'], cards)
        _, state = go(cards, broken)
        self.assertEqual((state['whole'], state['wholeRetries']), (cards, {c['id']: 1 for c in cards}))
        for _ in range(2):
            _, state = go(state['whole'], broken, state=state)
        self.assertEqual((state['whole'], state['wholeRetries'], len(state['checked'])), ([], {}, 2))

    def test_known_matches_stay_until_their_file_is_gone(self):
        matches, state = go([long_card(1)], ALWAYS)
        again, state = go([long_card(1)], lambda *_: self.fail('opened'), matches, state, now=NOW + 60)
        self.assertEqual((again['items'][0]['n'], again['checked'], len(again['rounds'])), (NOW, 1, 2))
        once, _ = go([], ALWAYS, again, alive=lambda item: False)
        self.assertEqual(len(once['items']), 1, 'one refusal is no proof')
        self.assertEqual(go([], ALWAYS, once, alive=lambda item: False)[0]['items'], [])

    def test_servers_that_refuse_everything_do_not_empty_a_short_list(self):
        matches, state = go([long_card(1)], ALWAYS)
        clips = [{'id': 'another clip'}]
        for _ in range(3):
            matches, state = go([], ALWAYS, matches, state, alive=lambda item: False, others=clips)
        self.assertEqual(len(matches['items']), 1)
        for _ in range(2):
            matches, state = go([], ALWAYS, matches, state, alive=lambda item: item in clips, others=clips)
        self.assertEqual(matches['items'], [], 'another clip is served, so this one is gone')

    def test_the_newest_clips_of_the_library_tell_whether_the_servers_answer(self):
        with tempfile.TemporaryDirectory() as name, patch.object(m, 'Judge'), patch.object(w, 'build', return_value={'rounds': [[NOW, 0, 0, 0]], 'items': []}) as build:
            Path(name, 'state.json').write_text('{"whole": []}')
            Path(name, 'library.json').write_text(json.dumps({'items': [{'id': n} for n in range(20)]}))
            w.main(Path(name))
        self.assertEqual([item['id'] for item in build.call_args.kwargs['others']], list(range(12, 20)))

    def test_a_match_refused_by_a_person_never_comes_back(self):
        matches, state = go([long_card(1)], ALWAYS)
        with patch.object(m, 'REFUSED', {long_card(1)['id']}):
            again, state = go([long_card(1)], lambda *_: self.fail('opened'), matches, state | {'checked': []})
        self.assertEqual((again['items'], state['whole']), ([], []))

    def test_a_person_can_check_what_was_accepted(self):
        with tempfile.TemporaryDirectory() as folder:
            go([long_card(1), long_card(2)], lambda c, *more: (ALWAYS if c['id'] == long_card(1)['id'] else recording(lambda share: 5))(c, *more), sheets=folder)
            self.assertEqual([file.name for file in Path(folder).iterdir()], [long_card(1)['id'] + '.jpg'])


class HandOverTests(unittest.TestCase):
    def test_the_search_for_clips_keeps_long_recordings_for_this_one(self):
        cards = [card(1), long_card(2), card(3, duration=2500), long_card(4, title='#地铁逃生 视频巡查')]
        library, state = run(cards)
        self.assertEqual(([item['id'] for item in library['items']], [c['id'] for c in state['whole']]), ([card(1)['id']], [card(2)['id']]))
        matches, state = go(state['whole'], ALWAYS, state=state)
        self.assertEqual(len(matches['items']), 1)
        _, state = run(cards, library, state, load=lambda *_: self.fail('opened'))
        self.assertEqual(state['whole'], [], 'a judged recording does not come back')

    def test_a_failed_recording_is_tried_in_three_rounds(self):
        def read(c, *more):
            if c['id'] == long_card(1)['id']:
                raise struct.error('unpack_from requires a buffer of at least 293 bytes')
            return ALWAYS(c, *more)
        library, state, matches = {}, {}, {}
        for count in range(3):
            # As in the workflow: the search for clips comes first in every round.
            library, state = run([] if count else [long_card(1), long_card(2)], library, state)
            matches, state = go(state['whole'], read, matches, state)
            self.assertEqual(len(state['whole']), count < 2)
        self.assertEqual(([item['id'] for item in matches['items']], len(state['checked'])), ([long_card(2)['id']], 2))


if __name__ == '__main__':
    unittest.main()
