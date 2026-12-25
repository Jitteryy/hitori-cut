"""Put the result of one round on the data branch as a single commit and undo nothing that others did meanwhile.

A round takes twenty minutes and longer. A clip taken out by hand in that time stays out, a clip brought in from elsewhere
stays in. The folder holds what the round made and, in `base`, what it began with. A push that fails is tried again:
otherwise the clips of the round would be lost and the next round would not follow.
"""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import time


def items(base, ours, theirs):
    before, mine, other = ({row['id']: row for row in part.get('items', [])} for part in (base, ours, theirs))
    # What is new on either side comes in, what either side took out stays out.
    return sorted((row for key, row in {**other, **mine}.items() if key not in before or key in mine and key in other), key=lambda row: row['n'])


def clips(base, ours, theirs):
    rounds = {tuple(row) for part in (theirs, ours) for row in part.get('rounds', [])}
    return {**theirs, **ours, 'updated': max(part.get('updated', 0) for part in (theirs, ours)),
            'checked': sum(part.get('checked', 0) for part in (theirs, ours)) - base.get('checked', 0),
            'rounds': [list(row) for row in sorted(rounds)], 'items': items(base, ours, theirs)}


def memory(_, ours, theirs):
    """state.json: whatever one of the two has checked or asked counts. The next round cuts the lists to their limits."""
    checked = dict.fromkeys([*theirs.get('checked', []), *ours.get('checked', [])])
    queries = {**theirs.get('queries', {})}
    for query, row in ours.get('queries', {}).items():
        queries[query] = max(row, queries.get(query, row), key=lambda one: (one[1], one[0]))

    # What another rule has looked at counts for nothing.
    rule = max(part.get('rule', 1) for part in (theirs, ours))
    looked = dict.fromkeys(key for part in (theirs, ours) if part.get('rule', 1) == rule for key in part.get('looked', []))

    def cards(name):
        return [card for key, card in {card['id']: card for part in (theirs, ours) for card in part.get(name, [])}.items() if key[2:] not in checked]
    return {**theirs, **ours, 'checked': list(checked), 'queries': queries, 'leads': {**theirs.get('leads', {}), **ours.get('leads', {})},
            'ideas': [query for query in dict.fromkeys([*theirs.get('ideas', []), *ours.get('ideas', [])]) if query not in queries],
            'near': {**theirs.get('near', {}), **ours.get('near', {})}, 'looked': list(looked), 'rule': rule,
            'people': {query: count for query, count in {**theirs.get('people', {}), **ours.get('people', {})}.items() if query not in queries},
            'whole': cards('whole'), 'backlog': cards('backlog')}


JOIN = {'library.json': clips, 'matches.json': clips, 'state.json': memory}


def join(name, base, ours, theirs):
    """The bytes to publish. Two versions are put together only when both sides changed the file."""
    if name not in JOIN or theirs is None or theirs == base or theirs == ours:
        return ours
    if ours == base:
        return theirs
    try:
        joined = JOIN[name](*(json.loads(part) if part else {} for part in (base, ours, theirs)))
    except (ValueError, TypeError, KeyError, AttributeError, IndexError):
        print(f'{name}: what is published now cannot be read, the result of this round replaces it')
        return ours
    print(f'{name}: changed by somebody else during the round, both changes are kept')
    return (json.dumps(joined, ensure_ascii=False, separators=(',', ':')) + '\n').encode()


def git(*words, **options):
    return subprocess.run(['git', *words], check=True, capture_output=True, **options).stdout


def publish(folder, remote='origin', branch='metro-index'):
    ref = f'refs/heads/{branch}'
    tip = next((line.split()[0].decode() for line in git('ls-remote', remote, ref).splitlines()), '')
    if tip:
        git('fetch', '-q', '--depth', '1', remote, tip)
    present = set(git('ls-tree', '--name-only', tip).decode().split()) if tip else set()
    with tempfile.TemporaryDirectory() as place:
        env = {**os.environ, 'GIT_INDEX_FILE': str(Path(place) / 'index')}
        # Files of others stay: tabs that still run an older version of the site read index.json.
        git('read-tree', tip or '--empty', env=env)
        for file in sorted(folder.glob('*.json')):
            before = folder / 'base' / file.name
            data = join(file.name, before.read_bytes() if before.exists() else None, file.read_bytes(),
                        git('show', f'{tip}:{file.name}') if file.name in present else None)
            blob = git('hash-object', '-w', '--stdin', input=data).decode().strip()
            git('update-index', '--add', '--cacheinfo', f'100644,{blob},{file.name}', env=env)
        tree = git('write-tree', env=env).decode().strip()
    commit = git('-c', 'user.name=github-actions', '-c', 'user.email=github-actions[bot]@users.noreply.github.com',
                 'commit-tree', tree, '-m', 'Refresh clip library').decode().strip()
    # Refused when somebody was faster: then everything is read and joined once more.
    git('push', '-q', f'--force-with-lease={ref}:{tip}', remote, f'{commit}:{ref}')
    return commit


def main(folder, waits=(3, 10, 30, 60)):
    for wait in (*waits, None):
        try:
            print('published', publish(folder))
            return
        except subprocess.CalledProcessError as error:
            print('not published:', error.stderr.decode('utf-8', 'replace')[-600:], flush=True)
            if wait is None:
                raise
            time.sleep(wait)


if __name__ == '__main__':
    main(Path(sys.argv[1]))
