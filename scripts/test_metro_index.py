import json
import random
import struct
import subprocess
import sys
import tempfile
import unittest
from itertools import cycle
from pathlib import Path
from unittest.mock import patch

import numpy as np
import metro_index as m
import metro_queries as q
import test_kuaishou_frames as files

NOW = 1_800_000_000
# The real number would only make the tests slower, and the real list of accepted clips would join every round.
m.QUERIES, m.ACCEPTED = 1200, {}


def card(i=1, **fields):
    key = f'3x{i:013d}'
    return dict(id=key, duration=30, title='#地铁逃生 科技实战', author='小陈',
                preview=f'https://cdn.kwimgs.com/upic/{i}.mp4?tag=1&clientCacheKey={key}.mp4') | fields


def look(overlay=.9, metro=.9, fight=.9, patrol=.1, style=(1, 0), area=.02):
    return dict(overlay=overlay, metro=metro, fight=fight, patrol=patrol, style=np.array(style, np.float32), area=area)


class FakeJudge(m.Judge):
    """Decides by the first pixel of every frame instead of a network."""

    def __init__(self):
        self.settings = {'overlay': .6, 'strong': .6, 'metro': .5, 'fight': .4, 'patrol': .5}
        self.references = np.array([[1, 0], [0, 1]], np.float32)
        self.centre = np.zeros(2, np.float32)

    def look(self, frames):
        return [look(overlay=frame[0, 0, 0] / 100, metro=frame[0, 0, 1] / 100) for frame in frames]


def clip(overlay, metro=90, count=m.FRAMES):
    frames = np.zeros((count, m.HEIGHT, m.WIDTH, 3), np.uint8)
    frames[..., 0], frames[..., 1] = overlay, metro
    return [i * 2. for i in range(count)], frames, 16 / 9


def run(cards, library=None, state=None, load=None, alive=lambda item: True, find=None, seconds=60, now=NOW):
    return m.build(library or {}, state or {}, FakeJudge(), now, seconds, random.Random(3),
                   find or (lambda query: []), lambda: cards, load or (lambda card, *more: clip(90)), alive)


class VerdictTests(unittest.TestCase):
    times = [float(i) for i in range(12)]

    def verdict(self, looks):
        return FakeJudge().verdict(self.times[:len(looks)], looks)

    def test_visible_overlay_in_a_metro_fight_is_accepted_with_its_moments(self):
        result = self.verdict([look(.1)] * 4 + [look(.9)] * 4 + [look(.1)] * 4)
        self.assertEqual((result['s'], result['c'], result['r'], result['m']), (90, 33, 100, [4, 5, 6, 7]))
        self.assertEqual((result['v'], result['z']), ('fwA=', 20))

    def test_moments_are_spread_over_the_whole_clip(self):
        moments = FakeJudge().verdict(range(36), [look()] * 36)['m']
        self.assertEqual((len(moments), moments[0], moments[-1]), (12, 0, 35))

    def test_a_doubtful_frame_is_never_the_first_moment(self):
        result = self.verdict([look(.65)] * 2 + [look(.1)] * 5 + [look(.9)] * 5)
        self.assertEqual((result['c'], result['m']), (58, [7, 8, 9, 10, 11]))

    def test_likeness_ignores_what_all_overlays_have_in_common(self):
        judge = FakeJudge()
        judge.references, judge.centre = np.array([[0, 1]], np.float32), np.array([.9, 0], np.float32)
        likeness = [judge.verdict(self.times, [look(style=(.98, y))] * 12)['r'] for y in (.2, -.2)]
        self.assertGreater(likeness[0], 80)
        self.assertEqual(likeness[1], 0)

    def test_ordinary_gameplay_other_games_and_talk_are_rejected(self):
        self.assertIsNone(self.verdict([look(.1)] * 12))
        self.assertIsNone(self.verdict([look(metro=.1)] * 12))
        self.assertIsNone(self.verdict([look(fight=.1)] * 12))

    def test_players_painted_by_the_report_review_are_not_a_cheat(self):
        self.assertIsNone(self.verdict([look(patrol=.9)] * 12))
        self.assertIsNone(self.verdict([look(.1)] * 6 + [look(patrol=.9)] * 6))
        self.assertIsNotNone(self.verdict([look(.1, patrol=.9)] * 6 + [look()] * 6))

    def test_a_few_odd_frames_or_too_few_frames_prove_nothing(self):
        self.assertIsNone(self.verdict([look(.99)] + [look(.1)] * 11))
        self.assertIsNone(FakeJudge().verdict(range(36), [look(.99)] * 5 + [look(.1)] * 31))
        self.assertIsNone(self.verdict([look()] * 3))


class LibraryTests(unittest.TestCase):
    def test_captions_order_the_check_but_never_decide(self):
        plain = card(1, title='随便玩玩', author='')
        bait = card(2, title='#地铁逃生 透视 绘制 外挂 科技 实战')
        library, state = run([plain, bait], load=lambda c, *more: clip(90 if c is plain else 5))
        self.assertEqual([item['id'] for item in library['items']], [plain['id']])
        self.assertEqual(len(state['checked']), 2)
        self.assertGreater(m.priority(bait), m.priority(plain))

    def test_library_keeps_a_permanent_preview_link_and_old_hits(self):
        first, state = run([card(1)])
        item = first['items'][0]
        self.assertEqual(item['p'], 'https://cdn.kwimgs.com/upic/1.mp4')
        self.assertEqual((item['t'], item['a'], item['d'], item['n'], item['x']), ('#地铁逃生 科技实战', '小陈', 30, NOW, 1.78))
        second, state = run([card(1), card(2)], first, state, now=NOW + 3600,
                            load=lambda c, *more: self.fail('checked twice') if c['id'] == item['id'] else clip(90))
        self.assertEqual([x['id'] for x in second['items']], [card(1)['id'], card(2)['id']])
        self.assertEqual(second['checked'], 2)
        self.assertEqual([row[1:] for row in second['rounds']], [[m.QUERIES, 1, 1], [m.QUERIES, 1, 1]])

    def test_failed_clips_are_retried_three_times_then_forgotten(self):
        def broken(c, *more):
            raise OSError()
        library, state = {}, {}
        for attempt in range(3):
            self.assertEqual(state.get('checked', []), [])
            library, state = run([card(1)] if not attempt else [], library, state, broken)
            self.assertEqual(len(state['backlog']), attempt < 2)
        self.assertEqual((state['checked'], state['retries']), ([card(1)['id'][2:]], {}))

    def test_a_failed_clip_is_tried_in_three_rounds(self):
        good = files.movie(files.FramesTests.samples, [0])
        at = good.index(b'avcC') + 9
        changed = good[:at] + b'\xff' + good[at + 1:]

        def load(c, *more):
            if c['id'] != card(2)['id']:
                return clip(90)
            with files.serve(changed):
                return m.clip_frames(c)
        with self.assertRaises(struct.error):
            load(card(2))
        library, state = run([card(1), card(2), card(3)], load=load)
        self.assertEqual([item['id'] for item in library['items']], [card(1)['id'], card(3)['id']])
        self.assertEqual([c['id'] for c in state['backlog']], [card(2)['id']])
        for _ in range(2):
            library, state = run([], library, state, load)
        self.assertEqual((state['backlog'], len(state['checked'])), ([], 3))

    def test_unfinished_work_moves_to_the_next_round(self):
        _, state = run([card(1), card(2)], seconds=0)
        self.assertEqual([c['id'] for c in state['backlog']], [card(1)['id'], card(2)['id']])
        library, state = run([], state=state)
        self.assertEqual((len(library['items']), state['backlog']), (2, []))

    def test_total_outage_keeps_the_previous_library(self):
        def broken(c, *more):
            raise OSError()
        with self.assertRaises(RuntimeError):
            run([card(i) for i in range(30)], load=broken)

    def test_deleted_clips_leave_the_library_but_an_outage_does_not_empty_it(self):
        library, state = run([card(1), card(2)])
        for hour in 1, 2:
            library, state = run([], library, state, alive=lambda item: item['id'] != card(1)['id'], now=NOW + hour * 3600)
        self.assertEqual([item['id'] for item in library['items']], [card(2)['id']])
        with patch.object(m.http.client.HTTPSConnection, 'request', side_effect=OSError()):
            self.assertIsNone(m.still_public(library['items'][0]), 'no answer says nothing')

    def test_a_server_that_refuses_once_takes_no_clip_away(self):
        def refuse(item):
            return item['id'] != card(1)['id']
        library, state = run([card(1), card(2)])
        for hour, alive in enumerate((refuse, lambda item: True, refuse), 1):
            library, state = run([], library, state, alive=alive, now=NOW + hour * 3600)
            self.assertEqual(len(library['items']), 2, 'a second refusal counts only right after the first one')

    def test_a_refused_clip_is_asked_for_again_in_the_very_next_round(self):
        rows = [{'id': card(i)['id'], 't': '', 'd': 30, 'p': f'https://cdn.kwimgs.com/upic/{i}.mp4', 'n': NOW} for i in range(200)]
        library = {'items': rows}
        for hour in 1, 2:
            library, _ = run([card(999)], library, alive=lambda item: item['id'] != card(0)['id'], now=NOW + hour * 3600)
        self.assertEqual([len(library['items']), card(0)['id'] in {item['id'] for item in library['items']}], [200, False])

    def test_servers_that_refuse_the_runner_do_not_empty_the_library(self):
        library, state = run([card(i) for i in range(1, 11)])
        for hour in range(1, 4):
            library, state = run([], library, state, alive=lambda item: False, now=NOW + hour * 7200)
        self.assertEqual([len(library['items']), sum('g' in item for item in library['items'])], [10, 0])

    def test_an_outage_is_recognised_in_a_short_list_with_marks_too(self):
        rows = [{'id': card(i)['id']} | ({'g': NOW} if i < 2 else {}) for i in range(5)]
        self.assertFalse(m.vanished(rows, lambda item: False, NOW + 7200))
        self.assertEqual(['g' in row for row in rows], [True, True, False, False, False])

    def test_more_than_a_quarter_of_the_answers_is_an_outage(self):
        def ask(refused, marked=0, silent=0, served=30):
            rows = [{'id': card(i)['id']} | ({'g': NOW} if i < marked else {}) for i in range(marked + refused + served + silent)]
            answers = {row['id']: False if i < marked + refused else True if i < marked + refused + served else None for i, row in enumerate(rows)}
            gone = m.vanished(rows, lambda item: answers[item['id']], NOW + 7200)
            return len(gone), sum(row.get('g') == NOW + 7200 for row in rows)
        self.assertEqual((ask(10), ask(11), ask(11, silent=20)), ((0, 10), (0, 0), (0, 0)))
        self.assertEqual(ask(5, marked=12), (12, 5), 'clips with a mark were expected to be refused')
        self.assertEqual(ask(0, marked=14, silent=43, served=0), (0, 0), 'nobody was served, so nothing speaks for a deletion')

    def test_only_a_clear_answer_changes_what_is_known_of_a_clip(self):
        rows = [{'id': card(i)['id']} for i in range(40)]
        rows[0]['g'] = rows[1]['g'] = NOW
        # Everybody else is refused, the first clip is served and the second one gets no answer.
        self.assertFalse(m.vanished(rows, lambda item: {rows[0]['id']: True, rows[1]['id']: None}.get(item['id'], False), NOW + 7200))
        self.assertEqual([i for i, row in enumerate(rows) if 'g' in row], [1])
        # A line that fails for most of them hides how many of the others were refused.
        self.assertFalse(m.vanished(rows, lambda item: False if item['id'] in {row['id'] for row in rows[1:11]} else None, NOW + 14400))
        for status, public in (206, True), (200, True), (403, False), (404, False), (410, False), (429, None), (503, None):
            with patch.object(m.http.client, 'HTTPSConnection') as connection:
                connection.return_value.getresponse.return_value.status = status
                self.assertIs(m.still_public({'p': 'https://cdn.kwimgs.com/upic/1.mp4'}), public, status)

    def test_a_deleted_clip_may_come_back_under_a_new_address(self):
        library, state = run([card(1), card(2)])
        for hour in 1, 2:
            library, state = run([], library, state, alive=lambda item: item['id'] != card(1)['id'], now=NOW + hour * 3600)
        self.assertEqual(state['checked'], [card(2)['id'][2:]])
        moved = card(1, preview=card(1)['preview'].replace('/upic/1.', '/upic/new.'))
        library, _ = run([moved], library, state)
        self.assertEqual({item['id']: item['p'] for item in library['items']}[card(1)['id']], 'https://cdn.kwimgs.com/upic/new.mp4')

    def test_a_clip_refused_by_a_person_leaves_the_library_and_never_comes_back(self):
        library, state = run([card(1), card(2)])
        with patch.object(m, 'REFUSED', {card(1)['id'], card(3)['id']}):
            library, state = run([card(1), card(3)], library, state | {'checked': []}, load=lambda *a: self.fail('opened'))
        self.assertEqual([item['id'] for item in library['items']], [card(2)['id']])
        self.assertTrue(m.REFUSED and all(m.TOKEN.fullmatch(key) for key in m.REFUSED))

    def test_unusable_cards_are_never_opened(self):
        bad = [card(1, duration=4), card(2, duration=481), card(3, preview=card(4)['preview']), card(5, preview='https://evil.test/a.mp4'),
               card(6, title='#地铁逃生 视频巡查 外挂'), card(7, author='猎鹰巡查员'), card(8, title='#地铁跑酷 新皮肤'), {'id': 'x', 'title': 'x'}]
        library, state = run(bad, load=lambda *a: self.fail('opened'))
        self.assertEqual((library['items'], state['checked']), ([], []))
        self.assertTrue(m.eligible(card(title='#PUBG地铁逃生 #王者荣耀 直装')))

    def test_a_hint_of_an_overlay_triggers_a_denser_second_look(self):
        calls = []

        def load(c, count=m.FRAMES, skip=()):
            calls.append((count, len(skip)))
            return clip(40) if not skip else ([t + 1 for t in clip(0)[0]], *clip(90)[1:])
        library, _ = run([card(1)], load=load)
        self.assertEqual(calls, [(m.FRAMES, 0), (m.DETAIL, m.FRAMES)])
        self.assertEqual(library['items'][0]['c'], 50)


class SearchTests(unittest.TestCase):
    def test_hits_are_credited_to_the_query_that_found_them(self):
        def find(query):
            return [card(1), card(2)] if query == first else [card(3)]
        first = q.plan({}, [], NOW, m.QUERIES, random.Random(3))[0]
        _, state = run([], find=find, load=lambda c, *more: clip(90 if c['id'] == card(1)['id'] else 5))
        self.assertEqual(state['queries'][first], [1, NOW, 2, 1, 1])
        self.assertEqual(sum(row[3] for row in state['queries'].values()), 1)

    def test_a_cheat_in_another_mode_is_only_a_lead_to_its_author(self):
        library, state = run([card(1, author='枪王'), card(2, author='路人', title='#地铁逃生 日常')],
                             load=lambda c, *more: clip(90, metro=10) if c['id'] == card(1)['id'] else clip(5))
        self.assertEqual((library['items'], list(state['leads'])), ([], [card(1)['id']]))
        asked = []
        run([], library, state, find=lambda query: asked.append(query) or [], now=NOW + 60)
        self.assertTrue(any(query.startswith('枪王') for query in asked))
        self.assertFalse(any(query.startswith('路人') for query in asked))

    def test_people_who_post_cheats_are_asked_for_by_name_in_the_same_round(self):
        asked = []

        def find(query):
            asked.append(query)
            return [card(2, author='路人', title='#地铁逃生 日常'), card(3, author='夜猫', title='#地铁逃生 透视'), card(4, author='老师', title='辅助线绘制')] if len(asked) == 1 else []
        _, state = run([], find=find, load=lambda c, *more: clip(5))
        self.assertLess(asked.index('夜猫 地铁逃生'), m.WAVE + 5)
        self.assertNotIn('老师 地铁逃生', asked)
        self.assertEqual([m.poster(card(author=name, title=title)) for name, title in (('夜猫', '#地铁逃生 透视'), ('路人', '#地铁逃生 日常'), ('老师', '辅助线绘制'), ('卖家', '地铁逃生 绘制教程'))],
                         [{'夜猫 地铁逃生': m.CHEATER}, {'路人 地铁逃生': m.PLAYER}, {}, {'卖家 地铁逃生': m.PLAYER}])
        self.assertEqual((len(asked), len(set(asked)), state['people']), (m.QUERIES, m.QUERIES, {}))

    def test_names_leave_room_for_other_questions_and_wait_for_the_next_round(self):
        people, asked = {q.person(f'夜猫{i}'): 1 + (i == 1500) for i in range(2000)}, []
        m.ask(q.plan({}, [], NOW, m.QUERIES, random.Random(3)), people, {}, float('inf'), lambda query: asked.append(query) or [], list, lambda c: True)
        self.assertEqual((len(asked), len(set(asked) & set(people))), (m.QUERIES, m.QUERIES // 2))
        self.assertIn('夜猫1500 地铁逃生', asked[:3], 'the busiest first')
        _, state = run([card(1, title='x')], state={'people': people, 'queries': {'夜猫7 地铁逃生': [1, NOW, 0, 0, 0]}}, seconds=0)
        self.assertEqual(len(state['people']), 1999)

    def test_tags_of_good_clips_are_mixed_with_other_words(self):
        good = [{'t': '#地铁逃生 #日常素材更新 直装'}, {'t': '#日常素材更新'}, {'t': '#今天一穿四了吗 #和平精英'}]
        picks = q.tagged({'日常素材更新': [1, NOW, 5, 1, 1]}, good, 200, random.Random(1))
        often, seldom = ([query for query in picks if query.startswith(tag)] for tag in ('日常素材更新', '今天一穿四了吗'))
        self.assertEqual((len(picks), len(often) + len(seldom), len(set(picks))), (200, 200, 200), 'the names of the game are no tags')
        self.assertGreater(len(often), 1.5 * len(seldom))
        self.assertNotIn('日常素材更新', picks, 'asked already')
        self.assertEqual(q.tagged({}, [{'t': '1'}], 200, random.Random(1)), [])
        asked, plan = [], q.plan({}, [], NOW, m.QUERIES, random.Random(3))
        m.ask(plan, {}, {}, float('inf'), lambda query: asked.append(query) or [], list, lambda c: True, picks)
        self.assertEqual((len(asked), len(set(asked) & set(picks))), (m.QUERIES, 200))

    def test_the_search_ends_when_there_is_enough_to_look_at(self):
        asked = []

        def find(query):
            asked.append(query)
            return [card(10 * len(asked) + i, title='x') for i in range(6)]
        with patch.object(m, 'ENOUGH', 500):
            m.ask(q.plan({}, [], NOW, m.QUERIES, random.Random(3)), {}, {}, float('inf'), find, list, lambda c: True)
        self.assertEqual(len(asked), m.WAVE)

    def test_a_clip_without_words_goes_first_when_its_author_posts_cheats(self):
        _, state = run([card(1, title='1', author='路人'), card(2, title='1', author='夜猫')], state={'people': {'路人 地铁逃生': m.PLAYER, '夜猫 地铁逃生': m.CHEATER}}, seconds=0)
        self.assertEqual([c['id'] for c in state['backlog']], [card(2)['id'], card(1)['id']])

    def test_a_lesson_with_drawn_lines_leads_nowhere(self):
        lesson, old = card(1, author='数学老师', title='几何辅助线绘制 #初中数学'), {card(9)['id']: {'t': '#cad画图', 'a': 'CAD', 'n': NOW}}
        _, state = run([lesson], state={'leads': old}, load=lambda c, *more: clip(90, metro=10))
        self.assertEqual((state['leads'], len(state['checked'])), ({}, 1))

    def test_a_question_that_shows_the_same_clips_again_rests_longer(self):
        state = {'queries': {'вопрос': [1, 0, 6, 0, 0]}}
        with patch.object(q, 'plan', return_value=['вопрос']):
            for expected in ([2, NOW, 4, 0, 0], [3, NOW, 2, 0, 0]):
                _, state = run([], state=state, find=lambda query: [card(1, title='x')], load=lambda c, *more: clip(5))
                self.assertEqual(state['queries']['вопрос'], expected)
        with patch.object(q, 'shelves', return_value=[]), patch.object(q, 'seeds', return_value=[]):
            self.assertEqual([q.plan(state['queries'], [], NOW + wait, 5, random.Random(1)) for wait in (q.COOLDOWN + 60, q.PAUSE + 60)], [[], ['вопрос']])

    @staticmethod
    def faint(c, *more):
        times, frames, ratio = clip(0)
        frames[:3, ..., 0] = 70
        return times, frames, ratio

    def test_a_doubtful_clip_is_written_down_and_only_a_person_lets_it_in(self):
        library, state = run([card(1)], load=self.faint)
        self.assertEqual((library['items'], list(state['near']), len(state['checked'])), ([], [card(1)['id']], 1))
        library, state = run([], library, state, now=NOW + 60)
        self.assertEqual((library['items'], len(state['near'])), ([], 1))
        with patch.object(m, 'ACCEPTED', {card(1)['id']: {}}):
            library, state = run([], library, state, now=NOW + 120)
        self.assertEqual(([(item['id'], item['n'], item['p']) for item in library['items']], state['near']), ([(card(1)['id'], NOW + 120, 'https://cdn.kwimgs.com/upic/1.mp4')], {}))
        with patch.object(m, 'REFUSED', frozenset([card(1)['id']])):
            self.assertEqual(run([], library, state | {'near': {card(1)['id']: library['items'][0]}}, now=NOW + 180)[1]['near'], {})

    @staticmethod
    def coloured(*colours):
        """A loader of clips in which nothing is drawn, with one patch of colour in every picture."""
        def load(c, *more):
            times, frames, ratio = clip(0)
            for frame, colour in zip(frames, cycle(colours)):
                frame[200:300, 300:420] = colour
            return times, frames, ratio
        return load

    def test_painted_players_are_written_down_for_a_person(self):
        red, blue, green = (255, 45, 75), (50, 40, 255), (40, 255, 40)
        for colour in red, blue, green:
            library, state = run([card(1)], load=self.coloured(colour))
            self.assertEqual((library['items'], list(state['near'])), ([], [card(1)['id']]), colour)
        # The sky, the fog, the loot and a red thing that is gone at once belong to the game.
        for name, colours in dict(sky=[(30, 120, 235)], fog=[(40, 190, 170)], loot=[(255, 210, 40)], gone=[red] + [(0, 0, 0)] * 11).items():
            self.assertEqual(run([card(1)], load=self.coloured(*colours))[1]['near'], {}, name)

    def test_an_accepted_clip_gets_in_although_it_was_turned_down_long_ago(self):
        key, opened = card(1)['id'], []
        with patch.object(m, 'ACCEPTED', {key: {name: value for name, value in card(1).items() if name != 'id'}}):
            library, state = run([], {}, {'checked': [key[2:]]}, load=self.coloured((50, 40, 255)))
            self.assertEqual(([(item['id'], item['t'], item['n']) for item in library['items']], state['near'], library['rounds'][-1][3]), ([(key, card(1)['title'], NOW)], {}, 1))
            library, _ = run([], library, state, load=lambda c, *more: opened.append(c) or clip(0), now=NOW + 60)
        self.assertEqual((len(library['items']), opened), (1, []))

    def test_known_clips_with_the_words_of_cheats_get_one_second_look(self):
        cards, opened, judge = [card(1, title='#地铁逃生 上色'), card(2, title='#地铁逃生 日常'), card(3, title='#地铁逃生 透视')], [], FakeJudge()
        state, plain, paint = {'checked': [c['id'][2:] for c in cards]}, self.coloured((0, 0, 0)), self.coloured((50, 40, 255))
        for again in False, True, True:
            with patch.object(judge, 'look', side_effect=judge.look) as look:
                library, state = m.build({}, state, judge, NOW, 60, random.Random(3), lambda query: [], lambda: cards,
                                         lambda c, *more: opened.append(c['id']) or (plain if c['id'] == card(3)['id'] else paint)(c), lambda item: True, again=again)
            self.assertEqual((library['items'], list(state['near'])), ([], [card(1)['id']] if opened else []))
        self.assertEqual((sorted(opened), look.call_count), ([card(1)['id'], card(3)['id']], 0))
        # Another way to look at a clip makes the earlier second look worthless.
        m.build({}, state | {'rule': m.RULE - 1}, judge, NOW, 60, random.Random(3), lambda query: [], lambda: cards,
                lambda c, *more: opened.append(c['id']) or plain(c), lambda item: True, again=True)
        self.assertEqual(len(opened), 4)

    def test_a_known_clip_without_painted_players_is_not_judged_again(self):
        judge = FakeJudge()
        with patch.object(judge, 'look', side_effect=judge.look) as look:
            m.build({}, {'checked': [card(1)['id'][2:]]}, judge, NOW, 60, random.Random(3), lambda query: [], lambda: [card(1)], lambda c, *more: clip(90), lambda item: True, again=True)
        self.assertEqual(look.call_count, 0)

    def test_the_second_look_asks_about_modified_files_that_rest_longest(self):
        asked, known = [], {'地铁逃生上色': [1, NOW - 10, 0, 0, 0], '地铁逃生 他的文件': [1, NOW - 99, 0, 0, 0], '地铁逃生 主播': [1, 5, 0, 0, 0]}
        m.build({}, {'queries': dict(known)}, FakeJudge(), NOW, 60, random.Random(3), lambda query: asked.append(query) or [], lambda: [card(1)], lambda c, *more: clip(0), lambda item: True, again=True)
        self.assertEqual({query for query in asked if not q.FILES.search(query)}, {q.person(card(1)['author'])}, 'besides them only the people are asked for')
        self.assertGreater(len(asked), 200)
        self.assertEqual(q.files(known, 99999)[-2:], ['地铁逃生 他的文件', '地铁逃生上色'])

    def test_blocked_search_stops_early_and_the_importer_feed_still_works(self):
        asked = []

        def find(query):
            asked.append(query)
            raise OSError()
        library, _ = run([card(1)], find=find)
        self.assertLess(len(asked), 20)
        self.assertEqual(len(library['items']), 1)

    def test_a_search_that_answers_nothing_at_all_is_an_error_not_a_fresh_library(self):
        def find(query):
            raise OSError()
        library, state = run([card(1)])
        with self.assertRaisesRegex(RuntimeError, 'does not answer'):
            run([card(1)], library, state, find=find)

    def test_work_left_over_from_an_earlier_round_does_not_pass_for_a_search(self):
        def silent(query):
            raise OSError()
        _, state = run([card(1), card(2)], seconds=0)
        library, state = run([], {'updated': NOW, 'items': []}, state, find=silent, now=NOW + 7200)
        # The site tells when the search answered last. A page that is open takes only a library with a later time.
        self.assertEqual((len(library['items']), library['updated']), (2, NOW + 1))
        library, state = run([card(1), card(3)], library, state, find=silent, now=NOW + 14400)
        self.assertEqual(library['updated'], NOW + 14400, 'the importer has found something new')
        library, _ = run([], library, state, now=NOW + 21600)
        self.assertEqual(library['updated'], NOW + 21600)

    def test_a_question_without_an_answer_is_not_asked_again_at_once(self):
        def find(query):
            if query == silent:
                raise m.ImportFailure('no clips')
            return [card(1)]
        silent = q.plan({}, [], NOW, m.QUERIES, random.Random(3))[5]
        _, state = run([], find=find)
        self.assertEqual(state['queries'][silent], [1, NOW, 0, 0, 0])
        _, state = run([card(2)], find=lambda query: find(silent))
        self.assertEqual(state['queries'], {}, 'a broken search page says nothing about the questions')

    def test_queries_follow_hits_rest_after_use_and_never_run_out(self):
        items = [{'n': NOW, 't': '小队 1v4 #地铁逃生绘制 #四叶草直装 @someone', 'a': '枪王'}]
        self.assertEqual(set(q.wordings(items[0])),
                         {'枪王 地铁逃生', '枪王', '地铁逃生绘制', '地铁逃生四叶草直装', '地铁逃生1v4', '四叶草直装', 'PUBG四叶草直装', 'PUBG地铁逃生绘制'})
        plan = q.plan({}, items, NOW, 170, random.Random(1))
        self.assertEqual((len(plan), len(set(plan))), (170, 170))
        used = {query: [1, NOW - 60, 6, 3, 3] for query in plan}
        self.assertFalse(set(plan) & set(q.plan(used, items, NOW, 170, random.Random(1))))
        good, barren = 'хорошо', 'пусто'
        record = {query: [1, NOW - 60, 2, 0, 0] for query in q.seeds()[:400]}
        record |= {good: [10, NOW - q.PAUSE, 30, 20, 2], barren: [10, NOW - q.PAUSE, 0, 0, 0]}
        picks = [q.plan(record, [], NOW, 40, random.Random(i)) for i in range(40)]
        self.assertGreater(sum(good in p for p in picks), 35)
        self.assertLess(sum(barren in p for p in picks), 5)

    def test_a_query_that_shows_known_cheats_is_watched_more_closely(self):
        record = {query: [3, NOW - q.PAUSE * .7, 0, 0, 0] for query in q.seeds()}
        record |= {'пост': [3, NOW - q.PAUSE * .7, 0, 0, 5], 'пусто': [3, NOW - q.PAUSE * .7, 0, 0, 1]}
        with patch.object(q, 'shelves', return_value=[]):
            self.assertEqual(q.plan(record, [], NOW, 50, random.Random(1)), ['пост'])
        picks = [q.plan(record, [], NOW + q.PAUSE, 200, random.Random(i)) for i in range(20)]
        self.assertGreater(sum('пост' in p for p in picks), 10)
        self.assertLess(sum('пусто' in p for p in picks), 10)

    def test_captions_of_ordinary_metro_clips_supply_further_questions(self):
        library, state = run([card(1, title='今天 #地铁逃生 #钢铁阵线之夜'), card(2, title='王者荣耀 #高手')], load=lambda c, *more: clip(5))
        self.assertEqual((library['items'], set(state['ideas'])), ([], {'地铁逃生', '地铁逃生钢铁阵线之夜'}))
        rest = {query: [1, NOW, 0, 0, 0] for query in q.seeds()}
        with patch.object(q, 'shelves', return_value=[]):
            self.assertEqual(set(q.plan(rest, [], NOW, 50, random.Random(1), state['ideas'])), set(state['ideas']))
        _, later = run([card(3)], library, state | {'queries': {'地铁逃生': [1, NOW, 0, 0, 0]}}, load=lambda c, *more: clip(5))
        self.assertNotIn('地铁逃生', later['ideas'])
        self.assertIn('地铁逃生钢铁阵线之夜', [*later['ideas'], *later['queries']])

    def test_names_of_tools_are_picked_up_from_any_caption(self):
        self.assertEqual(list(q.names('视频均为后期 #呆呆内部 #pubgmobile 小陈（RB全防）')), ['呆呆内部', 'PUBG呆呆内部', 'RB全防', 'PUBGRB全防'])
        _, state = run([card(1, title='人海茫茫 #XR国体', author='刀疤直装')], load=lambda c, *more: clip(5))
        self.assertEqual(set(state['ideas']), {'XR国体', 'PUBGXR国体', '刀疤直装', 'PUBG刀疤直装'})
        rest, chatter = {query: [1, NOW, 0, 0, 0] for query in q.seeds()}, [f'地铁逃生闲聊{i}' for i in range(500)]
        with patch.object(q, 'shelves', return_value=[]):
            picks = q.plan(rest, [], NOW, 40, random.Random(1), [*chatter, *state['ideas']])
        self.assertLessEqual(set(state['ideas']), set(picks))
        self.assertEqual((len(picks), len(set(picks) & set(chatter))), (40, 36), 'chatter fills a round that has nothing better to ask')
        self.assertLessEqual(len(set(q.plan({}, [], NOW, 40, random.Random(1), chatter)) & set(chatter)), 5)

    def test_when_the_short_wordings_rest_thousands_of_mixtures_are_left_to_ask(self):
        rest = {query: [1, NOW, 0, 0, 0] for query in q.seeds()}
        first, second = (q.plan(rest, [], NOW, 200, random.Random(i)) for i in (1, 2))
        self.assertEqual((len(set(first)), len(set(first) & set(rest))), (200, 0))
        self.assertLess(len(set(first) & set(second)), 40)
        everything = q.shelves(10 ** 9, random.Random(1))
        self.assertGreater(len(everything), 80000)
        self.assertEqual(len(set(everything)), len(everything))
        self.assertTrue(all(q.METRO.search(query) for query in everything))

    def test_a_word_that_brings_hits_lifts_untried_wordings_with_it(self):
        seeds = q.seeds()
        lucky, dull = [query for query in seeds if '免越狱' in query], [query for query in seeds if '雷达站' in query]
        stats = {query: [1, NOW, 5, 2, 2] for query in lucky[:12]} | {query: [1, NOW, 5, 0, 0] for query in seeds[:100] if '免越狱' not in query}
        expected = q.outlook(stats)
        self.assertGreater(expected(lucky[-1]), 4 * expected('地铁逃生雷达透视'))
        self.assertLessEqual(expected(lucky[-1]), 1.5)
        untried = {query for query in lucky if query not in stats}
        picks = [len(untried & set(q.plan(stats, [], NOW, 60, random.Random(i)))) for i in range(8)]
        fair = [len(untried & set(q.plan({}, [], NOW, 60, random.Random(i)))) for i in range(8)]
        self.assertGreater(sum(picks), 2 * sum(fair))
        self.assertTrue(dull and all(expected(query) > 0 for query in dull))


class DecoderTests(unittest.TestCase):
    def test_corrupt_media_fails_in_a_child_process_only(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'clip.h264'
            path.write_bytes(b'\0\0\0\1\x65' + bytes(range(256)) * 20)
            result = subprocess.run([sys.executable, m.__file__, 'decode', str(path), '4', '0'], capture_output=True, timeout=30)
        self.assertEqual(len(result.stdout) % (m.WIDTH * m.HEIGHT * 3), 0)

    def test_portrait_repost_keeps_the_game_picture_between_the_bars(self):
        frame = np.zeros((1280, 720, 3), np.uint8)
        frame[438:842] = (0, 0, 200)
        view = m.picture(frame)
        self.assertEqual(view.shape, (m.HEIGHT, m.WIDTH, 3))
        self.assertTrue((view[4:-4] == (200, 0, 0)).all())


if __name__ == '__main__':
    unittest.main()
