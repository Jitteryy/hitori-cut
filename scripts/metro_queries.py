"""Choose what to ask Kuaishou next.

One search answers with six clips, so new clips come from new wordings. Every query keeps its
own record of unseen clips and confirmed hits. A word that brings hits lifts every untried query
with the same word, the wordings of confirmed hits (author, hashtags, caption) become new queries,
and captions of all other clips supply names of tools and further wordings, so the search never
runs out of questions. A query that answers with clips already known to show a cheat is a watch post: a new
clip of that kind is likely to turn up there, so it is asked again sooner.
"""
import math
import re

GAMES = ('地铁逃生', 'PUBG地铁逃生', '国际服地铁逃生', '和平精英地铁逃生', 'pubgmobile地铁逃生')
LOOKS = ('绘制', '骨骼绘制', '方框射线', '透视', '人物透视', '全身骨骼', '红体', '绿体', '黄体', '白体', '紫体', '粉体', '蓝体',
         '人物上色', '人物染色', '人物发光', '人物描边', '血条距离', '显示距离', '天线透视', '方框骨骼', '全图透视', '穿墙透视',
         '红色骨骼', '绿色骨骼', 'ESP', '雷达透视', '物资透视', '挂圈', '范围', '上色', '单透', '内透', '全透', '框透', '白框', '热成像',
         '除草', '聚点', '据点')
TOOLS = ('科技', '外挂', '开挂', '辅助', '内核', '直装', '改文件', '战神文件', 'VN文件', 'ios改文件', 'ios绘制', '免越狱', '模拟器科技',
         '自瞄', '追踪', '子弹追踪', '锁头', '夏普', '宙斯', '枭东', '驱动绘制', '插件', '框架', '过检测', '稳定科技', '高科技',
         '文件战神', '安卓改文件', '定制文件', '上色文件', '范围文件', 'ios直装', 'MVP直装', 'ios免越狱', 'VN', 'sharp', '自瞄追踪', '暴力追踪',
         '腰射', '掩体预判', '磁吸', '开桂', '挂壁', '科技仔', '科技护航', '护航',
         # What sellers and players of these tools call them. Measured: a few such words find most of the known clips.
         '绘制辅助', '纯绘制', '单绘制', 'Via绘制', 'lua绘制', '绘制漏打', '稳定奔放', '内部直装', '公益直装', '英雄直装', '四叶草直装', '暴力熊直装',
         '改文件测评', '直装测评', '内核测评', '稳定功能', '配置文件', 'obb', '功能obb', 'pak', '全防', '稳定全防', '子追', '过防', '微自瞄', '暴力自瞄',
         '拉闸', '鬼头', '彩体', '苹果科技', '安卓科技', '手搓科技', '国体科技', '鸡腿将军', 'MVP将军', 'winIOS', '高风险',
         '内部', '公益', '国体加速', '私人文件', '无敌文件', '内部辅助', '公益辅助', 'WR全防', '熙文件', '肄琳全防', '筱聆',
         # The usual excuse: "effects added afterwards, nothing against the rules". The best words measured so far.
         '后期ps', '后期PS无违规', '后期制作无违规', '视频为后期ps', '视频为后期ps并无违规', '视频效果均为后期PS', '无任何违规', '无资质推广')
SCENES = ('实战', '打架', '打图', '击杀', '击杀集锦', '一穿四', '灭队', '乱杀', '素材', '第一视角', '反馈', '录屏',
          '最新', '新赛季', '新版本', '今日')
# Captions of modified files name the game version, which leads to older clips.
VERSIONS = tuple(f'{major}.{minor}' for major, minors in ((2, range(10)), (3, range(10)), (4, range(6))) for minor in minors)
PLACES = ('雷达站', '前线农场', '北极基地', '蓝港', '福地', '钢铁阵线', '辐射区', '第五地图', '新图')
ENGLISH = ('metro royale hack', 'metro royale esp', 'metro royale cheat', 'pubg metro royale wallhack', 'metro royale aimbot',
           'metro royale vip mod', 'pubgm metro hack gameplay', 'pubg mobile metro royale esp hack', 'metro royale solo vs squad hack')

# People who post one such clip may post more. Further words after the name brought nothing in 466 searches.
AUTHOR = ('地铁逃生', '')

METRO = re.compile(r'地铁|地鐵|metro', re.I)
# Cheats are sold under names like 呆呆内部, RB全防 or 刀疤直装.
NAMED = re.compile(r'(?:[A-Za-z0-9]{1,8}|[\u4e00-\u9fff]{1,5})(?:内部|全防|国体|直装|内核|绘制|改文件|鬼头|内透|免越狱|加速|公益)')
JUNK = re.compile(r'https?:|@|[\ud800-\udfff]')
COOLDOWN = 6 * 3600
PAUSE = 30 * 3600
WORDS = (*LOOKS, *TOOLS), (*SCENES, *PLACES)


def seeds():
    """Every fixed wording, cheapest combinations first."""
    pairs = [(game, look) for look in (*LOOKS, *TOOLS) for game in GAMES]
    triples = [(GAMES[(i + j) % len(GAMES)], look, scene)
               for i, look in enumerate((*LOOKS, *TOOLS)) for j, scene in enumerate(SCENES)]
    places = [('地铁逃生', place, tool) for place in PLACES for tool in ('科技', '绘制', '透视', '外挂', '改文件')]
    versions = [('地铁逃生', version, tool) for version in VERSIONS for tool in ('改文件', '科技', '直装', '绘制', '绿体')]
    return [''.join(parts) for parts in (*pairs, *triples, *places, *versions)] + list(ENGLISH)


def usable(author):
    return len(author) > 1 and not JUNK.search(author)


def ideas(title):
    """Queries made of one caption: its hashtags and first phrases, always about Metro Royale."""
    tags = re.findall(r'#([^\s#@]{2,18})', title)
    lead = re.split(r'[#@\n]', title, maxsplit=1)[0]
    phrases = [part for part in re.split(r'[\s,，。.!！?？、:：;；|~…\[\]【】()（）]+', lead) if 3 <= len(part) <= 18]
    for part in (*tags, *phrases[:3]):
        if not JUNK.search(part):
            yield part if METRO.search(part) else '地铁逃生' + part


def named(query):
    return bool(NAMED.fullmatch(query.removeprefix('PUBG')))


def names(text):
    """Names of tools, alone and with the game. They find clips whose captions mention neither."""
    for part in re.split(r'[\s#@,，。.!！?？、:：;；|~…\[\]【】()（）]+', text):
        if named(part):
            yield part
            yield 'PUBG' + part.removeprefix('PUBG')


def leftovers(card):
    """Questions worth asking because of a new clip, even when the clip itself is of no use."""
    yield from names(f"{card['title']} {card.get('author', '')}")
    if METRO.search(card['title']):
        yield from ideas(card['title'])


def wordings(item):
    """New queries suggested by one confirmed clip."""
    title, author = item.get('t', ''), item.get('a', '')
    if usable(author):
        for word in AUTHOR:
            yield f'{author} {word}'.rstrip()
    yield from ideas(title)
    # The name of a tool finds its clips even when their captions do not mention the mode.
    for tag in re.findall(r'#([^\s#@]{2,18})', title):
        if not METRO.search(tag) and any(word in tag for word in (*LOOKS, *TOOLS)):
            yield tag
    yield from names(f'{title} {author}')


def outlook(stats):
    """A function: hits to expect from one search with a wording, judged by the words in it."""
    searches, hits = (sum(row[i] for row in stats.values()) for i in (0, 3))
    mean = (hits + 1) / (searches + 8)

    def lift(word):
        # A word needs about ten searches before its own record outweighs the average.
        rows = [row for query, row in stats.items() if word in query]
        return (sum(row[3] for row in rows) + 10 * mean) / (sum(row[0] for row in rows) + 10) / mean
    lifts = [{word: lift(word) for word in words} for words in WORDS]

    def expected(query):
        value = mean
        for known in lifts:
            # Words overlap ('改文件' is part of 'ios改文件'), so matches are averaged, not multiplied.
            found = [ratio for word, ratio in known.items() if word in query]
            if found:
                value *= math.prod(found) ** (1 / len(found))
        return min(1.5, max(mean / 5, value))
    return expected


def plan(stats, items, now, count, rng, further=()):
    """Pick `count` queries: mostly the ones expected to bring new hits, always some untried ones.

    `stats` maps a query to [uses, last use, unseen clips, hits, known cheats in the last answer].
    `further` are untried wordings from captions of other clips. The draw is Thompson
    sampling for a Poisson rate: an untried wording gets a fair chance and a barren one fades away.
    """
    derived = dict.fromkeys(query for item in sorted(items, key=lambda item: -item['n'])[:400] for query in wordings(item))
    # Captions of ordinary clips hardly ever lead to a cheat: only a few of them join a round.
    tools, spare = ([query for query in further if named(query) == wanted] for wanted in (True, False))
    pool = dict.fromkeys([*derived, *seeds(), *stats, *tools, *rng.sample(spare, min(len(spare), count // 8))])
    expected = outlook(stats)

    def draw(query):
        uses, last, unseen, hits, known = stats.get(query, (0, 0, 0, 0, 0))
        if uses and now - last < (COOLDOWN if unseen >= uses else PAUSE / 2 if known > 1 else PAUSE):
            return None
        # The outlook weighs as much as three searches. The wording of a confirmed clip starts
        # from at least .1 hits, a watch post from .02 for every known cheat it shows.
        # Unseen clips only break ties.
        prior = 3 * max(expected(query), .1 if query in derived else 0, .02 * known)
        return rng.gammavariate(prior + hits, 1 / (3 + uses)) + .01 * rng.gammavariate(1 + unseen, 1 / (3 + uses))
    scored = [(value, query) for query in pool for value in (draw(query),) if value is not None]
    scored.sort(reverse=True)
    chosen = [query for _, query in scored[:count]]
    # When most wordings are resting, captions fill up the round: an idle search finds nothing.
    unused = [query for query in spare if query not in pool]
    return chosen + rng.sample(unused, min(len(unused), count - len(chosen)))
