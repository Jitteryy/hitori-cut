"""One wide sweep: many new wordings, every new clip judged by the production rule, long recordings judged with more frames.

`wide.py ask <shard> <shards> <minutes>` writes cards-<shard>.jsonl, `wide.py judge <shard> <shards> <minutes> <folder>` writes looks and sheets.
"""
import json, os, random, subprocess, sys, time, zlib, http.client
from concurrent.futures import ThreadPoolExecutor, as_completed
from pathlib import Path
import metro_index as m
import metro_queries as q
import cv2, numpy as np

SLANG = '挂 挂哥 挂逼 挂狗 锁头挂 锁头仔 透视挂 自瞄挂 追踪挂 神仙 神仙打架 科技党 科技哥 科技玩家 科技主播 主播开挂 主播科技 陪玩科技 护航科技 黑科技 过检 防封 不封号 暗挂 明挂 演技挂 变态挂 暴力挂 内存挂 硬件挂 DMA 模拟器挂 ipad科技 越狱科技 巨魔 巨魔直装 巨魔科技 ipa 注入器 虚拟机科技 卡密 人物高亮 荧光人物 全图挂 人物方框 射线 显血 骨骼 方框 无后座 甩枪 漏打 内部科技 开科技 不开挂 全员科技 对面科技 科技对决 挂王 孤儿挂 体验服 国体 无视掩体 穿墙 天眼 显示敌人 敌人标记 看见敌人位置 人物轮廓 红色人物 绿色人物 彩色人物 发光人物 夜视 除雾 去草'.split()
CONTEXT = '五图 七图 八图 六图 四图 三图 二图 一图 迷雾荒岛 异变密林 实验基地 苏尔南 冰封列车 高级雷达站 高级辐射区 进阶 英雄局 私人服 亚服 南美服 欧服 日韩服 美服 雷达站 前线农场 北极基地 蓝港 福地 钢铁阵线 辐射区 对峙前线 M4 M416 AKM MK14 妹控 AMR MG3 M250 法玛斯 HK50 特劳斯 六级甲 全六 满编 热成像 狙 SVD 喷子 手枪 赤手空拳 一级甲 跑刀 单四 单排 双排 三排 单人四排 清图 屠图 带老板 扶贫 撤离 百万撤离 蹲人 拉枪 对枪 追杀 刚枪 守楼 摸金 跑图 直播 直播切片 主播 深夜 赛季初 赛季末 更新后 复仇 反打 残血 极限 最强 第三人称 录像 回放 原声'.split()
WHOLE = '整局 全程 完整版 长视频 一镜到底 无剪辑 全过程 直播录像 直播回放 十分钟 二十分钟 从头到尾 一整局 完整一局'.split()
PAYING = 'ios改文件 驱动绘制 VN文件 ios绘制 骨骼绘制 战神文件 宙斯 模拟器科技 稳定科技 内透 插件 子弹追踪 夏普 改文件 人物透视 物资透视 框架 辅助 绘制 雷达透视 天线透视 免越狱 追踪 人物上色 枭东 黄体 人物发光 锁头 科技 透视 自瞄 外挂 开挂 内核 直装 方框射线 全身骨骼 绿体 红体 白体'.split()


def questions(state):
    asked = set(state['queries'])
    rng = random.Random(25)
    long = [f'地铁逃生{word}{whole}' for whole in WHOLE for word in (*PAYING, *rng.sample(SLANG, 24))]
    first = [f'{game}{word}{place}' for word in PAYING for place in CONTEXT for game in ('地铁逃生',)]
    second = [f'地铁逃生{word}{place}' for word in SLANG for place in rng.sample(CONTEXT, 26)] + [f'{game}{word}' for word in SLANG for game in q.GAMES]
    names = [idea for idea in state['ideas'] if q.named(idea)] + [x for x in q.seeds() if x not in asked]
    # Unusual mixtures reach clips no plain wording shows: two cheat words and the way sellers excuse themselves.
    pairs = [f'{a}{b}{c}' for a in PAYING for b in rng.sample(SLANG, 6) for c in ('地铁逃生',)]
    result = [x for x in dict.fromkeys([*names, *long, *first, *second, *pairs]) if x not in asked]
    head = len(names) + len(long)
    tail = result[head:]
    rng.shuffle(tail)
    return result[:head] + tail


def second(state, before):
    """The second sweep: the wordings of what the first one accepted, names of tools from new captions, then the international game by its own names."""
    asked = set(state['queries']) | set(before['asked'])
    rng = random.Random(26)
    games = ('国际服地铁逃生', 'PUBG地铁逃生', 'pubgmobile地铁逃生')
    first = [x for item in before['accepted'] for x in q.wordings(item)] + before['names']
    whole = [f'{rng.choice(games)}{word}{length}' for length in WHOLE for word in (*PAYING, *SLANG)]
    mixed = [f'{game}{word}{place}' for word in (*PAYING, *rng.sample(SLANG, 40)) for place in CONTEXT for game in games]
    rng.shuffle(mixed)
    return [x for x in dict.fromkeys([*first, *whole, *mixed]) if x not in asked]


def ask(shard, shards, minutes):
    state = json.loads(Path('data/state.json').read_text(encoding='utf-8'))
    before = json.loads(Path('extra/before.json').read_text(encoding='utf-8'))
    mine = second(state, before)[shard::shards]
    end, cards, log, failures, started = time.monotonic() + minutes * 60, {}, [], 0, time.monotonic()
    print('questions', len(mine) * shards, 'mine', len(mine), flush=True)
    with ThreadPoolExecutor(3) as workers:
        waiting, running = iter(mine), {}
        while True:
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
            except (m.ImportFailure, OSError, ValueError, subprocess.SubprocessError):
                failures += 1
                continue
            log.append([query, [card['id'] for card in found]])
            for card in found:
                cards.setdefault(card['id'], card | {'q': query})
            if len(log) % 100 == 0:
                print(len(log), 'asked', len(cards), 'cards', round(time.monotonic() - started), 's', flush=True)
    print('asked', len(log), 'cards', len(cards), 'failures', failures)
    out = Path('out')
    out.mkdir(exist_ok=True)
    (out / f'cards-{shard}.json').write_text(json.dumps({'cards': list(cards.values()), 'log': log}, ensure_ascii=False), encoding='utf-8')


def long_frames(card, count, skip=()):
    codec, stream, times, duration, ratio = m.kuaishou_frames.key_frames(card['preview'], count, skip)
    return times, (m.child_frames(stream, codec, len(times)) if times else np.empty((0, m.HEIGHT, m.WIDTH, 3), np.uint8)), ratio


def sheet(path, times, frames, looks, cols=6):
    cells = []
    for at, frame, look in zip(times, frames, looks):
        cell = cv2.resize(frame[..., ::-1], (400, 224), interpolation=cv2.INTER_AREA)
        text = f"{int(at) // 60}:{int(at) % 60:02d}  {look['overlay']:.2f} m{look['metro']:.1f}"
        cv2.putText(cell, text, (6, 18), 0, .55, (0, 0, 0), 4)
        cv2.putText(cell, text, (6, 18), 0, .55, (0, 255, 255), 1)
        cells.append(cell)
    while len(cells) % cols:
        cells.append(np.zeros_like(cells[0]))
    cv2.imwrite(str(path), np.vstack([np.hstack(cells[i:i + cols]) for i in range(0, len(cells), cols)]), [1, 80])


def judge(shard, shards, minutes, folder):
    state = json.loads(Path('data/state.json').read_text(encoding='utf-8'))
    library = json.loads(Path('data/library.json').read_text(encoding='utf-8'))
    checked = set(state['checked']) | {item['id'][2:] for item in library['items']} | set(json.loads(Path('extra/before.json').read_text(encoding='utf-8'))['seen'])
    cards = {}
    for file in sorted(Path(folder).rglob('cards-*.json')):
        for card in json.loads(file.read_text(encoding='utf-8'))['cards']:
            cards.setdefault(card['id'], card)
    longest, m.LONGEST = m.LONGEST, 2400
    fresh = [c for c in cards.values() if c['id'][2:] not in checked and m.eligible(c)]
    mine = [c for c in fresh if zlib.crc32(c['id'].encode()) % shards == shard]
    # Long recordings first: they are few and the reason for this sweep.
    mine.sort(key=lambda c: (-(c['duration'] >= 480), -m.priority(c)))
    print('cards', len(cards), 'fresh', len(fresh), 'long', sum(c['duration'] >= 480 for c in fresh), 'mine', len(mine), flush=True)
    judge_ = m.Judge()
    m.kuaishou_frames.INDEX_LIMIT, m.kuaishou_frames.CLIP_LIMIT, m.kuaishou_frames.SAMPLE_LIMIT = 16 << 20, 64 << 20, 200000
    end = time.monotonic() + minutes * 60
    out = Path('out')
    (out / 'sheets').mkdir(parents=True, exist_ok=True)

    def work(card):
        if time.monotonic() > end:
            return card, 'late', None
        try:
            whole = card['duration'] >= 480
            times, frames, ratio = long_frames(card, 24) if whole else m.clip_frames(card)
            if len(frames) < 4:
                return card, 'few', None
            looks = judge_.look(frames)
            if max(look['overlay'] for look in looks) >= judge_.settings['overlay'] / 2 and card['duration'] > 20:
                more_times, more, _ = (long_frames if whole else m.clip_frames)(card, 72 if whole else m.DETAIL, tuple(times))
                if len(more):
                    both = sorted(zip([*times, *more_times], [*frames, *more], [*looks, *judge_.look(more)]), key=lambda row: row[0])
                    times, frames, looks = map(list, zip(*both))
            evidence = judge_.verdict(times, looks)
            cheat = bool(judge_.cheats(looks))
            row = {'id': card['id'], 'x': round(ratio, 2), 'ov': [round(l['overlay'], 2) for l in looks], 'me': [round(l['metro'], 2) for l in looks],
                   'fi': [round(l['fight'], 2) for l in looks], 'pa': [round(l['patrol'], 2) for l in looks], 'at': [round(t, 1) for t in times],
                   'ok': evidence and {**evidence, 'x': round(ratio, 2)}, 'cheat': cheat}
            clear = sum(l['overlay'] >= .5 for l in looks)
            near = clear >= 3 and m.strength(looks) >= .6 and sum(l['metro'] >= .5 for l in looks) >= len(looks) / 2
            if evidence or cheat or near or whole and clear >= 3:
                sheet(out / 'sheets' / f"{'ok' if evidence else 'near' if near else 'no'}-{round(card['duration'])}-{card['id']}.jpg", times, frames, looks)
            return card, 'done', row
        except (ValueError, OSError, http.client.HTTPException, subprocess.SubprocessError, StopIteration, KeyError, IndexError) as error:
            return card, f'{type(error).__name__} {error}'[:80], None

    counts = {}
    with ThreadPoolExecutor(m.WORKERS) as workers, open(out / f'looks-{shard}.jsonl', 'w', encoding='utf-8') as file:
        for card, state_, row in workers.map(work, mine):
            counts[state_] = counts.get(state_, 0) + 1
            file.write(json.dumps({'card': {k: card.get(k) for k in ('id', 'title', 'author', 'duration', 'preview', 'q')}, 'state': state_, 'row': row}, ensure_ascii=False) + '\n')
            if row and (row['ok'] or row['cheat']):
                print('ACCEPT' if row['ok'] else 'cheat only', card['id'], round(card['duration']), card.get('author'), card['title'][:60], '|', card.get('q'), flush=True)
    print(sorted(counts.items(), key=lambda pair: -pair[1])[:12])


if __name__ == '__main__':
    if sys.argv[1] == 'ask':
        ask(int(sys.argv[2]), int(sys.argv[3]), float(sys.argv[4]))
    else:
        cv2.setNumThreads(1)
        judge(int(sys.argv[2]), int(sys.argv[3]), float(sys.argv[4]), sys.argv[5])
