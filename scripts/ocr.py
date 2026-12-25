"""Texts on the key frames of a few clips: ocr.py <shard> <shards> <cards.json>"""
import json, sys, http.client, subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import cv2, numpy as np
import metro_index as m
from rapidocr_onnxruntime import RapidOCR


def raw(card, count=12):
    codec, stream, times, _, _ = m.kuaishou_frames.key_frames(card['preview'], count)
    path = Path('t-' + card['id'] + '.' + codec)
    path.write_bytes(stream)
    video, frames = cv2.VideoCapture(str(path), cv2.CAP_FFMPEG), []
    while len(frames) < len(times):
        ok, f = video.read()
        if not ok:
            break
        k = 1280 / max(f.shape[:2])
        frames.append(cv2.resize(f, None, fx=k, fy=k, interpolation=cv2.INTER_AREA) if k < 1 else f)
    path.unlink()
    return times, frames


if __name__ == '__main__':
    shard, shards = int(sys.argv[1]), int(sys.argv[2])
    cards = json.loads(Path(sys.argv[3]).read_text())[shard::shards]
    ocr = RapidOCR()
    Path('out').mkdir(exist_ok=True)
    with open(f'out/ocr-{shard}.jsonl', 'w', encoding='utf-8') as file:
        for card in cards:
            try:
                times, frames = raw(card)
            except Exception as error:
                print(card['id'], type(error).__name__, error)
                continue
            rows = []
            for f in frames:
                h, w = f.shape[:2]
                found, _ = ocr(f, use_cls=False)
                rows.append([[t, round(float(s), 2), *(round(float(v), 3) for v in (min(p[0] for p in b) / w, min(p[1] for p in b) / h, max(p[0] for p in b) / w, max(p[1] for p in b) / h))]
                             for b, t, s in found or []])
            file.write(json.dumps({'id': card['id'], 'x': w / h, 'at': times, 'rows': rows}, ensure_ascii=False) + '\n')
            file.flush()
            print(card['id'], len(rows), sum(map(len, rows)), flush=True)
