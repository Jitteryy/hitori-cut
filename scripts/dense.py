"""The whole length of a few clips for the eye: a picture every 1.5 s, and every text on them. dense.py <shard> <shards> <cards.json>"""
import json, sys
from pathlib import Path
import cv2, numpy as np
import metro_index as m
from rapidocr_onnxruntime import RapidOCR


def whole(card, path):
    reader = m.kuaishou_frames.Reader(card['preview'], 20, 130 << 20)
    try:
        data = [reader.read(0, 1 << 20)]
        at = len(data[0])
        while at < reader.size:
            data.append(reader.read(at, min(4 << 20, reader.size - at)))
            at += len(data[-1])
    finally:
        reader.close()
    path.write_bytes(b''.join(data))


def frames(path, step):
    video = cv2.VideoCapture(str(path), cv2.CAP_FFMPEG)
    rate = video.get(cv2.CAP_PROP_FPS)
    rate = rate if 1 <= rate <= 240 else 30
    shown = index = 0
    while video.grab():
        if index >= shown * step * rate:
            ok, f = video.retrieve()
            if not ok:
                return
            k = 1280 / max(f.shape[:2])
            yield index / rate, cv2.resize(f, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else f
            shown += 1
        index += 1


if __name__ == '__main__':
    shard, shards = int(sys.argv[1]), int(sys.argv[2])
    cards = json.loads(Path(sys.argv[3]).read_text())[shard::shards]
    ocr, judge, out = RapidOCR(), m.Judge(), Path('out')
    (out / 'dense').mkdir(parents=True, exist_ok=True)
    with open(out / f'dense-{shard}.jsonl', 'w', encoding='utf-8') as file:
        for card in cards:
            path = Path('t-' + card['id'] + '.mp4')
            try:
                whole(card, path)
                step = max(1.5, card['duration'] / 190)
                cells, times, rows, looks, ratio = [], [], [], [], 0
                for k, (at, f) in enumerate(frames(path, step)):
                    h, w = f.shape[:2]
                    ratio = w / h
                    times.append(round(at, 1))
                    l = judge.look(m.picture(f)[None])[0]
                    looks.append([round(l[n], 2) for n in ('overlay', 'metro', 'fight', 'patrol')])
                    if k % 2 == 0:
                        found, _ = ocr(f, use_cls=False)
                        rows.append([times[-1], [[t, round(float(s), 2), *(round(float(v), 3) for v in (min(p[0] for p in b) / w, min(p[1] for p in b) / h, max(p[0] for p in b) / w, max(p[1] for p in b) / h))]
                                                 for b, t, s in found or []]])
                    width, height = (400, 225) if w >= h else (225, 400)
                    c = cv2.resize(f, (width, height), interpolation=cv2.INTER_AREA)
                    t = f'{int(at) // 60}:{int(at) % 60:02d} {l["overlay"]:.2f}'
                    cv2.putText(c, t, (4, height - 6), 0, .45, (0, 0, 0), 4)
                    cv2.putText(c, t, (4, height - 6), 0, .45, (0, 255, 255), 1)
                    cells.append(c)
                columns, lines = (5, 8) if ratio >= 1 else (9, 5)
                for page in range(0, len(cells), columns * lines):
                    part = cells[page:page + columns * lines]
                    part += [np.zeros_like(part[0])] * (-len(part) % columns)
                    cv2.imwrite(str(out / 'dense' / f"{card['id']}-{page // (columns * lines)}.jpg"),
                                np.vstack([np.hstack(part[i:i + columns]) for i in range(0, len(part), columns)]), [1, 80])
                file.write(json.dumps({'id': card['id'], 'x': round(ratio, 2), 'd': card['duration'], 'at': times, 'looks': looks, 'rows': rows}, ensure_ascii=False) + '\n')
                file.flush()
                print(card['id'], len(times), flush=True)
            except Exception as error:
                print(card['id'], type(error).__name__, error, flush=True)
            finally:
                path.unlink(missing_ok=True)
