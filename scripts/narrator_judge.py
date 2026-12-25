"""Judges the takes of the recorded narrator and chooses one for every line.

A take comes with what was measured on the runner (check.json): what a recogniser heard, the time of every word, where a stress meter hears
the stress, the sounds as a phonetic recogniser wrote them, the pitch and the pace. The meters are noisy, so a fault counts only when a
second look agrees; what stays doubtful is listed for new takes.
"""
import glob, json, os, re

VOWELS = 'аеёиоуыэюя'
# The voice reads without marks and knows these words better than the marks of the texts do, or both ways are right: number of the vowel.
ALSO = {'одиннадцать': (1,), 'катки': (0,), 'сравниваешь': (0,), 'остановиться': (3,), 'кто-нибудь': (0,), 'что-нибудь': (0,), 'нужны': (0, 1), 'деньгах': (0, 1), 'поднял': (0, 1), 'по-моему': (1,), 'автографы': (1,), 'баю-бай': (0, 2)}
WORD = r"[А-Яа-яЁё+]*[А-Яа-яЁё]+(?:-[А-Яа-яЁё+]+)*"

def dist(a, b):
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, y in enumerate(b, 1): p, d[j] = d[j], min(d[j] + 1, d[j - 1] + 1, p + (x != y))
    return d[-1]
def sounds(t):
    """The same sounds are written in several ways: «не» and «ни», «-ться» and «-тся». Only what can be heard is compared."""
    t = re.sub(r'[^а-я]', '', t.replace('+', '').lower().replace('ё', 'е'))
    for a, b in (('сщ', 'щ'), ('тся', 'ца'), ('ться', 'ца'), ('дц', 'ц'), ('тц', 'ц'), ('ого', 'ово'), ('его', 'ево'), ('сч', 'щ'), ('зч', 'щ'), ('чт', 'шт'), ('чн', 'шн'), ('вств', 'ств'), ('стн', 'сн'), ('здн', 'зн'), ('лнц', 'нц')): t = t.replace(a, b)
    t = t.translate(str.maketrans('оеэяюйыбвгджз', 'аиииуиипфктшс')).replace('ъ', '').replace('ь', '')
    return re.sub(r'(.)\1+', r'\1', t)

def phonetic_stress(ipa, s, e, count):
    """Which vowel of the word the phonetic recogniser marks, when it heard as many vowels as there are."""
    out, marked = [], False
    for t, c in ipa:
        if t < s - .05 or t > e + .04: marked = c == '`'; continue
        if c == '`': marked = True
        elif c in 'aɐəoɔeɛiɪɨuʊæʉɵ': out.append(marked); marked = False
    return out.index(True) if len(out) == count and sum(out) == 1 else None

def judge(r, text):
    """(faults, doubts, points). Faults make a take useless, points choose among good ones: fewer are better."""
    faults, doubts, points = [], [], 0.
    if r.get('bad') or 'words2' not in r: return ['nothing heard'], [], 99.
    off = dist(sounds(text), sounds(r['heard']))
    if off > 2: faults.append(f'words: {off} sounds off, heard «{r["heard"]}»')
    elif off: doubts.append(f'words: {off} off, heard «{r["heard"]}»')
    points += off
    words = r['words2']
    for w in words:
        n = sum(c in VOWELS for c in w['word'].lower())
        if n < 2 or w['want'] is None: continue
        second, right = phonetic_stress(r['ipa'], w['s'], w['e'], n), ALSO.get(w['word'].lower(), (w['want'],))
        if w['best'] is not None and w['best'] not in right:
            if second in right: doubts.append(f'stress {w["word"]}: meters disagree'); points += .3
            else: faults.append(f'stress {w["word"]}: want {w["want"]}, heard {w["best"]}, second {second}')
        elif second is not None and second not in right: doubts.append(f'stress {w["word"]}: second meter says {second}'); points += .5
    if r['cut']: doubts.append('the end may be cut'); points += 1.5
    if r['gap'] > .6: doubts.append(f'pause {r["gap"]}'); points += r['gap']
    end = r['sec'] - r['tail'] - (words[-1]['e'] or 0) if words and words[-1]['e'] else 0
    if end > .55: faults.append(f'something after the end, {end:.2f} s')
    elif end > .4: doubts.append(f'long end {end:.2f} s')
    front = (words[0]['s'] or 0) - r['lead'] if words and words[0]['s'] else 0
    if front > .35: faults.append(f'something before the first word, {front:.2f} s')
    if r['clip'] > 20: doubts.append('clipped'); points += 1
    letters = len(re.sub(r'[^а-яёА-ЯЁ]', '', text))
    slow, fast = (9.5, 20) if letters < 45 else (12, 19)
    if not slow <= r['cps'] <= fast: (faults if r['cps'] < 8.5 or r['cps'] > 21 else doubts).append(f'pace {r["cps"]}'); points += 1
    if not 140 <= r['f0'] <= 290: (faults if r['f0'] < 115 or r['f0'] > 340 else doubts).append(f'pitch {r["f0"]}'); points += 1
    if r['spread'] < 1.6: doubts.append(f'flat {r["spread"]}'); points += .5
    points += abs(r['cps'] - 15.5) * .05 + max(0, 3.2 - r['ovr']) - (r.get('ut') or 3) * .1
    return faults, doubts, points

def takes(runs):
    """Every take of these folders with its file."""
    for run in runs:
        for f in sorted(glob.glob(os.path.join(run, '*', 'check.json'))):
            for r in json.load(open(f, encoding='utf-8')): yield {**r, 'path': os.path.join(os.path.dirname(f), r['file'])}

def choose(runs, texts, ruled=None):
    """{id: (take, faults, doubts)}: the best take of every line. `ruled`: files that were looked at by hand, {file: true or false}."""
    ruled, best = ruled or {}, {}
    for r in takes(runs):
        if r['id'] not in texts: continue
        faults, doubts, points = judge(r, texts[r['id']])
        verdict = ruled.get(r['file'])
        if verdict is True: faults, doubts, points = [], [], points - 5
        if verdict is False: faults = [*faults, 'ruled out by hand']
        score = (len(faults), points)
        if r['id'] not in best or score < best[r['id']][0]: best[r['id']] = (score, r, faults, doubts)
    return {k: v[1:] for k, v in best.items()}
