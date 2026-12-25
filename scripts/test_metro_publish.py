import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import metro_publish as p


def library(*ids, checked=100, rounds=((1000, 5, 100, 1),), **fields):
    return {'version': 2, 'updated': rounds[-1][0], 'checked': checked, 'rounds': [list(row) for row in rounds],
            'items': [{'id': key, 'n': int(key[-1])} for key in ids]} | fields


def raw(value):
    return json.dumps(value).encode()


class JoinTests(unittest.TestCase):
    base = library('3x1', '3x2')

    def joined(self, ours, theirs, name='library.json', base=None):
        return json.loads(p.join(name, raw(self.base if base is None else base), raw(ours), raw(theirs)))

    def test_a_clip_taken_out_by_hand_during_the_round_stays_out(self):
        ours, theirs = library('3x1', '3x2', '3x3', checked=350, rounds=((1000, 5, 100, 1), (2000, 9, 250, 1))), library('3x2')
        result = self.joined(ours, theirs)
        self.assertEqual([item['id'] for item in result['items']], ['3x2', '3x3'])
        self.assertEqual((result['checked'], result['updated'], len(result['rounds'])), (350, 2000, 2))

    def test_clips_of_two_rounds_come_together_and_what_the_round_removed_stays_removed(self):
        ours = library('3x2', '3x3', checked=350, rounds=((1000, 5, 100, 1), (2000, 9, 250, 1)))
        theirs = library('3x1', '3x2', '3x4', checked=600, rounds=((1000, 5, 100, 1), (1500, 9, 500, 1)))
        result = self.joined(ours, theirs)
        self.assertEqual([item['id'] for item in result['items']], ['3x2', '3x3', '3x4'])
        self.assertEqual((result['checked'], [row[0] for row in result['rounds']]), (850, [1000, 1500, 2000]))

    def test_a_file_only_one_side_changed_is_taken_as_it_is(self):
        old, new = raw(self.base), raw(library('3x5'))
        self.assertIs(p.join('library.json', old, new, old), new)
        self.assertIs(p.join('library.json', old, old, new), new)
        self.assertIs(p.join('library.json', None, new, None), new)
        self.assertIs(p.join('library.json', old, new, b'<html>'), new)

    def test_nothing_that_was_checked_or_asked_is_forgotten(self):
        card = lambda i: {'id': f'3x{i}', 'title': 't'}
        ours = {'checked': ['1', '3'], 'queries': {'a': [2, 20, 5, 1, 0], 'b': [1, 5, 0, 0, 0]}, 'ideas': ['c', 'd'], 'people': {'d': 2, 'x': 1}, 'backlog': [card(4), card(5)], 'whole': [], 'retries': {'3x4': 1}}
        theirs = {'checked': ['1', '2', '5'], 'queries': {'a': [1, 10, 3, 0, 0], 'b': [2, 9, 1, 0, 0], 'd': [1, 9, 0, 0, 0]}, 'ideas': ['e'], 'people': {'y': 3}, 'leads': {'3x9': {'n': 1}}, 'whole': [card(6)]}
        result = self.joined(ours, theirs, 'state.json', {'checked': ['1']})
        self.assertEqual((result['checked'], result['ideas'], result['retries'], result['leads']), (['1', '2', '5', '3'], ['e', 'c'], {'3x4': 1}, {'3x9': {'n': 1}}))
        self.assertEqual(result['queries'], {'a': [2, 20, 5, 1, 0], 'b': [2, 9, 1, 0, 0], 'd': [1, 9, 0, 0, 0]})
        self.assertEqual(result['people'], {'y': 3, 'x': 1})
        # What a former rule has looked at is looked at once more.
        self.assertEqual([self.joined({'rule': 2, 'looked': ['7']}, {**state, 'looked': ['8']}, 'state.json')['looked'] for state in ({}, {'rule': 2}, {'rule': 3})], [['7'], ['8', '7'], ['8']])
        self.assertEqual(([c['id'] for c in result['backlog']], [c['id'] for c in result['whole']]), (['3x4'], ['3x6']))


class BranchTests(unittest.TestCase):
    def setUp(self):
        place = tempfile.TemporaryDirectory(ignore_cleanup_errors=True)
        self.addCleanup(place.cleanup)
        self.remote, self.folder, work = (Path(place.name) / name for name in ('remote.git', 'result', 'work'))
        for path in (self.remote, work):
            subprocess.run(['git', 'init', '-q', *(['--bare'] if path is self.remote else []), str(path)], check=True)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(work)
        subprocess.run(['git', 'remote', 'add', 'origin', str(self.remote)], check=True)
        (self.folder / 'base').mkdir(parents=True)

    def round(self, base, result):
        for name, value in result.items():
            (self.folder / name).write_bytes(raw(value))
        for name, value in base.items():
            (self.folder / 'base' / name).write_bytes(raw(value))

    def published(self, name='library.json'):
        return json.loads(p.git('-C', str(self.remote), 'show', f'metro-index:{name}'))

    def test_the_branch_is_one_commit_and_keeps_the_files_of_others(self):
        self.round({}, {'library.json': library('3x1'), 'index.json': {'old': 1}})
        p.publish(self.folder)
        (self.folder / 'index.json').unlink()
        self.round({'library.json': library('3x1')}, {'library.json': library('3x1', '3x2')})
        p.publish(self.folder)
        self.assertEqual((len(self.published()['items']), self.published('index.json')), (2, {'old': 1}))
        self.assertEqual(p.git('-C', str(self.remote), 'rev-list', '--count', 'metro-index').strip(), b'1')

    def test_a_push_that_somebody_overtook_is_joined_and_tried_again(self):
        start = library('3x1', '3x2')
        self.round({}, {'library.json': start})
        p.publish(self.folder)
        self.round({'library.json': start}, {'library.json': library('3x1', '3x2', '3x3')})
        real, pushes = p.git, []

        def git(*words, **options):
            if words[0] == 'push':
                pushes.append(words)
                if len(pushes) == 1:
                    # A person takes a clip out between our reading and our push.
                    blob = real('hash-object', '-w', '--stdin', input=raw(library('3x2'))).decode().strip()
                    tree = real('mktree', input=f'100644 blob {blob}\tlibrary.json\n'.encode()).decode().strip()
                    hand = real('-c', 'user.name=a', '-c', 'user.email=a@b.c', 'commit-tree', tree, '-m', 'by hand').decode().strip()
                    real('push', '-q', '--force', 'origin', f'{hand}:refs/heads/metro-index')
            return real(*words, **options)
        with patch.object(p, 'git', git), patch.object(p.time, 'sleep'):
            p.main(self.folder)
        self.assertEqual((len(pushes), [item['id'] for item in self.published()['items']]), (2, ['3x2', '3x3']))

    def test_a_network_that_stays_broken_is_an_error(self):
        self.round({}, {'library.json': library('3x1')})
        subprocess.run(['git', 'remote', 'set-url', 'origin', str(self.remote) + '-gone'], check=True)
        with patch.object(p.time, 'sleep') as sleep, self.assertRaises(subprocess.CalledProcessError):
            p.main(self.folder)
        self.assertEqual(sleep.call_count, 4)


if __name__ == '__main__':
    unittest.main()
