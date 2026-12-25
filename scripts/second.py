"""Second look at rejected clips: more key frames, the game picture found by itself (bars, portrait, sideways), sheets for a person.

rejudge.py <shard> <shards> <minutes> <cards.json> : writes out/looks-<shard>.jsonl and out/sheets/*.jpg
"""
import copy, json, math, os, subprocess, sys, tempfile, time, zlib, http.client
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import metro_index as m
import cv2, numpy as np
W, H = m.WIDTH, m.HEIGHT


def trim(frames):
    """The part of the picture that is not a black bar."""
    top = np.max([cv2.GaussianBlur(f, (3, 3), 0).max(2) for f in frames[:12]], 0).astype(np.float32)
    rows, cols = np.percentile(top, 90, 1) > 26, np.percentile(top, 90, 0) > 26
    if rows.sum() < 80 or cols.sum() < 80:
        return 0, top.shape[0], 0, top.shape[1]
    a, b = np.flatnonzero(rows)[[0, -1]]
    c, d = np.flatnonzero(cols)[[0, -1]]
    return int(a), int(b) + 1, int(c), int(d) + 1


def band(frames):
    """Rows of a landscape picture inside a portrait one: two straight edges over the whole width that never move."""
    height, width = frames[0].shape[:2]
    grey = np.stack([cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).astype(np.float32) for f in frames[:12]])
    step = np.abs(grey[:, 1:] - grey[:, :-1])
    # An edge of the picture shows in most columns, a line of text in few.
    edge = np.median(np.percentile(step, 30, 2), 0)
    best, where = 0, None
    for ratio in np.arange(1.25, 2.4, .02):
        size = round(width / ratio)
        if size >= height - 4:
            continue
        a = edge[:height - 1 - size]
        b = edge[size:size + len(a)]
        score = np.minimum(np.maximum(a, .01), np.maximum(b, .01))
        i = int(score.argmax())
        if score[i] > best:
            best, where = float(score[i]), (i + 1, i + 1 + size)
    return best, where


def views(frames):
    """{name: (rotation, y0, y1, x0, x1)}"""
    a, b, c, d = trim(frames)
    h, w = b - a, d - c
    full = frames[0].shape[:2]
    if w >= h:
        return {'whole': (0, 0, full[0], 0, full[1])} | ({'trim': (0, a, b, c, d)} if h < .93 * full[0] or w < .93 * full[1] else {})
    half = round(full[1] * 9 / 32)
    result = {'centre': (0, full[0] // 2 - half, full[0] // 2 + half, 0, full[1])}
    score, rows = band(frames)
    if rows and score > 3 and abs(rows[0] - (full[0] // 2 - half)) + abs(rows[1] - (full[0] // 2 + half)) > .06 * full[0]:
        result['band'] = (0, *rows, 0, full[1])
    if h > 1.5 * w:
        result['left'] = (1, a, b, c, d)
        result['right'] = (2, a, b, c, d)
    return result


def cut(frame, view):
    turn, a, b, c, d = view
    part = frame[max(0, a):b, c:d]
    if turn:
        part = cv2.rotate(part, cv2.ROTATE_90_CLOCKWISE if turn == 1 else cv2.ROTATE_90_COUNTERCLOCKWISE)
    return cv2.resize(part, (W, H), interpolation=cv2.INTER_AREA)[..., ::-1]


def decode(path, count, step, given):
    cv2.setNumThreads(1)
    video = cv2.VideoCapture(path, cv2.CAP_FFMPEG)
    rate = video.get(cv2.CAP_PROP_FPS)
    rate = rate if 1 <= rate <= 240 else 30
    frames, index = [], 0
    while len(frames) < count and video.grab():
        if index >= len(frames) * step * rate:
            ok, f = video.retrieve()
            if not ok or min(f.shape[:2]) < 160 or max(f.shape[:2]) > 4096:
                break
            if frames and f.shape != frames[0].shape:
                break
            frames.append(f)
        index += 1
    if not frames:
        return
    shown = {'given': tuple(json.loads(given))} if given else views(frames)
    out = sys.stdout.buffer
    out.write((json.dumps([len(frames), shown]) + '\n').encode())
    for view in shown.values():
        for f in frames:
            out.write(cut(f, view).tobytes())


def child(data, suffix, count, step=0., given=''):
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / ('clip.' + suffix)
        path.write_bytes(data)
        with m.decoders:
            raw = subprocess.run([sys.executable, __file__, 'decode', str(path), str(count), str(step), given],
                                 capture_output=True, timeout=90, check=True).stdout
    if not raw:
        return 0, {}
    head, body = raw.split(b'\n', 1)
    n, shown = json.loads(head)
    body = np.frombuffer(body, np.uint8).reshape(len(shown), n, H, W, 3)
    return n, {name: (view, body[i]) for i, (name, view) in enumerate(shown.items())}


def look(judge, frames):
    return [x for i in range(0, len(frames), 12) for x in judge.look(frames[i:i + 12])]


def study(card, judge):
    codec, stream, times, duration, ratio = m.kuaishou_frames.key_frames(card['preview'], m.FRAMES)
    n, shown = child(stream, codec, len(times)) if times else (0, {})
    times, whole = times[:n], None
    if n < 8 and duration <= 90:
        reader = m.kuaishou_frames.Reader(card['preview'])
        try:
            data = reader.read(0, 1 << 20)
            size = min(reader.size, 6 << 20)
            while len(data) < size:
                data += reader.read(len(data), min(1 << 20, size - len(data)))
        finally:
            reader.close()
        # The dense look needs this path as well: one step through the file, with all frames at once.
        step = duration * min(1, len(data) / reader.size) / 30
        n2, shown2 = child(data, 'mp4', 30, step)
        if n2 > n:
            n, shown, times, whole = n2, shown2, [round(i * step, 2) for i in range(n2)], True
    if n < 4:
        return None
    result = {}
    for name, (view, frames) in shown.items():
        looks = look(judge, frames)
        metro = float(np.mean(sorted((l['metro'] for l in looks), reverse=True)[:max(3, len(looks) // 2)]))
        result[name] = (metro, view, frames, looks)
    base = next(iter(result))
    # The usual cut stays unless another one shows the game clearly better.
    best = max(result, key=lambda name: result[name][0] + (.1 if name == base else 0))
    metro, view, frames, looks = result[best]
    first = (max(l['overlay'] for l in looks), len(looks))
    if not whole and card['duration'] > 15 and (first[0] >= .25 or card.get('w') and metro >= .4):
        codec, stream, more, _, _ = m.kuaishou_frames.key_frames(card['preview'], 28, tuple(times))
        if more:
            n, extra = child(stream, codec, len(more), 0., json.dumps(view))
            if n:
                extra = extra['given'][1]
                rows = sorted(zip([*times, *more[:n]], [*frames, *extra], [*looks, *look(judge, extra)]), key=lambda row: row[0])
                times, frames, looks = map(list, zip(*rows))
    return times, frames, looks, ratio, best, {name: [round(r[0], 2), round(m.strength(r[3]), 2)] for name, r in result.items()}, first


def strip(path, card, times, frames, looks, count=6):
    """The clearest frames that are not the same moment, in order of time."""
    order, chosen = sorted(range(len(looks)), key=lambda i: -looks[i]['overlay']), []
    gap = card['duration'] / 14
    for i in order:
        if len(chosen) < count and all(abs(times[i] - times[j]) >= gap for j in chosen):
            chosen.append(i)
    cells = []
    for i in sorted(chosen):
        c = cv2.resize(frames[i][..., ::-1], (480, 270), interpolation=cv2.INTER_AREA)
        t = f"{int(times[i])}s {looks[i]['overlay']:.2f} m{looks[i]['metro']:.1f}"
        cv2.putText(c, t, (4, 264), 0, .45, (0, 0, 0), 4)
        cv2.putText(c, t, (4, 264), 0, .45, (0, 255, 255), 1)
        cells.append(c)
    cells += [np.zeros((270, 480, 3), np.uint8)] * (count - len(cells))
    cv2.imwrite(str(path), np.hstack(cells), [1, 82])


WORDS = m.re.compile(r'外挂|透视|自瞄|科技|绘制|骨骼|辅助|驱动|改文件|上色|内核|直装|越狱|开挂|内透|射线|方框|挂哥|追踪|文件', m.re.I)


def load(files):
    """Cards of the search that were not looked at yet, those with a telling caption first; or a ready list."""
    seen, cards = set(json.loads(Path('extra/seen.json').read_text())), {}
    for name in files:
        for file in sorted(Path(name).rglob('cards-*.json')) if Path(name).is_dir() else [Path(name)]:
            data = json.loads(file.read_text(encoding='utf-8'))
            for c in data if isinstance(data, list) else data['cards']:
                if 'title' in c:
                    if c['id'][2:] in seen or not m.eligible(c, m.SHORTEST, 1300):
                        continue
                    c['w'] = (2 if m.METRO.search(c['title']) else 1) if WORDS.search(c['title']) else .5 if m.METRO.search(c['title']) else 0
                    c['preview'] = c['preview'].split('?')[0]
                cards.setdefault(c['id'], c)
    return list(cards.values())


def full(path, times, frames, looks, columns=6):
    cells = []
    for at, frame, l in zip(times, frames, looks):
        c = cv2.resize(frame[..., ::-1], (480, 270), interpolation=cv2.INTER_AREA)
        t = f"{int(at) // 60}:{int(at) % 60:02d} {l['overlay']:.2f}"
        cv2.putText(c, t, (4, 264), 0, .45, (0, 0, 0), 4)
        cv2.putText(c, t, (4, 264), 0, .45, (0, 255, 255), 1)
        cells.append(c)
    cells += [np.zeros_like(cells[0])] * (-len(cells) % columns)
    cv2.imwrite(str(path), np.vstack([np.hstack(cells[i:i + columns]) for i in range(0, len(cells), columns)]), [1, 82])


def main(shard, shards, minutes, files):
    cards = [c for c in load(files) if zlib.crc32(c['id'].encode()) % shards == shard]
    cards.sort(key=lambda c: -c.get('w', 0))
    judge = m.Judge()
    # What the usual rule only just refuses is kept with its evidence for a person to look at.
    loose = copy.copy(judge)
    loose.settings = judge.settings | {'strong': .65, 'metro': .6, 'fight': .45}
    m.kuaishou_frames.CLIP_LIMIT = 24 << 20
    end, out = time.monotonic() + minutes * 60, Path('out')
    for name in 'sheets', 'full':
        (out / name).mkdir(parents=True, exist_ok=True)

    def work(card):
        if time.monotonic() > end:
            return card, 'late', None
        try:
            seen = study(card, judge)
            if not seen:
                return card, 'few', None
            times, frames, looks, ratio, view, tried, first = seen
            q = {k: [round(l[k], 2) for l in looks] for k in ('overlay', 'metro', 'fight', 'patrol')}
            evidence, hint = judge.verdict(times, looks), loose.verdict(times, looks)
            strong = m.strength(looks)
            metro = float(np.mean(sorted(q['metro'], reverse=True)[:max(3, len(looks) // 2)]))
            row = {'q': card.get('q'), 'x': round(ratio, 2), 'view': view, 'tried': tried, 'first': first, 'at': [round(t, 1) for t in times],
                   'ov': q['overlay'], 'me': q['metro'], 'fi': q['fight'], 'pa': q['patrol'], 'ar': [round(l['area'], 3) for l in looks],
                   'ok': bool(evidence), 'e': hint and {**hint, 'x': round(ratio, 2)}, 's': round(strong, 3), 'm': round(metro, 3)}
            if strong >= .6 and metro >= .6 or card.get('w') == 9:
                full(out / 'full' / f"{card['id']}.jpg", times, frames, looks)
            if metro >= .4 and strong >= .5 or strong >= .8:
                strip(out / 'sheets' / f"{card['id']}.jpg", card, times, frames, looks)
            return card, 'done', row
        except (ValueError, OSError, http.client.HTTPException, subprocess.SubprocessError, StopIteration, KeyError, IndexError) as error:
            return card, f'{type(error).__name__} {error}'[:80], None
    counts = {}
    with ThreadPoolExecutor(10) as workers, open(out / f'looks-{shard}.jsonl', 'w', encoding='utf-8') as file:
        for i, (card, state, row) in enumerate(workers.map(work, cards)):
            counts[state] = counts.get(state, 0) + 1
            file.write(json.dumps({'id': card['id'], 'state': state, 'row': row, 'card': card if row and max(row['ov']) >= .5 else None}, ensure_ascii=False) + '\n')
            if i % 200 == 0:
                print(i, 'of', len(cards), flush=True)
    print(sorted(counts.items(), key=lambda pair: -pair[1])[:12])


if __name__ == '__main__':
    if sys.argv[1] == 'decode':
        decode(sys.argv[2], int(sys.argv[3]), float(sys.argv[4]), sys.argv[5])
    else:
        cv2.setNumThreads(1)
        main(int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3]), sys.argv[4:])
