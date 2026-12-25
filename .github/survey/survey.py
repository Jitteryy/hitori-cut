"""Look at open recordings of another site: where is a cheat drawn? Runs on a GitHub runner, reads plain public pages.

survey.py <order.json> <shard> <shards> <out>: numbers for every recording and a sheet of its clearest pictures.
"""
import json, os, re, subprocess, sys, tempfile, time, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / 'scripts')]
AGENT = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36'
STEP, MOST = float(os.environ.get('STEP') or 8), int(os.environ.get('MOST') or 160)


def get(url, limit=20_000_000, head=None):
    fault = None
    for wait in (0, 2, 5):
        time.sleep(wait)
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': AGENT, **(head or {})}), timeout=25) as answer:
                return answer.read(limit)
        except Exception as error:
            fault = error
            if getattr(error, 'code', 0) in (403, 404, 410, 451):
                break
    raise fault


def variants(key):
    data = json.loads(get(f'https://rutube.ru/api/play/options/{key}/?no_404=true&referer=https%3A%2F%2Frutube.ru'))
    balancer = data.get('video_balancer') or {}
    text, found = get(balancer.get('m3u8') or balancer['default']).decode(), {}
    for about, url in re.findall(r'#EXT-X-STREAM-INF:([^\n]*)\n(\S+)', text):
        size, rate = tuple(map(int, re.search(r'RESOLUTION=(\d+)x(\d+)', about).groups())), re.search(r'FRAME-RATE=([\d.]+)', about)
        found.setdefault(size, []).append((url, float(rate[1]) if rate else 0))
    return data, found


def segments(url):
    at, found = 0., []
    for seconds, name in re.findall(r'#EXTINF:([\d.]+),[^\n]*\n(\S+)', get(url).decode()):
        found.append((at, float(seconds), urllib.parse.urljoin(url, name)))
        at += float(seconds)
    return found, at


def decode(path):
    os.environ['OPENCV_FFMPEG_CAPTURE_OPTIONS'] = 'protocol_whitelist;file|format_whitelist;mpegts,h264,hevc'
    import cv2
    ok, frame = cv2.VideoCapture(path, cv2.CAP_FFMPEG).read()
    if ok:
        sys.stdout.buffer.write(cv2.resize(frame, (800, 448), interpolation=cv2.INTER_AREA)[..., ::-1].tobytes())


def picture(url):
    import numpy as np
    for size in (450_000, 1_500_000):
        data = get(url, size, {'Range': f'bytes=0-{size - 1}'})
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'part.ts'
            path.write_bytes(data)
            raw = subprocess.run([sys.executable, __file__, 'decode', str(path)], capture_output=True, timeout=40).stdout
        if len(raw) == 800 * 448 * 3:
            return np.frombuffer(raw, np.uint8).reshape(448, 800, 3)
        if len(data) < size:
            break
    return None


def survey(card, judge, m, out, readers):
    import cv2, numpy as np
    data, found = variants(card['id'])
    top = max(found)
    row = {**card, 'size': [*top, round(max(rate for _, rate in found[top]))], 'title': data.get('title'), 'seconds': data.get('duration', 0) / 1000}
    size = min([size for size in found if size[0] >= 800] or [top])
    parts, total = segments(found[size][0][0])
    count = max(12, min(MOST, round(total / STEP)))
    if 'from' in card:
        parts = [part for part in parts if card['from'] <= part[0] < card['to']]
        count = min(len(parts), count)
    chosen = [parts[round(i)] for i in np.linspace(0, len(parts) - 1, min(count, len(parts)))]
    pictures = [(at, frame) for (at, _, _), frame in zip(chosen, readers.map(lambda part: safely(picture, part[2]), chosen)) if frame is not None]
    if len(pictures) < 4:
        return {**row, 'fault': f'{len(pictures)} pictures of {len(chosen)}'}
    looks = []
    for start in range(0, len(pictures), 32):
        looks += m.see(judge, np.stack([frame for _, frame in pictures[start:start + 32]]))
    row['looks'] = [[round(at), *(round(look[key], 3) for key in ('overlay', 'metro', 'fight', 'patrol', 'paint', 'area'))] for (at, _), look in zip(pictures, looks)]
    good = [i for i, look in enumerate(looks) if look['patrol'] < .3 and max(look['overlay'], look['paint'] / m.PAINT / 2) >= .5]
    row['clear'] = round(len(good) / len(looks), 3)
    best = sorted(sorted(good, key=lambda i: -looks[i]['overlay'])[:24]) if len(good) >= 24 else sorted(set(good) | {round(i) for i in np.linspace(0, len(looks) - 1, 24 - len(good))})
    cells = []
    for i in best:
        cell = cv2.resize(pictures[i][1][..., ::-1], (480, 269), interpolation=cv2.INTER_AREA)
        at = pictures[i][0]
        cv2.putText(cell, f"{int(at) // 60}:{int(at) % 60:02d} {looks[i]['overlay']:.2f} {looks[i]['paint'] * 1000:.0f}", (4, 262), 0, .55, (0, 255, 255), 2)
        cells.append(cell)
    while len(cells) % 4:
        cells.append(np.zeros_like(cells[0]))
    cv2.imwrite(str(out / f"{card['id'][:8]}.jpg"), np.vstack([np.hstack(cells[i:i + 4]) for i in range(0, len(cells), 4)]), [1, 72])
    return row


def safely(work, *given):
    try:
        return work(*given)
    except Exception as error:
        print('fault', repr(error)[:150], flush=True)
        return None


def main(order, shard, shards, out):
    import metro_index as m
    m.cv2.setNumThreads(1)
    judge, cards, started = m.Judge(), json.loads(Path(order).read_text(encoding='utf-8'))[shard::shards], time.monotonic()
    out.mkdir(parents=True, exist_ok=True)
    rows = []
    with ThreadPoolExecutor(12) as readers, ThreadPoolExecutor(3) as workers:
        for row in workers.map(lambda card: safely(survey, card, judge, m, out, readers) or {**card, 'fault': 'failed'}, cards):
            rows.append(row)
            print(row['id'][:8], row.get('size'), round(row.get('seconds', 0)), 'clear', row.get('clear'), 'pictures', len(row.get('looks', ())), row.get('fault', ''), f'{time.monotonic() - started:.0f}s', flush=True)
            (out / f'rows-{shard}.json').write_text(json.dumps(rows, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')


if __name__ == '__main__':
    if sys.argv[1] == 'decode':
        decode(sys.argv[2])
    else:
        main(sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), Path(sys.argv[4]))
