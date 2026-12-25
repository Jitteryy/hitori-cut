"""Find Metro Royale fights with clearly visible cheats and keep a growing public library.

Runs on an isolated GitHub runner, never on the media VPS: search, read key frames, let a
small network look at the pictures and remember what was already checked. Captions decide
what to check first and rule out other games and the game's own report review. They never let
a clip in: only pictures decide what gets into the library.
"""
import base64
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed
import http.client
from itertools import islice
import json
import math
import os
from pathlib import Path
import random
import re
import struct
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
from urllib.parse import quote, urlsplit

os.environ['OPENCV_FFMPEG_CAPTURE_OPTIONS'] = 'protocol_whitelist;file|format_whitelist;mov,h264,hevc'
import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / 'backend'), str(ROOT / 'scripts')]
from kuaishou_service import USER_AGENT, ImportFailure, discovery_items, discovery_preview
import kuaishou_frames
import metro_queries

MODEL = ROOT / 'scripts/metro'
FEED = 'https://media.157.228.191.202.sslip.io/api/kuaishou/discover?feed=1'
SEARCH = 'https://semlp-partner.kuaishou.com/dynamic?query='
WIDTH, HEIGHT = 800, 448
TOKEN = re.compile('3x[a-z0-9]{13}')
# Clips a person took out for good, with the reason. The site leaves them out as well, whatever the published list says.
REFUSED = frozenset(json.loads((ROOT / 'src/metro-refused.json').read_text(encoding='utf-8')))
# Clips a person let in although the network does not see the cheat clearly enough, or not at all. Each with what a search says of it.
ACCEPTED = json.loads((ROOT / 'scripts/metro/accepted.json').read_text(encoding='utf-8'))
# Every fifth good clip of the library lies between this and the bar of the network: such ones are written down for a person to look at.
DOUBT = .45
# So large a share of a picture in pure red, green or blue counts like a drawn cheat, but only for that person.
PAINT = .008
# Raise it when clips are looked at in another way: the second look at known clips then begins anew.
RULE = 2
SHORTEST, LONGEST = 6, 480
# What a broken or missing file usually does.
BROKEN = ValueError, OSError, http.client.HTTPException, subprocess.SubprocessError, StopIteration, KeyError, IndexError, struct.error
# Recordings of this length may be a whole match. They need another look: see metro_matches.py.
WHOLE = 480, 2400
FRAMES, DETAIL = 12, 24
# They mostly wait for a server on the other side of the world.
WORKERS = 32
# GitHub starts only a tenth of the scheduled runs, so one round uses its time: three searches at once answer 75 questions a minute.
QUERIES = 3000
# So many questions are asked before the names in the answers are looked at, and so many new clips are enough for one round and the next.
WAVE, ENOUGH = 200, 4000
# The search takes this share of a round. One machine looks at two hundred clips a minute.
SEARCHING = .6
# What a clip says for its author: words of cheats in the caption, or only the name of the mode.
CHEATER, PLAYER = 10, 1
LIBRARY_LIMIT, CHECKED_LIMIT, BACKLOG_LIMIT, QUERY_LIMIT, LEAD_LIMIT, IDEA_LIMIT, WHOLE_LIMIT, PEOPLE_LIMIT, NEAR_LIMIT = 3000, 150000, 3000, 30000, 200, 4000, 600, 8000, 400
METRO = re.compile(r'地铁|地鐵|metro|метро', re.I)
MOD = re.compile(r'文件|战神|上色|染色|[红绿白黄紫粉蓝彩]体|内透|发光|荧光|描边|高亮|\bobb\b|绘制|透视|透視|方框|射线|骨骼|内核|直装|免越狱|追踪|外挂|开挂|自瞄|科技|辅助|\besp\b|hack|cheat|wallhack|подсветк|чит', re.I)
ACTION = re.compile(r'实战|打架|打图|击杀|灭队|反杀|一穿四|乱杀|清图|1v[234]|gameplay|kills?|геймплей|килл', re.I)
# The report review, where the game itself paints every player, usually names itself.
REVIEW = re.compile(r'巡查|巡警|巡检|审判|猎鹰|鹰眼|举报')
# A caption about another game is believed, unless it names this one as well.
GAME = re.compile(r'地铁逃生|和平精英|刺激战场|吃鸡|pubg', re.I)
OTHER = re.compile(r'地铁跑酷|王者荣耀|火影忍者|荒野行动|穿越火线|暗区突围|三角洲|无畏契约|英雄联盟|第五人格|使命召唤|永劫无间|金铲铲|原神|崩坏|光遇|蛋仔派对'
                   r'|香肠派对|迷你世界|我的世界|元梦之星|生死狙击|逆战|明日之后|荒野乱斗|QQ飞车|汤姆猫|csgo|valorant|roblox|minecraft|free ?fire', re.I)
TALK = re.compile(r'教程|教学|下载|安装|开箱|灵敏度|招募|讲解|举报|反外挂|封禁|解说|直播回放|tutorial', re.I)


def eligible(card, shortest=SHORTEST, longest=LONGEST):
    return bool(TOKEN.fullmatch(card.get('id', '')) and card['id'] not in REFUSED and shortest <= card.get('duration', 0) <= longest
                and not REVIEW.search(f"{card['title']} {card.get('author', '')}")
                and (GAME.search(card['title']) or not OTHER.search(card['title']))
                and discovery_preview([{'url': card.get('preview')}], card['id']))


def priority(card):
    """Checking order only. Every eligible clip is still judged by its frames."""
    text = unicodedata.normalize('NFKC', card['title'])
    return (3 * bool(METRO.search(text)) + 2 * bool(MOD.search(text)) + bool(ACTION.search(text))
            - 2 * bool(TALK.search(text)) + (card['duration'] <= 60))


def about(title, author=''):
    """Whether a caption is about this game. Lessons in geometry have drawn lines and the words for them as well."""
    return bool(GAME.search(f'{title} {author}') or METRO.search(f'{title} {author}') and not OTHER.search(title))


def poster(card):
    """The question for further clips of the same person, and what this one says for them. Empty for somebody who plays something else."""
    author, text = card.get('author', ''), unicodedata.normalize('NFKC', f"{card['title']} {card.get('author', '')}")
    if not about(text) or REVIEW.search(text) or not metro_queries.usable(author):
        return {}
    worth = CHEATER * bool(MOD.search(text) and not TALK.search(text)) or PLAYER * bool(METRO.search(text))
    return {metro_queries.person(author): worth} if worth else {}


# --- Search -------------------------------------------------------------------------------

def fetch(url, limit, seconds):
    return subprocess.run(['curl', '-q', '-fsS', '--max-time', str(seconds), '--max-filesize', str(limit),
                           '-A', USER_AGENT, '-H', 'Accept-Language: zh-CN,zh;q=0.9', url],
                          capture_output=True, check=True, timeout=seconds + 5).stdout


def search(query):
    return discovery_items(fetch(SEARCH + quote(query), 1_500_000, 15).decode('utf-8', 'replace'))


def gather(queries, deadline, find=search, feed=None):
    """Cards of all answered queries as {id: card}, and what every query returned."""
    cards, answers, silent, failures = {}, {}, [], 0
    try:
        for card in (feed or (lambda: json.loads(fetch(FEED, 4_000_000, 45))['items']))():
            cards.setdefault(card['id'], card)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError):
        print('importer feed unavailable, using own search only')
    with ThreadPoolExecutor(3) as workers:
        waiting = iter(queries)
        running = {}
        while True:
            # A blocked or broken search page must not be hammered with the whole plan.
            while len(running) < 3 and failures < 12 and time.monotonic() < deadline:
                query = next(waiting, None)
                if query is None:
                    break
                running[workers.submit(find, query)] = query
            if not running:
                break
            job = next(as_completed(running))
            query = running.pop(job)
            try:
                found = job.result()
                failures = 0
            except (ImportFailure, OSError, ValueError, subprocess.SubprocessError) as error:
                failures += 1
                if isinstance(error, ImportFailure):
                    silent.append(query)
                continue
            answers[query] = [card['id'] for card in found]
            for card in found:
                cards.setdefault(card['id'], card)
    # A page without clips is an answer too, unless the search as a whole stopped working.
    if failures < 12:
        answers.update(dict.fromkeys(silent, ()))
    return cards, answers


def ask(questions, people, stats, deadline, find, feed, new, tagged=()):
    """A whole round of questions, wave by wave. Whoever posts clips of this game is asked for by name in the next wave.

    Half of a wave are names, a quarter are `tagged` questions, and the plan fills the rest. `people` maps the question for
    a name to what speaks for it and grows on the way. `new` tells whether a clip is worth a look.
    """
    cards, answers, asked, rest, tagged = {}, {}, set(), iter(questions), iter(tagged)
    while True:
        room = min(WAVE, QUERIES - len(asked))
        wave = [query for query in sorted(people, key=people.get, reverse=True) if query not in stats and query not in asked][:room // 2]
        for source, most in (tagged, len(wave) + room // 4), (rest, room):
            asked.update(wave)
            wave += islice((query for query in source if query not in asked), most - len(wave))
        asked.update(wave)
        found, said = gather(wave, deadline, find, feed)
        answers.update(said)
        for query, worth in sum(map(Counter, map(poster, found.values())), Counter()).items():
            people[query] = max(worth, people.get(query, 0))
        for key, card in found.items():
            cards.setdefault(key, card)
        if len(said) <= len(wave) / 2 or len(asked) >= QUERIES or time.monotonic() >= deadline or sum(map(new, cards.values())) >= ENOUGH:
            return cards, answers
        # The importer has one list, and it was read at the beginning.
        feed = list


# --- Pictures -----------------------------------------------------------------------------

def picture(frame):
    """The game picture as the network expects it. Portrait reposts keep it between bars."""
    height, width = frame.shape[:2]
    if height > width:
        half = round(width * 9 / 32)
        frame = frame[height // 2 - half:height // 2 + half]
    return cv2.resize(frame, (WIDTH, HEIGHT), interpolation=cv2.INTER_AREA)[..., ::-1]


def decode(path, count, step=0.):
    """Child process: raw RGB frames to stdout, so a corrupt file cannot stop the scan."""
    cv2.setNumThreads(1)
    video = cv2.VideoCapture(path, cv2.CAP_FFMPEG)
    rate = video.get(cv2.CAP_PROP_FPS)
    if not 1 <= rate <= 240:
        rate = 30
    shown, index = 0, 0
    while shown < count and video.grab():
        if index >= shown * step * rate:
            ok, frame = video.retrieve()
            if not ok:
                break
            if min(frame.shape[:2]) < 160 or max(frame.shape[:2]) > 4096:
                return
            sys.stdout.buffer.write(picture(frame).tobytes())
            shown += 1
        index += 1


decoders = threading.BoundedSemaphore(max(2, os.cpu_count() or 2))


def child_frames(data, suffix, count, step=0.):
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / ('clip.' + suffix)
        path.write_bytes(data)
        with decoders:
            result = subprocess.run([sys.executable, __file__, 'decode', str(path), str(count), str(step)],
                                    capture_output=True, timeout=40, check=True)
    raw = np.frombuffer(result.stdout, np.uint8)
    return raw[:len(raw) // (WIDTH * HEIGHT * 3) * (WIDTH * HEIGHT * 3)].reshape(-1, HEIGHT, WIDTH, 3)


def clip_frames(card, count=FRAMES, skip=()):
    """(times, RGB frames) spread over the whole clip, and its width / height."""
    codec, stream, times, duration, ratio = kuaishou_frames.key_frames(card['preview'], count, skip)
    frames = child_frames(stream, codec, len(times)) if times else np.empty((0, HEIGHT, WIDTH, 3), np.uint8)
    if not skip and len(frames) < 8 and duration <= 90:
        # Sparse key frames: read the beginning of the file and step through it instead.
        reader = kuaishou_frames.Reader(card['preview'])
        try:
            data = reader.read(0, 1 << 20)
            size = min(reader.size, 6 << 20)
            while len(data) < size:
                data += reader.read(len(data), min(1 << 20, size - len(data)))
        finally:
            reader.close()
        step = duration * min(1, len(data) / reader.size) / count
        whole = child_frames(data, 'mp4', count, step)
        if len(whole) > len(frames):
            return [round(i * step, 2) for i in range(len(whole))], whole, ratio
    return times[:len(frames)], frames, ratio


def strength(looks, key='overlay'):
    """How well the cheat shows in the clearest third of the pictures. One odd frame is no proof."""
    best = sorted((look[key] for look in looks), reverse=True)
    return float(np.mean(best[:max(3, math.ceil(len(best) / 3))]))


class Judge:
    """The network: is a cheat overlay drawn and how large, is it Metro Royale, is it a fight, which style.

    `patrol` marks the game's own report review. There the game itself paints every player, so the
    picture looks like a cheat although nobody is playing with one.
    """

    def __init__(self, folder=MODEL):
        import onnxruntime
        self.settings = json.loads((folder / 'metro.json').read_text(encoding='utf-8'))
        self.session = onnxruntime.InferenceSession(str(folder / self.settings['model']),
                                                    providers=['CPUExecutionProvider'])
        self.references = np.array(self.settings['references'], np.float32)
        self.centre = np.array(self.settings['centre'], np.float32)
        self.lock = threading.Lock()

    def look(self, frames):
        batch = np.ascontiguousarray(frames).transpose(0, 3, 1, 2).astype(np.float32)
        with self.lock:
            overlay, scene, style, area = self.session.run(['overlay', 'scene', 'style', 'area'], {'frames': batch})
        return [{'overlay': float(o), 'metro': float(s[0]), 'fight': float(s[1]), 'patrol': float(s[2]), 'style': v, 'area': float(a)}
                for o, s, v, a in zip(overlay, scene, style, area)]

    def cheats(self, looks, strong=None):
        """Numbers of the frames that prove a drawn cheat. Empty when the proof is not enough."""
        rules = self.settings
        clear = [i for i, look in enumerate(looks) if look['overlay'] >= rules['overlay']]
        if (len(looks) < 4 or len(clear) < 2 or strength(looks) < (strong or rules['strong'])
                or np.mean([looks[i]['patrol'] for i in clear]) >= rules['patrol']):
            return []
        return clear

    def style(self, looks):
        """What sets this overlay apart. All overlays share most of their raw vector, so the average one is removed."""
        style = np.mean([look['style'] * look['overlay'] for look in looks], axis=0)
        style = style / (np.linalg.norm(style) + 1e-6) - self.centre
        return style / (np.linalg.norm(style) + 1e-6)

    def verdict(self, times, looks, strong=None):
        """None, or the evidence that makes this clip worth watching."""
        clear = self.cheats(looks, strong)
        if not clear:
            return None
        metro, fight = (float(np.mean(sorted((look[key] for look in looks), reverse=True)[:max(3, len(looks) // 2)]))
                        for key in ('metro', 'fight'))
        if metro < self.settings['metro'] or fight < self.settings['fight']:
            return None
        style = self.style([looks[i] for i in clear])
        near = float(np.max(self.references @ style))
        # Playback opens at the first moment, so a doubtful frame must not be the first one.
        sure = [i for i in clear if looks[i]['overlay'] >= (self.settings['overlay'] + strength(looks)) / 2]
        moments = [sure[round(i)] for i in np.linspace(0, len(sure) - 1, min(len(sure), 12))]
        return {'s': round(100 * strength(looks)), 'z': round(1000 * strength(looks, 'area')),
                'c': round(100 * len(clear) / len(looks)), 'f': round(100 * fight), 'r': round(100 * max(0, near)),
                'm': [round(times[i], 1) for i in moments],
                'v': base64.b64encode(np.clip(np.round(style * 127), -127, 127).astype(np.int8).tobytes()).decode()}


def paint(frame):
    """The share of a picture in pure red, green, blue or violet, without the edges where the game has its buttons.

    Modified files of the game paint players and things like that, and the network was never shown such a picture. The
    game itself keeps to teal fog, a light blue sky and yellow loot.
    """
    view = cv2.resize(frame[HEIGHT // 10:HEIGHT * 17 // 20], (400, 168), interpolation=cv2.INTER_AREA)
    hue, colour, light = cv2.split(cv2.cvtColor(view, cv2.COLOR_RGB2HSV))
    pure = (hue <= 5) | (hue >= 174) | (hue >= 50) & (hue <= 75) | (hue >= 113) & (hue <= 145)
    return float((pure & (colour >= 175) & (light >= 150)).mean())


def see(judge, frames):
    return [{**look, 'paint': paint(frame)} for look, frame in zip(judge.look(frames), frames)]


def painted(looks):
    """The same looks for a person, to whom a painted player is a cheat like any other."""
    return [{**look, 'overlay': max(look['overlay'], min(1., look['paint'] / PAINT / 2)), 'area': max(look['area'], look['paint'])} for look in looks]


def examine(card, judge, load=clip_frames, near=None, known=False):
    """(evidence or None, whether a cheat is visible at all). The evidence that is not enough goes into `near`.

    The network has already judged a `known` clip. Only what it cannot see is worth another look.
    """
    times, frames, ratio = load(card)
    if len(frames) < 4:
        raise ValueError('too few frames')
    if known and sum(paint(frame) >= PAINT for frame in frames) < 2:
        return None, False
    looks = see(judge, frames)
    # A flash of an overlay in a long clip deserves a second, denser look.
    if max(look['overlay'] for look in looks) >= judge.settings['overlay'] / 2 and card['duration'] > 20:
        more_times, more, _ = load(card, DETAIL, tuple(times))
        if len(more):
            both = sorted(zip([*times, *more_times], [*looks, *see(judge, more)]), key=lambda pair: pair[0])
            times, looks = [pair[0] for pair in both], [pair[1] for pair in both]
    evidence = judge.verdict(times, looks)
    doubt = None if evidence or near is None else judge.verdict(times, painted(looks), DOUBT)
    if doubt:
        near[card['id']] = {**doubt, 'x': round(ratio, 2)}
    return evidence and {**evidence, 'x': round(ratio, 2)}, bool(judge.cheats(looks))


# --- Library ------------------------------------------------------------------------------

def entry(card, evidence, now):
    parts = urlsplit(card['preview'])
    item = {'id': card['id'], 't': card['title'][:200], 'd': round(card['duration'], 1),
            'p': f'https://{parts.netloc}{parts.path}', 'n': now, **evidence}
    if card.get('author'):
        item['a'] = card['author'][:60]
    return item


def still_public(item):
    """True when the CDN serves the file, False when it clearly says that the file is gone, None without a clear answer."""
    parts = urlsplit(item['p'])
    connection = http.client.HTTPSConnection(parts.netloc, timeout=10)
    try:
        connection.request('GET', parts.path, headers={'Range': 'bytes=0-1', 'User-Agent': 'Mozilla/5.0'})
        return {200: True, 206: True, 403: False, 404: False, 410: False}.get(connection.getresponse().status)
    except (http.client.HTTPException, OSError):
        return None
    finally:
        connection.close()


def vanished(items, alive, now, others=()):
    """Ids of deleted clips. When many seem to be gone at once, the servers refuse this runner and nothing is believed.

    A server may refuse a single file for other reasons too. So the first refusal only leaves the mark `g`, and the
    clip is gone when the next round is refused as well: that is another runner with another address.
    """
    with ThreadPoolExecutor(8) as workers:
        answers = [(item, public) for item, public in zip(items, workers.map(alive, items)) if public is not None]
    marked = {item['id'] for item in items if 'g' in item}
    refused = {item['id'] for item, public in answers if not public}
    # A short list that is refused as a whole tells nothing by itself. Clips of another list show whether anything is served.
    if others and refused and len(refused) == len(answers) <= 3:
        with ThreadPoolExecutor(8) as workers:
            if not any(workers.map(alive, others)):
                return []
    for item, public in answers:
        if public:
            item.pop('g', None)
    # Refused clips with a mark were expected, the others tell whether the servers refuse everything.
    fresh, lost = sum(item['id'] not in marked for item, _ in answers), len(refused - marked)
    if lost > max(3, fresh // 4) or len(refused) > 3 and lost == fresh:
        return []
    for item in items:
        if item['id'] in refused - marked:
            item['g'] = now
    return refused & marked


def build(library, state, judge, now, seconds, rng=random, find=search, feed=None, load=clip_frames, alive=still_public, again=False):
    """One round: ask new questions, look at new clips, extend the library.

    `again` asks about modified files of the game once more and looks a second time at clips whose captions have the words
    of cheats: the network knows nothing of painted players, and turned down every such clip.
    """
    started = time.monotonic()
    items = {item['id']: item for item in library.get('items', []) if item['id'] not in REFUSED}
    near = {key: item for key, item in state.get('near', {}).items() if key not in REFUSED}
    # Accepted clips that no earlier round has written down are looked at now.
    awaited = ACCEPTED.keys() - items.keys() - near.keys()
    checked, doubts = dict.fromkeys(state.get('checked', [])), {}
    looked, known = dict.fromkeys(state.get('looked', []) if state.get('rule') == RULE else []), {'3x' + key for key in checked} - awaited
    stats = state.get('queries', {})
    # A cheat in another mode is not for the feed, but its author may have posted a Metro clip too.
    leads = {key: lead for key, lead in state.get('leads', {}).items() if about(lead['t'], lead['a'])}
    questions, tagged = (metro_queries.files(stats, QUERIES), ()) if again else (
        metro_queries.plan(stats, [*items.values(), *leads.values()], now, QUERIES, rng, state.get('ideas', ())),
        metro_queries.tagged(stats, items.values(), QUERIES // 3, rng))
    people = dict(state.get('people', {}))

    def new(card):
        return card['id'] not in items and eligible(card) and (
            card['id'] not in known or again and card['id'][2:] not in looked and max(poster(card).values(), default=0) >= CHEATER)
    cards, answers = ask(questions, people, stats, started + seconds * SEARCHING, find, feed, new, tagged)
    cards.update((key, {'id': key, **ACCEPTED[key]}) for key in awaited)
    waiting = {card['id'] for card in state.get('backlog', [])}
    for card in state.get('backlog', []):
        cards.setdefault(card['id'], card)
    # Many a good clip has no words at all. Then the name counts.
    todo = sorted(filter(new, cards.values()), key=lambda card: priority(card) + 2 * (people.get(metro_queries.person(card.get('author', '')), 0) >= CHEATER), reverse=True)
    if not answers and not todo:
        raise RuntimeError('The search does not answer; keeping the previous library')
    # The site tells when the search was here last. Work left over from an earlier round is no search, and only moves
    # the time by a second: a page that is open takes no library without a later time.
    searched = answers or any(card['id'] not in waiting for card in todo)
    updated = now if searched else min(now, library.get('updated', now) + 1)
    fresh = {card['id'] for card in todo} - known
    whole = {card['id']: card for card in [*state.get('whole', []), *(card for key, card in cards.items() if key[2:] not in checked and eligible(card, *WHOLE))]}
    retries = state.get('retries', {})
    found, left, failed = [], [], 0

    def work(card):
        if time.monotonic() - started >= seconds:
            return 'late', None, False
        try:
            return 'done', *examine(card, judge, load, doubts, card['id'] in known)
        except BROKEN:
            return 'failed', None, False
        except Exception as error:
            # Anything else counts as a failed clip too.
            print(card['id'], 'failed:', repr(error)[:200])
            return 'failed', None, False
    with ThreadPoolExecutor(WORKERS) as workers:
        for card, (outcome, evidence, cheat) in zip(todo, workers.map(work, todo)):
            key = card['id']
            if outcome == 'failed':
                failed += 1
                retries[key] = retries.get(key, 0) + 1
            if outcome == 'late' or outcome == 'failed' and retries[key] < 3:
                left.append(card)
                continue
            retries.pop(key, None)
            checked[key[2:]] = looked[key[2:]] = None
            if key in doubts:
                near[key] = entry(card, doubts[key], now)
            if evidence:
                items[key] = entry(card, evidence, now)
                found.append(key)
            elif cheat and about(card['title'], card.get('author', '')):
                leads[key] = {'t': card['title'][:200], 'a': card.get('author', '')[:60], 'n': now}
    for key in ACCEPTED.keys() & near.keys():
        items[key] = {**near.pop(key), 'n': now}
        found.append(key)
    if len(todo) > 20 and failed == len(todo):
        raise RuntimeError('No previews decoded; keeping the previous library')
    for query, ids in answers.items():
        uses, _, seen, good, _ = stats.get(query, [0] * 5)
        # The same six clips come again for most questions. What was new long ago must not keep such a question in front.
        stats[query] = [uses + 1, now, seen // 2 + sum(key in fresh for key in ids), good + sum(key in found for key in ids),
                        sum(key in items or key in leads for key in ids)]
    ideas = [query for query in dict.fromkeys([*state.get('ideas', ()), *(query for card in todo for query in metro_queries.leftovers(card))])
             if query not in stats]

    # Authors delete clips. Re-check the entries that were refused last time and those that were verified longest ago.
    oldest = sorted(items.values(), key=lambda item: ('g' not in item, item.get('k', item['n'])))[:60]
    lost = vanished(oldest, alive, now)
    for item in oldest:
        item['k'] = now
    for key in lost:
        del items[key]
        # The same clip under a new address may come back.
        checked.pop(key[2:], None)
    kept = sorted(items.values(), key=lambda item: item['n'])[-LIBRARY_LIMIT:]
    total = library.get('checked', 0) + len(todo) - len(left)
    recent = [round_ for round_ in library.get('rounds', []) if now - round_[0] < 7 * 86400][-300:]
    recent.append([now, len(answers), len(todo) - len(left), len(found)])
    known = {card['id'] for card in left}
    kept_fields = ('id', 'title', 'author', 'duration', 'preview')
    return ({'version': 2, 'updated': updated, 'checked': total, 'rounds': recent, 'items': kept},
            {'version': 1, 'checked': list(checked)[-CHECKED_LIMIT:],
             'queries': dict(sorted(stats.items(), key=lambda pair: pair[1][1])[-QUERY_LIMIT:]),
             'leads': dict(sorted(leads.items(), key=lambda pair: pair[1]['n'])[-LEAD_LIMIT:]),
             'ideas': sorted(rng.sample(ideas, len(ideas)), key=metro_queries.named, reverse=True)[:IDEA_LIMIT],
             'people': dict(sorted(((query, count) for query, count in people.items() if query not in stats), key=lambda pair: -pair[1])[:PEOPLE_LIMIT]),
             'near': dict(sorted(near.items(), key=lambda pair: pair[1]['n'])[-NEAR_LIMIT:]),
             # What was looked at by the present rule.
             'looked': list(looked)[-CHECKED_LIMIT:], 'rule': RULE,
             'retries': {key: count for key, count in retries.items() if key in known},
             # Counted by metro_matches.py, kept between the steps.
             'wholeRetries': state.get('wholeRetries', {}),
             'whole': [{k: card[k] for k in kept_fields if k in card} for card in list(whole.values())[-WHOLE_LIMIT:]],
             'backlog': [{k: card[k] for k in kept_fields if k in card} for card in left[:BACKLOG_LIMIT]]})


def main(folder):
    library_file, state_file = folder / 'library.json', folder / 'state.json'
    library, state = (json.loads(path.read_bytes()) if path.exists() else {} for path in (library_file, state_file))
    # The job ends after 70 minutes, and long recordings, the last clips and the setup need their share.
    seconds = min(50, float(os.environ.get('SCAN_MINUTES') or 40)) * 60
    before = len(library.get('items', []))
    library, state = build(library, state, Judge(), int(time.time()), seconds, again=bool(os.environ.get('SECOND_LOOK')))
    stamp, asked, looked, found = library['rounds'][-1]
    print(f'searches {asked}, clips checked {looked}, new hits {found}, library {before} -> {len(library["items"])}, '
          f'waiting {len(state["backlog"])}, long recordings waiting {len(state["whole"])}, names waiting {len(state["people"])}, doubtful {len(state["near"])}, checked in total {library["checked"]}')
    for path, value in ((library_file, library), (state_file, state)):
        path.write_text(json.dumps(value, ensure_ascii=False, separators=(',', ':')) + '\n', encoding='utf-8')


if __name__ == '__main__':
    if sys.argv[1] == 'decode':
        decode(sys.argv[2], int(sys.argv[3]), float(sys.argv[4]))
    else:
        cv2.setNumThreads(1)
        main(Path(sys.argv[1]))
