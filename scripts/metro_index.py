"""Build the public frame index on an isolated runner, never on the media VPS."""
from concurrent.futures import ThreadPoolExecutor
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import unicodedata

os.environ['OPENCV_FFMPEG_CAPTURE_OPTIONS'] = 'protocol_whitelist;file|format_whitelist;mov'
import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'backend'))
from kuaishou_service import discovery_preview

FEED = 'https://media.157.228.191.202.sslip.io/api/kuaishou/discover?feed=1'
LIMIT = 8 * 1024 * 1024
TOKEN = re.compile('3x[a-z0-9]{13}')
METRO = re.compile(r'地铁逃生|地鐵逃生|metro\s*royale|метро\s*роял', re.I)
MOD = re.compile(r'改文件|战神文件|文件战神|上色|染色|[红绿白黄]体|绘制|透视|透視|方框|射线|骨骼|内核|直装|免越狱|追踪|夏普|宙斯|枭东|外挂|自瞄|科技|\besp\b|wallhack|подсветк', re.I)
ACTION = re.compile(r'实战|打架|打图|击杀|灭队|反杀|一穿四|乱杀|清图|1v[234]|gameplay|kills?|геймплей|килл', re.I)
EXCLUDE = re.compile(r'训练|靶场|特训|练枪|教程|教学|技巧|下载|安装|开箱|灵敏度|bug|招募|设置|滤镜|讲解|巡查|举报|反外挂|封禁|猎鹰系统|后期|剪辑|演示|回放|观战|热成像|射击场|创游世界|解说|training|replay|spectat|tutorial|edited|полигон|повтор|монтаж', re.I)
# Previously checked ranges, non-Metro, spectator and post-processed examples.
REJECTED = {'3xuzebcjd2degxy', '3xs9rimtktycu9e', '3xifj8zpnaxxr2y', '3xp3u9gz4jspq92',
            '3x7ucxbzbmuyup4', '3x53xkrfzcaj5fc', '3xz6wsbpy8w4je4', '3xtb6jwn8aeyrzs',
            '3xga5wbsuvfxsb2', '3xnec27f4dngup6', '3x8egr5r3w8kcfu'}


def priority(card):
    key = card['id']
    text = unicodedata.normalize('NFKC', re.sub(r'@\S+', '', card['title']))
    if (key in REJECTED or not TOKEN.fullmatch(key) or not 5 < card.get('duration', 0) <= 300
            or not METRO.search(text) or EXCLUDE.search(text + ' ' + card.get('author', ''))
            or not discovery_preview([{'url': card.get('preview')}], key)):
        return 0
    # Captions decide the order and cost of decoding, not the verdict.
    return 1 + 2 * bool(MOD.search(text)) + bool(ACTION.search(text))


def regions(mask):
    return cv2.connectedComponentsWithStats(mask, 8)[2][1:]


def markers(frame):
    """Coordinates in a 768x400 frame. Ignore edges, kill feed and bottom HUD."""
    hsv = cv2.cvtColor(frame, cv2.COLOR_BGR2HSV)
    # A bright, body-sized yellow/white core surrounded by a separate red halo.
    # Require it near the reticle and inside a bright circular scope, not just
    # on the local avatar, inventory, a hit flash or an isolated HUD icon.
    gold = cv2.inRange(hsv, (9, 32, 218), (38, 255, 255))
    red = cv2.inRange(hsv, (0, 140, 156), (8, 255, 255)) | cv2.inRange(hsv, (168, 140, 156), (180, 255, 255))
    if all(np.mean(area) > 24 for area in (gold[100:300, 140:285], gold[100:300, 483:628], gold[:110, 305:463])):
        for x, y, w, h, size in regions(cv2.morphologyEx(gold, cv2.MORPH_CLOSE, np.ones((3, 3), np.uint8))):
            cx, cy = x + w / 2, y + h / 2
            if (abs(cx-384) < 72 and abs(cy-200) < 74 and 23 <= h <= 118 and 1.4*w <= h <= 4.6*w
                    and .26 < size/(w*h) < .94 and np.mean(red[y:y+h, x-12:x+w+12]) > 66):
                yield 'glow', cx, cy, h

    # Distinctive radar markers plus a tracking nameplate: a coloured strip
    # above a hollow, upright player box or a distance label. Require changes
    # over multiple frames, rather than an exact pixel-perfect rectangle.
    cyan = cv2.inRange(hsv, (79, 65, 185), (99, 255, 255))
    lime = cv2.inRange(hsv, (40, 87, 120), (83, 255, 255))
    yellow = cv2.inRange(hsv, (15, 37, 185), (39, 255, 255))
    for plate, box, kind in ((cyan, yellow, 'radar'), (lime, red, 'box')):
        for x, y, w, h, size in regions(cv2.morphologyEx(plate, cv2.MORPH_CLOSE, np.ones((2, 4), np.uint8))):
            cx = x + w//2
            if not (100 <= cx < 668 and 74 <= y < 246 and 34 <= w <= 98 and 5 <= h <= 18
                    and 3*h < w < 9*h and size > .62*w*h):
                continue
            if kind == 'radar':
                if np.count_nonzero(yellow[80:210, 74:201]) < 22:
                    continue
                target = box[y+h+4:y+h+67, cx-19:cx+20]
                if np.max(np.count_nonzero(target[:, :17], axis=0)) < 13 or np.max(np.count_nonzero(target[:, 22:], axis=0)) < 13:
                    continue
            else:
                target = box[y+h:y+h+49, cx-14:cx+15]
                if (np.count_nonzero(target) < 20 or np.count_nonzero(yellow[y+h+17:y+h+63, cx-12:cx+13]) < 6
                        or np.count_nonzero(target[:, :4]) + np.count_nonzero(target[:, -4:]) > 55):
                    continue
            yield kind, cx, y, h


def detect(samples):
    recent = {}
    count = 0
    for at, frame in samples:
        count += 1
        for kind, x, y, h in markers(frame):
            history = recent.setdefault(kind, [])
            if history and history[-1][0] == at:
                continue
            history[:] = [p for p in history if at-p[0] <= 4]
            history.append((at, x, y, h))
            if len(history) >= 3 and any(abs(x-a)+abs(y-b)+abs(h-c) >= 9 for _, a, b, c in history):
                return [kind, history[0][0]]
    if count < 5:
        raise ValueError('insufficient decodable frames')
    return None


def gameplay_frame(frame):
    # Portrait reposts often center a horizontal game recording between bars.
    height, width = frame.shape[:2]
    if height > width:
        half = round(width * 9 / 32)
        frame = frame[height//2-half:height//2+half]
    return cv2.resize(frame, (768, 400))


def scan(path):
    cap = cv2.VideoCapture(str(path), cv2.CAP_FFMPEG)
    try:
        fps = cap.get(cv2.CAP_PROP_FPS)
        if not 5 <= fps <= 120:
            raise ValueError('bad frame rate')
        width, height = (cap.get(prop) for prop in (cv2.CAP_PROP_FRAME_WIDTH, cv2.CAP_PROP_FRAME_HEIGHT))
        if min(width, height) < 160 or max(width, height) > 4096:
            return None

        def samples():
            next_frame = 0
            for i in range(round(22*fps)):
                if not cap.grab():
                    break
                if i >= next_frame:
                    ok, frame = cap.retrieve()
                    if not ok:
                        break
                    yield round(i/fps, 2), gameplay_frame(frame)
                    next_frame += fps/4
        return detect(samples())
    finally:
        cap.release()


def fetch_scan(card):
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / 'preview.mp4'
        subprocess.run(['curl', '-q', '-fs', '--max-time', '22', '--max-filesize', str(LIMIT),
                        '--range', f'0-{LIMIT-1}', '-o', str(path), card['preview']], check=True, timeout=25)
        with path.open('rb') as f:
            if f.read(8)[4:] != b'ftyp' or path.stat().st_size > LIMIT:
                raise ValueError('unexpected preview')
        # A corrupt MP4 cannot crash the whole scan or hang the next batch.
        child = subprocess.run([sys.executable, __file__, 'decode', str(path)], capture_output=True,
                               timeout=22, check=True)
        return json.loads(child.stdout)


def build(cards, previous, reviewed, sample=fetch_scan):
    hits = dict(previous.get('matches', {}))
    checked = dict.fromkeys(previous.get('checked', []))
    queue = sorted((c for c in cards if c['id'] not in reviewed and priority(c)), key=priority, reverse=True)
    # Older scans skipped portrait videos before reading a single frame.
    if previous.get('scanner') != 2:
        checked = dict.fromkeys(hits)
    todo = [c for c in queue if c['id'] not in checked and c['id'] not in hits]
    failed = []
    # Bound network and decoder concurrency, keeping publication order stable.
    with ThreadPoolExecutor(max_workers=2) as workers:
        jobs = [(card, workers.submit(sample, card)) for card in todo[:36]]
        for card, job in jobs:
            key = card['id']
            try:
                match = job.result()
            except (ValueError, OSError, subprocess.SubprocessError):
                failed.append(key)
                continue
            if match:
                hits[key] = [*match, card['duration']]
            checked[key] = None
    if todo and len(failed) == min(36, len(todo)):
        raise RuntimeError('No previews decoded; preserving previous index')
    return {'version': 1, 'scanner': 2, 'updated': int(time.time()), 'matches': dict(list(hits.items())[-300:]),
            'checked': list(checked)[-3000:], 'candidates': len(queue),
            'pending': max(0, len(todo)-36), 'failed': len(failed)}


if __name__ == '__main__':
    cv2.setNumThreads(1)
    if sys.argv[1] == 'decode':
        print(json.dumps(scan(sys.argv[2])))
    else:
        state = Path(sys.argv[1])
        response = subprocess.check_output(['curl', '-q', '-fsS', '--max-time', '45', '--retry', '2',
                                            '--max-filesize', '4000000', FEED])
        cards = json.loads(response)['items']
        if not cards:
            raise RuntimeError('Empty search pool')
        reviewed = {c['id'] for c in json.loads(Path('public/discovery/metro.json').read_bytes())}
        index = build(cards, json.loads(state.read_bytes()) if state.exists() else {}, reviewed)
        print('pool', len(cards), 'checked', len(index['checked']), 'hits', len(index['matches']),
              'pending', index['pending'], 'failed', index['failed'])
        state.write_text(json.dumps(index, separators=(',', ':')) + '\n', encoding='ascii')
