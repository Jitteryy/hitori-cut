"""mask.py <shard> <shards> <cards.json>: does the cheat stay when the player's own figure is wiped out? Bright skins of the player look like painted bodies."""
import json, sys, zlib
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import cv2, numpy as np
import metro_index as m
import second


def wipe(frame, x0, x1, y0, y1):
    """The area becomes a smooth patch made of its own surroundings."""
    a, b, c, d = round(y0 * m.HEIGHT), round(y1 * m.HEIGHT), round(x0 * m.WIDTH), round(x1 * m.WIDTH)
    out = np.array(frame)
    left, right = out[a:b, max(0, c - 24):c].mean(1), out[a:b, d:d + 24].mean(1)
    left, right = (cv2.blur(v.reshape(-1, 1, 3), (1, 41)) for v in (left, right))
    k = np.linspace(0, 1, d - c)[None, :, None]
    out[a:b, c:d] = left * (1 - k) + right * k
    return out


AREAS = {'a': (.36, .60, .42, 1.), 'b': (.38, .56, .55, 1.), 'c': (.30, .64, .36, 1.)}

if __name__ == '__main__':
    shard, shards = int(sys.argv[1]), int(sys.argv[2])
    cards = [c for c in json.loads(Path(sys.argv[3]).read_text()) if zlib.crc32(c['id'].encode()) % shards == shard]
    judge = m.Judge()
    m.kuaishou_frames.CLIP_LIMIT = 24 << 20
    Path('out').mkdir(exist_ok=True)

    def work(card):
        try:
            times, frames, looks, ratio, view, tried, first = second.study({**card, 'w': 2}, judge)
            row = {'id': card['id'], 'at': [round(t, 1) for t in times], 'view': view}
            for key in 'overlay', 'metro', 'patrol', 'area':
                row[key] = [round(l[key], 3) for l in looks]
            for name, area in AREAS.items():
                again = second.look(judge, np.stack([wipe(f, *area) for f in frames]))
                row[name] = [round(l['overlay'], 3) for l in again]
            if card.get("w") == 3:
                Path("out/full").mkdir(exist_ok=True)
                second.full(Path("out/full") / f"{card['id']}.jpg", times, frames, looks)
            return row
        except Exception as error:
            return {'id': card['id'], 'error': f'{type(error).__name__} {error}'[:90]}
    with ThreadPoolExecutor(6) as workers, open(f'out/mask-{shard}.jsonl', 'w') as file:
        for row in workers.map(work, cards):
            file.write(json.dumps(row) + '\n')
            file.flush()
