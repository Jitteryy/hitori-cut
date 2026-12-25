"""Judge public previews of Kwai by the production rule: `kwai_judge.py <shard> <shards> <minutes> <videos.json>`."""
import http.client, json, sys, time, zlib, subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import cv2, numpy as np
import metro_index as m
import wide

shard, shards, minutes, source = int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3]), sys.argv[4]
cv2.setNumThreads(1)
m.kuaishou_frames.INDEX_LIMIT, m.kuaishou_frames.CLIP_LIMIT, m.kuaishou_frames.SAMPLE_LIMIT = 16 << 20, 64 << 20, 200000
judge, end, out = m.Judge(), time.monotonic() + minutes * 60, Path('out')
(out / 'sheets').mkdir(parents=True, exist_ok=True)
mine = [(k, v) for k, v in json.loads(Path(source).read_text(encoding='utf-8'))['videos'].items() if zlib.crc32(k.encode()) % shards == shard]
print('mine', len(mine), flush=True)


def work(pair):
    key, video = pair
    if time.monotonic() > end:
        return key, video, 'late', None
    try:
        codec, stream, times, duration, ratio = m.kuaishou_frames.key_frames(video['u'], m.FRAMES)
        if duration < m.SHORTEST:
            return key, video, 'short', None
        frames = m.child_frames(stream, codec, len(times)) if times else []
        if len(frames) < 4:
            return key, video, 'few', None
        times = times[:len(frames)]
        looks = judge.look(frames)
        if max(l['overlay'] for l in looks) >= judge.settings['overlay'] / 2 and duration > 20:
            codec, stream, more_times, _, _ = m.kuaishou_frames.key_frames(video['u'], 72 if duration >= 480 else m.DETAIL, tuple(times))
            more = m.child_frames(stream, codec, len(more_times)) if more_times else []
            if len(more):
                rows = sorted(zip([*times, *more_times], [*frames, *more], [*looks, *judge.look(more)]), key=lambda r: r[0])
                times, frames, looks = map(list, zip(*rows))
        evidence, cheat = judge.verdict(times, looks), bool(judge.cheats(looks))
        row = {'d': round(duration, 1), 'x': round(ratio, 2), 'at': times, 'ov': [round(l['overlay'], 2) for l in looks], 'me': [round(l['metro'], 2) for l in looks],
               'fi': [round(l['fight'], 2) for l in looks], 'pa': [round(l['patrol'], 2) for l in looks], 'ok': evidence and {**evidence, 'x': round(ratio, 2)}, 'cheat': cheat}
        if evidence or cheat and sum(l['metro'] >= .5 for l in looks) >= .3 * len(looks):
            wide.sheet(out / 'sheets' / f"{'ok' if evidence else 'no'}-{round(duration)}-{key[:40]}.jpg", times, frames, looks)
        return key, video, 'done', row
    except (ValueError, OSError, http.client.HTTPException, subprocess.SubprocessError, StopIteration, KeyError, IndexError) as error:
        return key, video, f'{type(error).__name__} {error}'[:60], None


counts = {}
with ThreadPoolExecutor(m.WORKERS) as workers, open(out / f'kwai-{shard}.jsonl', 'w', encoding='utf-8') as file:
    for key, video, state, row in workers.map(work, mine):
        counts[state] = counts.get(state, 0) + 1
        file.write(json.dumps({'key': key, 'video': video, 'state': state, 'row': row}, ensure_ascii=False) + '\n')
        if row and (row['ok'] or row['cheat']):
            print('ACCEPT' if row['ok'] else 'cheat only', row['d'], row['x'], video['a'], video['via'], key[:30], flush=True)
print(counts)
