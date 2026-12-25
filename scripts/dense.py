"""dense.py <shard> <shards>: every key frame of the chosen clips, whole and with its time, 25 on a page. For adverts, faces and names of sellers."""
import json, subprocess, sys, http.client
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import authors, tempfile
import metro_index as m

shard, shards = int(sys.argv[1]), int(sys.argv[2])
cards = json.loads(Path('extra/dense.json').read_text(encoding='utf-8'))[shard::shards]
Path('out').mkdir(exist_ok=True)
m.kuaishou_frames.CLIP_LIMIT = 64 << 20


def work(card):
    try:
        count = min(100, max(12, round(card['duration'] / 1.6)))
        codec, stream, times, duration, ratio = m.kuaishou_frames.key_frames(card['preview'].split('?')[0], count)
        # The stream is cut at the parameter sets every frame begins with, so pages can be read by themselves.
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / ('clip.' + codec)
            path.write_bytes(stream)
            for page in range(0, len(times), 25):
                subprocess.run([sys.executable, 'scripts/authors.py', 'draw', str(path), f"out/{card['id']}-{page // 25}.jpg", json.dumps(times), '5', '400', str(page), '25'], capture_output=True, timeout=120, check=True)
        return f"{card['id']} {duration:.0f}s {len(times)} frames"
    except (ValueError, OSError, http.client.HTTPException, subprocess.SubprocessError, StopIteration, KeyError, IndexError) as error:
        return f"{card['id']} {type(error).__name__} {error}"[:120]


with ThreadPoolExecutor(4) as workers:
    lines = list(workers.map(work, cards))
Path(f'out/list-{shard}.txt').write_text('\n'.join(lines))
print(len(lines), 'clips')
