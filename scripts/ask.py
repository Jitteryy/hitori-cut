"""ask.py <shard> <shards> <minutes> <wave>: ask the public search and keep the cards nobody has judged with the second look."""
import json, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import metro_index as m

shard, shards, minutes, wave = int(sys.argv[1]), int(sys.argv[2]), float(sys.argv[3]), int(sys.argv[4])
lists = json.loads(Path('extra/ask.json').read_text(encoding='utf-8'))
seen = set(json.loads(Path('extra/seen.json').read_text()))
size = 5400
questions = [*lists['first'], *lists['again']][wave * size:(wave + 1) * size][shard::shards]
end, cards, log, failures, started = time.monotonic() + minutes * 60, {}, [], 0, time.monotonic()
with ThreadPoolExecutor(3) as workers:
    waiting, running = iter(questions), {}
    while True:
        # A search page that stops answering is left alone.
        while len(running) < 3 and failures < 12 and time.monotonic() < end:
            query = next(waiting, None)
            if query is None:
                break
            running[workers.submit(m.search, query)] = query
        if not running:
            break
        job = next(as_completed(running))
        query = running.pop(job)
        try:
            found = job.result()
            failures = 0
        except m.ImportFailure:
            log.append([query, []])
            failures += 1
            continue
        except (OSError, ValueError, subprocess.SubprocessError):
            failures += 1
            continue
        log.append([query, [card['id'] for card in found]])
        for card in found:
            cards.setdefault(card['id'], card | {'q': query})
        if len(log) % 200 == 0:
            print(len(log), 'asked', len(cards), 'cards', sum(i[2:] not in seen for i in cards), 'open', round(time.monotonic() - started), 's', flush=True)
print('asked', len(log), 'of', len(questions), 'cards', len(cards), 'failures', failures)
Path('cards').mkdir(exist_ok=True)
Path(f'cards/cards-{shard}.json').write_text(json.dumps({'cards': list(cards.values()), 'log': log}, ensure_ascii=False), encoding='utf-8')
