"""authors.py <shard> <shards> <minutes>: ask for the other clips of known authors, one question at a time, and look at what comes back.

Writes out/log-<shard>.json (question -> clips), out/looks-<shard>.jsonl and, for a person, out/sheets/<id>.jpg with whole uncut frames.
"""
import base64, json, queue, re, subprocess, sys, tempfile, threading, time, http.client
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import cv2, numpy as np
import metro_index as m
import second


def owner(url):
    """The number of the author stands in the name of every public file."""
    name = url.split('?')[0].rsplit('/', 1)[1]
    part = re.match(r'B([A-Za-z0-9+/=-]+)', name)[1]
    try:
        return base64.b64decode(part + '=' * (-len(part) % 4), altchars=b'-_').decode('latin1').split('_')[1]
    except (ValueError, IndexError):
        return None


def draw(path, target, times, columns, width, first=0, count=10 ** 6):
    """Child process: one sheet of whole frames with their times."""
    cv2.setNumThreads(1)
    video, cells = cv2.VideoCapture(path, cv2.CAP_FFMPEG), []
    for number, at in enumerate(json.loads(times)):
        ok, f = video.read()
        if not ok or number >= first + count:
            break
        if number < first:
            continue
        # An upright picture is drawn smaller, but whole: adverts stand above and below the game.
        w = width if f.shape[1] > f.shape[0] else width * 5 // 9
        f = cv2.resize(f, (w, round(w * f.shape[0] / f.shape[1])), interpolation=cv2.INTER_AREA)
        text = f'{int(at) // 60}:{int(at) % 60:02d}'
        cv2.putText(f, text, (4, 16), 0, .5, (0, 0, 0), 4)
        cv2.putText(f, text, (4, 16), 0, .5, (0, 255, 255), 1)
        cells.append(f)
    if not cells:
        return
    if cells[0].shape[0] > cells[0].shape[1]:
        columns = columns * 9 // 5
    cells = [c for c in cells if c.shape == cells[0].shape]
    cells += [np.zeros_like(cells[0])] * (-len(cells) % columns)
    cv2.imwrite(target, np.vstack([np.hstack(cells[i:i + columns]) for i in range(0, len(cells), columns)]), [1, 80])


def sheet(card, target, count=24, columns=5, width=384):
    codec, stream, times, _, _ = m.kuaishou_frames.key_frames(card['preview'], count)
    if not times:
        return
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / ('clip.' + codec)
        path.write_bytes(stream)
        with m.decoders:
            subprocess.run([sys.executable, __file__, 'draw', str(path), str(target), json.dumps(times), str(columns), str(width)],
                           capture_output=True, timeout=90, check=True)


def main(shard, shards, minutes):
    plan = json.loads(Path('extra/plan.json').read_text(encoding='utf-8'))
    questions = [(kind, x) for kind in ('first', 'second', 'words') for x in plan[kind]][shard::shards]
    targets, seen, library = set(plan['targets']), set(plan['seen']), set(plan['library'])
    end, out = time.monotonic() + minutes * 60, Path('out')
    (out / 'sheets').mkdir(parents=True, exist_ok=True)
    judge, todo, log, known, counts = m.Judge(), queue.PriorityQueue(), [], set(), {}
    m.kuaishou_frames.CLIP_LIMIT = 24 << 20
    lines, lock, done = open(out / f'looks-{shard}.jsonl', 'w', encoding='utf-8'), threading.Lock(), threading.Event()

    def add(card, why):
        if card['id'] in known or card['id'] in library:
            return
        own = owner(card['preview']) in targets
        if not own and card['id'][2:] in seen or not (6 <= card['duration'] <= 1500) or not own and not m.eligible(card, 6, 1300):
            return
        known.add(card['id'])
        card = {k: card.get(k) for k in ('id', 'title', 'author', 'duration', 'preview')} | {'own': own, 'q': why}
        card['preview'] = card['preview'].split('?')[0]
        todo.put((not own, -bool(second.WORDS.search(card['title'])), card['id'], card))

    def ask():
        failures = 0
        for kind, text in questions:
            if time.monotonic() > end or failures >= 8:
                break
            try:
                found = m.search(text)
                failures = 0
            except m.ImportFailure:
                found, failures = [], failures + 1
            except (OSError, ValueError, subprocess.SubprocessError):
                failures += 1
                time.sleep(5)
                continue
            log.append([kind, text, [c['id'] for c in found], [owner(c['preview']) in targets for c in found]])
            for card in found:
                add(card, text)
            if len(log) % 100 == 0:
                print(len(log), 'of', len(questions), 'asked,', len(known), 'to look at', flush=True)
            time.sleep(.5)
        print('asked', len(log), 'of', len(questions), 'failures', failures, flush=True)
        done.set()

    def work():
        while True:
            try:
                card = todo.get(timeout=2)[3]
            except queue.Empty:
                if done.is_set():
                    return
                continue
            state, row = 'late', None
            if time.monotonic() < end + 420:
                try:
                    result = second.study(card | {'w': 2}, judge)
                    state = 'few'
                    if result:
                        times, frames, looks, ratio, view, tried, first = result
                        strong = m.strength(looks)
                        metro = float(np.mean(sorted((l['metro'] for l in looks), reverse=True)[:max(3, len(looks) // 2)]))
                        evidence = judge.verdict(times, looks)
                        row = {'x': round(ratio, 2), 'view': view, 's': round(strong, 3), 'm': round(metro, 3), 'ok': evidence and {**evidence, 'x': round(ratio, 2)},
                               'at': [round(t, 1) for t in times], 'ov': [round(l['overlay'], 2) for l in looks], 'fi': [round(l['fight'], 2) for l in looks],
                               'pa': [round(l['patrol'], 2) for l in looks]}
                        state = 'done'
                        clear = [l['patrol'] for l in looks if l['overlay'] >= .45]
                        # The report review of the game paints every player itself: that is nobody's cheat.
                        if metro >= .45 and strong >= .4 and np.mean(clear or [0]) < .35:
                            sheet(card, out / 'sheets' / f"{card['id']}.jpg")
                except (ValueError, OSError, http.client.HTTPException, subprocess.SubprocessError, StopIteration, KeyError, IndexError) as error:
                    state = f'{type(error).__name__} {error}'[:80]
            with lock:
                counts[state] = counts.get(state, 0) + 1
                lines.write(json.dumps({'id': card['id'], 'state': state, 'card': card, 'row': row}, ensure_ascii=False) + '\n')
    for card in plan['cards'][shard::shards]:
        add(card, 'pool')
    with ThreadPoolExecutor(9) as workers:
        jobs = [workers.submit(ask), *(workers.submit(work) for _ in range(8))]
        for job in jobs:
            job.result()
    lines.close()
    (out / f'log-{shard}.json').write_text(json.dumps(log, ensure_ascii=False), encoding='utf-8')
    print(sorted(counts.items(), key=lambda pair: -pair[1])[:12])


if __name__ == '__main__':
    if sys.argv[1] == 'draw':
        draw(sys.argv[2], sys.argv[3], sys.argv[4], *map(int, sys.argv[5:]))
    else:
        cv2.setNumThreads(1)
        main(int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3]))
