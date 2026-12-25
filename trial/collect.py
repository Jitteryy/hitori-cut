"""collect.py <shard> <shards> <cards.json>: every text, its box and every face on the key frames of each clip, and a sheet to look at."""
import json, os, subprocess, sys, tempfile, time
from pathlib import Path
os.environ['OPENCV_FFMPEG_CAPTURE_OPTIONS'] = 'protocol_whitelist;file|format_whitelist;mov,h264,hevc'
import cv2, numpy as np
import kuaishou_frames as k
from rapidocr_onnxruntime import RapidOCR
WIDE, MOST, GAP = 1280, 40, 2.5


def choose(samples, duration, count):
    """Key frames from the very first to the last one, at least GAP seconds apart."""
    gap, out = max(GAP, duration / count), []
    for s in samples:
        if 0 < s[2] <= k.FRAME_LIMIT and (not out or s[0] - out[-1][0] >= gap - .05): out.append(s)
    last = samples[-1]
    if out and last[0] - out[-1][0] > 1 and 0 < last[2] <= k.FRAME_LIMIT: out.append(last)
    return out[:count + 2]


def load(card):
    k.spread = choose
    codec, stream, times, duration, ratio = k.key_frames(card['preview'], MOST, (), 40 << 20)
    frames = []
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / ('clip.' + codec); path.write_bytes(stream)
        video = cv2.VideoCapture(str(path), cv2.CAP_FFMPEG)
        while len(frames) < len(times):
            ok, f = video.read()
            if not ok: break
            z = WIDE / max(f.shape[:2]); frames.append(cv2.resize(f, None, fx=z, fy=z, interpolation=cv2.INTER_AREA) if z < 1 else f)
        size = [int(video.get(3)), int(video.get(4))]
        video.release()
    return times[:len(frames)], frames, duration, size


shard, shards = int(sys.argv[1]), int(sys.argv[2])
cards = json.loads(Path(sys.argv[3]).read_text('utf-8'))[shard::shards]
ocr, out = RapidOCR(), Path('out'); out.mkdir(exist_ok=True)
face = None
try: face = cv2.FaceDetectorYN.create('face.onnx', '', (320, 320), .6)
except Exception as e: print('no faces:', type(e).__name__, str(e)[:200])
spent = [0., 0., 0.]
with open(out / f'texts-{shard}.jsonl', 'w', encoding='utf-8') as file:
    for n, card in enumerate(cards):
        a = time.monotonic()
        try: times, frames, duration, size = load(card)
        except Exception as e: print(n, 'failed', type(e).__name__); continue
        b = time.monotonic(); rows, faces, cells = [], [], []
        for f in frames:
            h, w = f.shape[:2]
            found, _ = ocr(f, use_cls=False)
            rows.append([[t, round(float(s), 2), *(round(float(v), 3) for v in (min(p[0] for p in q) / w, min(p[1] for p in q) / h, max(p[0] for p in q) / w, max(p[1] for p in q) / h))] for q, t, s in found or []])
        c = time.monotonic()
        if face is not None:
            for f in frames:
                h, w = f.shape[:2]; face.setInputSize((w, h)); _, got = face.detect(f)
                faces.append([[round(float(g[0] / w), 3), round(float(g[1] / h), 3), round(float(g[2] / w), 3), round(float(g[3] / h), 3), round(float(g[14]), 2)] for g in (got if got is not None else [])])
        d = time.monotonic(); spent = [spent[0] + b - a, spent[1] + c - b, spent[2] + d - c]
        file.write(json.dumps({'id': card['id'], 'g': card['g'], 't': card['t'], 'a': card['a'], 'd': duration, 'size': size, 'at': times, 'rows': rows, 'faces': faces}, ensure_ascii=False) + '\n'); file.flush()
        columns = 4 if size[0] >= size[1] else 8; wide = 400 if columns == 4 else 200
        for t, f in zip(times, frames):
            cell = cv2.resize(f, (wide, round(wide * f.shape[0] / f.shape[1])), interpolation=cv2.INTER_AREA)
            for colour, line in ((0, 0, 0), 4), ((0, 255, 255), 1): cv2.putText(cell, f'{t:.1f}', (4, 16), 0, .5, colour, line)
            cells.append(cell)
        if cells:
            cells += [np.zeros_like(cells[0])] * (-len(cells) % columns)
            cv2.imwrite(str(out / f"{card['id']}.jpg"), np.vstack([np.hstack(cells[i:i + columns]) for i in range(0, len(cells), columns)]), [1, 72])
        print(n, len(times), 'pictures', round(b - a, 1), round(c - b, 1), round(d - c, 1), flush=True)
print('seconds: read %.0f, texts %.0f, faces %.0f' % tuple(spent))
