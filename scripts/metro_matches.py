"""Find whole matches of Metro Royale: recordings of 8 to 40 minutes in which a cheat is drawn from beginning to end.

metro_index.py meets long recordings while it searches for clips and leaves them in state.json under `whole`. This
script looks at 24 key frames of each, at 96 when there is a hint of a cheat, and publishes what passes in matches.json.
Nothing is downloaded in full. The rule of the short clips holds here as well and is not enough: a film of ten minutes
needs the cheat all the way, a wide picture and the game itself instead of menus and loading pictures.
"""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import sys
import time

import metro_index as m
import cv2
import numpy as np

FRAMES, DETAIL = 24, 72
# Key frames of a long recording are large: 96 of them take about 20 MB, the whole file 115 to 490 MB.
BUDGET = 64 << 20
WORKERS = 6
LIMIT = 300
# The share of frames with a cheat, in how many of the eight parts of the recording it has to be seen,
# the share of frames that show the game itself, and how wide the picture is.
CLEAR, PARTS, GAME, RATIO = .25, 5, .7, 1.2


def load(card, count=FRAMES, skip=()):
    codec, stream, times, _, ratio = m.kuaishou_frames.key_frames(card['preview'], count, skip, BUDGET)
    frames = m.child_frames(stream, codec, len(times)) if times else np.empty((0, m.HEIGHT, m.WIDTH, 3), np.uint8)
    return times[:len(frames)], frames, ratio


def verdict(judge, times, looks, ratio, duration):
    """None, or the evidence that a cheat is drawn throughout this match."""
    evidence = judge.verdict(times, looks)
    if not evidence or ratio < RATIO:
        return None
    clear = [at for at, look in zip(times, looks) if look['overlay'] >= judge.settings['overlay']]
    game = np.mean([look['metro'] >= .5 for look in looks])
    if len(clear) < CLEAR * len(looks) or len({int(8 * at / duration) for at in clear}) < PARTS or game < GAME:
        return None
    return {**evidence, 'x': round(ratio, 2)}


def examine(card, judge, read=load):
    """(evidence or None, times, frames, looks)"""
    times, frames, ratio = read(card)
    if len(frames) < 8:
        raise ValueError('too few frames')
    looks = judge.look(frames)
    if max(look['overlay'] for look in looks) >= judge.settings['overlay'] / 2 and ratio >= RATIO:
        more_times, more, _ = read(card, DETAIL, tuple(times))
        if len(more):
            rows = sorted(zip([*times, *more_times], [*frames, *more], [*looks, *(look for i in range(0, len(more), 24) for look in judge.look(more[i:i + 24]))]), key=lambda row: row[0])
            times, frames, looks = (list(column) for column in zip(*rows))
    return verdict(judge, times, looks, ratio, card['duration']), times, frames, looks


def weigh(preview):
    """Megabytes of the file. The site has to load it in one piece."""
    reader = m.kuaishou_frames.Reader(preview)
    try:
        reader.read(0, 16)
        return round(reader.size / (1 << 20), 1)
    finally:
        reader.close()


def sheet(path, times, frames, looks, columns=8):
    """Everything the rule has seen, for a person who wants to check it."""
    cells = []
    for at, frame, look in zip(times, frames, looks):
        cell = cv2.resize(frame[..., ::-1], (400, 224), interpolation=cv2.INTER_AREA)
        for colour, width in ((0, 0, 0), 4), ((0, 255, 255), 1):
            cv2.putText(cell, f"{int(at) // 60}:{int(at) % 60:02d}  {look['overlay']:.2f}", (6, 18), 0, .55, colour, width)
        cells.append(cell)
    cells += [np.zeros_like(cells[0])] * (-len(cells) % columns)
    cv2.imwrite(str(path), np.vstack([np.hstack(cells[i:i + columns]) for i in range(0, len(cells), columns)]), [1, 80])


def build(matches, state, judge, now, seconds, sheets=None, read=load, weight=weigh, alive=m.still_public, others=()):
    """One round. Returns the new list of matches and changes `state`: what was judged is not asked for again."""
    started = time.monotonic()
    items = {item['id']: item for item in matches.get('items', []) if item['id'] not in m.REFUSED}
    checked, retries = dict.fromkeys(state.get('checked', [])), state.get('wholeRetries', {})
    todo = [card for card in state.get('whole', []) if card['id'] not in items and card['id'] not in m.REFUSED and card['id'][2:] not in checked]

    def work(card):
        if time.monotonic() - started >= seconds:
            return 'late', None
        try:
            evidence, *seen = examine(card, judge, read)
            if evidence:
                evidence['b'] = weight(card['preview'])
                if sheets:
                    sheet(Path(sheets) / f"{card['id']}.jpg", *seen)
            return 'done', evidence
        except m.BROKEN:
            return 'failed', None
        except Exception as error:
            print(card['id'], 'failed:', repr(error)[:200])
            return 'failed', None
    left, looked, found = [], 0, 0
    with ThreadPoolExecutor(WORKERS) as workers:
        for card, (outcome, evidence) in zip(todo, workers.map(work, todo)):
            key = card['id']
            if outcome == 'failed':
                retries[key] = retries.get(key, 0) + 1
            if outcome == 'late' or outcome == 'failed' and retries[key] < 3:
                left.append(card)
                continue
            retries.pop(key, None)
            checked[key[2:]] = None
            looked += 1
            if evidence:
                items[key] = m.entry(card, evidence, now)
                found += 1
    for key in m.vanished([*items.values()], alive, now, others):
        del items[key]
        checked.pop(key[2:], None)
    waiting = {card['id'] for card in left}
    state.update(checked=list(checked)[-m.CHECKED_LIMIT:], whole=left, wholeRetries={key: count for key, count in retries.items() if key in waiting})
    rounds = [row for row in matches.get('rounds', []) if now - row[0] < 7 * 86400][-300:]
    return {'version': 2, 'updated': now, 'checked': matches.get('checked', 0) + looked, 'rounds': [*rounds, [now, 0, looked, found]],
            'items': sorted(items.values(), key=lambda item: item['n'])[-LIMIT:]}


def main(folder):
    matches_file, state_file = folder / 'matches.json', folder / 'state.json'
    state = json.loads(state_file.read_bytes())
    matches = json.loads(matches_file.read_bytes()) if matches_file.exists() else {}
    before = len(matches.get('items', []))
    library_file = folder / 'library.json'
    clips = json.loads(library_file.read_bytes())['items'][-8:] if library_file.exists() else []
    sheets = os.environ.get('SHEETS')
    if sheets:
        Path(sheets).mkdir(parents=True, exist_ok=True)
    matches = build(matches, state, m.Judge(), int(time.time()), float(os.environ.get('MATCH_MINUTES') or 8) * 60, sheets, others=clips)
    _, _, looked, found = matches['rounds'][-1]
    print(f'long recordings checked {looked}, new matches {found}, matches {before} -> {len(matches["items"])}, waiting {len(state["whole"])}')
    for path, value in (matches_file, matches), (state_file, state):
        path.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


if __name__ == '__main__':
    cv2.setNumThreads(1)
    main(Path(sys.argv[1]))
