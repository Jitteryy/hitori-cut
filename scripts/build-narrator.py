"""Builds the recorded narrator: public/narrator/*.ogg, src/youtube/narrator-pack.json and src/youtube/narrator-ids.json.

  python scripts/build-narrator.py FFMPEG LINES.json RULED.json RUN_DIR...

LINES.json: [{id, theme, text}] of every saying with its number variants. RUN_DIR: folders with the takes of the runners, each with a
check.json (narrator_judge.py). RULED.json: {file: true or false} for takes that were looked at by hand.
Every take is only cleaned: silence at the ends and pauses over .35 s go, a little less mud and a little more presence, a soft compressor,
one loudness. Then it becomes an Opus stream of its own; the streams of a theme stand one after another in a file (a chained Ogg, so any
player plays it), and the index knows the bytes, the samples and the time of every word.
A file of the present pack whose lines all still say the same stays as it is, under its name; new lines get files of their own. Without the
old narrator-pack.json everything is built anew.
"""
import hashlib, json, os, re, struct, subprocess, sys, tempfile, wave
from concurrent.futures import ProcessPoolExecutor
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import narrator_judge as judge

SR, LUFS, PEAK, RATE = 48000, -16., .85, '48k'
# Themes that are heard together lie together, so a film loads fewer files. A group over the limit becomes several files.
GROUPS = [('hello', 'hello helloMany start next'), ('opening', 'halt third waited bet paid run late'), ('kill', 'kill knock multi more shots quiet'), ('count', 'count1 count2 count3 count4 count5 count6 count7 count8 count9 count10 duel tense'),
          ('sum', 'sum'), ('end', 'channel end endPlain'), ('before', 'before loot'), ('cheat', 'cheat'), ('boast', 'boast'), ('honest', 'honest'), ('viewer', 'viewer'), ('story', 'story'), ('loot', 'lootJoke'), ('calm', 'calm')]
LIMIT = 1_150_000

def ffmpeg(ff, args, data=None): return subprocess.run([ff, '-v', 'error', '-threads', '1', *args], input=data, capture_output=True, check=True).stdout
def frames(x, h): return np.sqrt((x[:len(x) // h * h].reshape(-1, h) ** 2).mean(1)) + 1e-9
def weighting(q):
    """The two filters of BS.1770 at 48 kHz, as a curve."""
    z = np.exp(-2j * np.pi * q / SR); f = lambda b, a: (b[0] + b[1] * z + b[2] * z * z) / (1 + a[0] * z + a[1] * z * z)
    return f((1.53512485958697, -2.69169618940638, 1.19839281085285), (-1.69065929318241, .73248077421585)) * f((1, -2, 1), (-1.99004745483398, .99007225036621))
def loudness(x):
    n = 1 << int(np.ceil(np.log2(len(x) + SR // 2))); y = np.fft.irfft(np.fft.rfft(x, n) * weighting(np.fft.rfftfreq(n, 1 / SR)), n)[:len(x)]
    s = np.r_[0, np.cumsum(y ** 2)]; block = min(len(x), int(.4 * SR)); at = np.arange(0, len(x) - block + 1, SR // 10); p = (s[at + block] - s[at]) / block + 1e-12
    level = lambda v: -.691 + 10 * np.log10(v); p = p[level(p) > -70]; gate = level(p.mean()) - 10
    return float(level(p[level(p) >= gate].mean()))
def limit(x, gain):
    """The highest peaks are held back smoothly: the gain is down 4 ms before a peak and comes back in 60 ms."""
    ahead, h = int(.004 * SR), 48; y = x * gain; need = np.minimum(1, PEAK / np.maximum(1e-9, abs(y)))
    if need.min() >= 1: return y
    low = need[:len(need) // h * h].reshape(-1, h).min(1); low = np.r_[low, need[len(low) * h:].min() if len(need) > len(low) * h else 1]
    low = np.minimum.reduce([np.r_[low[k:], np.ones(k)] for k in range(ahead // h + 2)] + [np.r_[1, low[:-1]]]); g, out = 1., []
    for v in low: g = min(v, 1 - (1 - g) * np.exp(-h / (.06 * SR))); out.append(g)
    return np.clip(y * np.interp(np.arange(len(y)), np.arange(len(out)) * h, out), -PEAK, PEAK)

def hush(x, floor=.3):
    """The even hiss the engine leaves under the voice, some 35 dB down, goes 10 dB lower: louder tones and consonants stay as they are."""
    n, h = 1024, 256; w = np.hanning(n + 1)[:n]; y = np.r_[np.zeros(n), x, np.zeros(n + (-len(x)) % h)]
    X = np.fft.rfft(np.lib.stride_tricks.sliding_window_view(y, n)[::h] * w, axis=1); P = abs(X) ** 2; e = 10 * np.log10(P.sum(1) + 1e-12); top = np.percentile(e, 95)
    calm = P[(e < top - 29) & (e > top - 45)]
    if len(calm) < 8: return x
    def smooth(v, k, axis):
        v = np.moveaxis(v, axis, 0); s = np.cumsum(np.concatenate([np.repeat(v[:1], k // 2 + 1, 0), v, np.repeat(v[-1:], k // 2, 0)]), 0); return np.moveaxis((s[k:] - s[:-k]) / k, 0, axis)
    noise = smooth(calm.mean(0)[None], 9, 1); loud = smooth(smooth(P, 5, 0), 5, 1)
    g = np.clip(1.15 - 2.2 * noise / np.maximum(loud, 1e-15), floor ** 2, 1) ** .5; g = np.maximum(g, np.r_[g[1:], g[-1:]]); g = smooth(smooth(g, 3, 0), 5, 1)
    out, norm = np.zeros(len(y)), np.zeros(len(y))
    for i, f in enumerate(np.fft.irfft(X * g, n, axis=1) * w): out[i * h:i * h + n] += f; norm[i * h:i * h + n] += w * w
    return (out / np.maximum(norm, 1e-6))[n:n + len(x)]
def tidy(x, longest=.35):
    """Without the silence at the ends and with shorter pauses. Also tells from where every piece came and where it went."""
    h = 480; e = frames(x, h); top = np.percentile(e, 95); on = np.where(e > top * 10 ** (-37 / 20))[0]
    a, b = max(0, on[0] * h - int(.025 * SR)), min(len(x), (on[-1] + 1) * h + int(.06 * SR))
    pieces, last = [], a
    for l, r in zip(on[:-1], on[1:]):
        gap = (r - l - 1) * .01
        if gap <= longest: continue
        keep = int((.2 + .4 * min(gap, .6)) * 100) if gap > .4 else 33
        # The voice dies away after a word, so more of the pause stays behind it than before the next one.
        cut = l + 1 + int(keep * .6); back = r - (keep - int(keep * .6)); pieces.append((last, cut * h)); last = back * h
    pieces.append((last, b)); f = int(.012 * SR); w = np.linspace(0, 1, f); y = x[pieces[0][0]:pieces[0][1]].copy(); places = [(pieces[0][0], 0)]
    for p, q in pieces[1:]:
        z = x[p:q].copy(); places.append((p, len(y) - f)); y[-f:] = y[-f:] * np.sqrt(1 - w) + z[:f] * np.sqrt(w); y = np.concatenate([y, z[f:]])
    n, m = int(.008 * SR), int(.045 * SR); y[:n] *= np.linspace(0, 1, n); y[-m:] *= np.linspace(1, 0, m) ** 1.5
    return y, places, len(pieces) - 1
def moved(places, size):
    """Where a moment of the take is in the finished phrase."""
    def now(t):
        s = t * SR; p, q = [v for v in places if v[0] <= s][-1] if s >= places[0][0] else places[0]
        return min(max(0., (q + s - p) / SR), size / SR)
    return now

def bell(q, f, width, g):
    A = 10 ** (g / 40); w = 2 * np.pi * f / SR; al = np.sin(w) / (2 * width); c = np.cos(w); z = np.exp(-2j * np.pi * q / SR)
    return ((1 + al * A) - 2 * c * z + (1 - al * A) * z * z) / ((1 + al / A) - 2 * c * z + (1 - al / A) * z * z)
def rumble(q, f=70):
    w = 2 * np.pi * f / SR; al = np.sin(w) / np.sqrt(2); c = np.cos(w); z = np.exp(-2j * np.pi * q / SR)
    return (1 + c) / 2 * (1 - 2 * z + z * z) / ((1 + al) - 2 * c * z + (1 - al) * z * z)
def tone(x):
    n = 1 << int(np.ceil(np.log2(len(x) + SR))); q = np.fft.rfftfreq(n, 1 / SR)
    return np.fft.irfft(np.fft.rfft(x, n) * rumble(q) * bell(q, 260, 1, -1) * bell(q, 3500, 1, 1.2), n)[:len(x)]
def squeeze(x, threshold=-20, ratio=2, attack=12, release=160):
    """A soft compressor, reckoned once in a millisecond."""
    h = 48; p = np.r_[frames(x, h) ** 2, 1e-12]; up, down, env, g = np.exp(-1 / attack), np.exp(-1 / release), 0., []
    for v in p: env = v + (env - v) * (up if v > env else down); g.append(env)
    over = 10 * np.log10(np.maximum(g, 1e-12)) - threshold; knee = 6
    cut = np.where(over < -knee / 2, 0, np.where(over > knee / 2, over, (over + knee / 2) ** 2 / (2 * knee))) * (1 / ratio - 1)
    return x * 10 ** (np.interp(np.arange(len(x)), np.arange(len(cut)) * h + h / 2, cut) / 20)
def read(path):
    with wave.open(path, 'rb') as w: rate, x = w.getframerate(), np.frombuffer(w.readframes(w.getnframes()), '<i2').astype('f8') / 32768
    # To 48 kHz through the spectrum: the takes are short.
    pad = rate // 10; y = np.concatenate([np.zeros(pad), x, np.zeros(pad + (-len(x)) % (rate // 100))]); n = len(y) * SR // rate; f = np.fft.rfft(y); g = np.zeros(n // 2 + 1, complex); g[:len(f)] = f[:len(g)]
    return np.fft.irfft(g, n)[pad * SR // rate:][:round(len(x) * SR / rate)] * n / len(y)
def kept(path):
    """finish, remembered in the folder NARRATOR_CACHE from build to build. NARRATOR_JOBS takes are made ready at once."""
    room = os.environ.get('NARRATOR_CACHE')
    if not room: x, places, pauses = finish(path)
    else:
        file = os.path.join(room, hashlib.sha256(open(path, 'rb').read() + open(__file__, 'rb').read().split(b'# the index')[0]).hexdigest()[:20] + '.npz')
        if not os.path.exists(file): os.makedirs(room, exist_ok=True); x, places, pauses = finish(path); np.savez(file, x=x, places=np.array(places), pauses=pauses)
        with np.load(file) as f: x, places, pauses = f['x'], f['places'].tolist(), int(f['pauses'])
    return x, places, pauses
def finish(path):
    y, places, pauses = tidy(hush(read(path)))
    # The compressor meets every take equally loud.
    y = squeeze(tone(y * 10 ** ((-19 - loudness(y)) / 20))); gain = 10 ** ((LUFS - loudness(y)) / 20)
    for _ in range(4):
        z = limit(y, gain); off = LUFS - loudness(z)
        if abs(off) < .05: break
        gain *= 10 ** (off / 20)
    return z.astype('<f4'), places, pauses
def opus(ff, sounds):
    """Every sound becomes a stream; one start of the program for all of them."""
    with tempfile.TemporaryDirectory() as d:
        args, out = [], []
        for i, x in enumerate(sounds): x.tofile(f'{d}/{i}.raw'); args += ['-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', f'{d}/{i}.raw']
        for i in range(len(sounds)): out += ['-map', str(i), '-map_metadata', '-1', '-c:a', 'libopus', '-b:a', RATE, '-vbr', 'on', '-application', 'audio', '-fflags', '+bitexact', f'{d}/{i}.ogg']
        ffmpeg(ff, args + out); return [open(f'{d}/{i}.ogg', 'rb').read() for i in range(len(sounds))]
def length(stream):
    """Samples of an Ogg Opus stream by its last page."""
    at = stream.rindex(b'OggS'); head = stream.index(b'OpusHead'); return struct.unpack_from('<q', stream, at + 6)[0] - struct.unpack_from('<H', stream, head + 10)[0]
# the index
def text_hash(t):
    """hashOf of src/youtube/narrator.ts."""
    m = lambda a, b: (a * b) & 0xffffffff; a, b = 0xdeadbeef, 0x41c6ce57; u = t.encode('utf-16-le')
    for i in range(0, len(u), 2): c = u[i] | u[i + 1] << 8; a = m(a ^ c, 2654435761); b = m(b ^ c, 1597334677)
    a = m(a ^ a >> 16, 2246822507) ^ m(b ^ b >> 13, 3266489909); b = m(b ^ b >> 16, 2246822507) ^ m(a ^ a >> 13, 3266489909)
    return f'{b:08x}{a:08x}'

def word_times(take, text, now, x):
    """[begin, length, ...] in hundredths for the words of the text as src/youtube/narrator.ts splits them.

    The recogniser says where it was sure of a word, some hundredths after its first sound. So the border is looked for in the sound: a word
    after a pause begins where the pause ends, and it lasts until the voice falls silent or the next word begins.
    """
    own = [w for w in text.replace('+', '').split() if re.search('[а-яёa-z0-9]', w, re.I)]; heard = take['words2']
    if len(own) != len(heard): raise SystemExit(f'{take["file"]}: {len(own)} words, {len(heard)} times')
    e = frames(x, SR // 100); calm = e < np.percentile(e, 95) * 10 ** (-27 / 20); size = len(calm); begins, ends = [], []
    for i, w in enumerate(heard):
        a = round(100 * now(w['s'])) if w['s'] is not None else (ends[-1] if ends else 0); a = min(a, size - 5); low = max(0, a - 20, begins[-1] + 4 if begins else 0)
        gaps = [k for k in range(low, min(a + 3, size)) if calm[k]]; begins.append(max(low, gaps[-1] if gaps else a - 3)); ends.append(round(100 * now(w['e'])) if w['e'] is not None else a + 15)
    out = []
    for i, a in enumerate(begins):
        stop = begins[i + 1] if i + 1 < len(begins) else size; b = min(max(ends[i], a + 4), stop)
        # A few hundredths of silence are a closed mouth before «т» or «к», more is a pause.
        while b < stop and not calm[b:b + 6].all(): b += 1
        out += [a, max(1, min(b, stop) - a)]
    return out

if __name__ == '__main__':
    ff, lines, ruled, *runs = sys.argv[1:]; rows = json.load(open(lines, encoding='utf-8')); texts = {r['id']: r['text'] for r in rows}; theme = {r['id']: r['theme'] for r in rows}
    chosen = judge.choose(runs, texts, json.load(open(ruled, encoding='utf-8')) if os.path.exists(ruled) else {})
    good = {k: v[0] for k, v in chosen.items() if not v[1]}; left = [r['id'] for r in rows if r['id'] not in good]
    out, note = 'public/narrator', 'src/youtube/narrator-pack.json'; os.makedirs(out, exist_ok=True); files, index, seen = [], {}, []
    old = json.load(open(note, encoding='utf-8')) if os.path.exists(note) else {'files': [], 'lines': {}}
    for n, f in enumerate(old['files']):
        here = {i: e for i, e in old['lines'].items() if e[1] == n}
        if all(i in texts and text_hash(texts[i]) == e[0] for i, e in here.items()): index.update({i: [e[0], len(files), *e[2:]] for i, e in here.items()}); files.append(f)
    left = [i for i in left if i not in index]
    for f in os.listdir(out):
        if f not in {k['name'] for k in files}: os.remove(os.path.join(out, f))
    jobs = int(os.environ.get('NARRATOR_JOBS', 1)); run = (lambda paths: ProcessPoolExecutor(jobs).map(kept, paths)) if jobs > 1 else (lambda paths: map(kept, paths))
    for name, themes in GROUPS:
        ids = [r['id'] for r in rows if r['theme'] in themes.split() and r['id'] in good and r['id'] not in index]; made = []
        if not ids: continue
        for some in (ids[k:k + 24] for k in range(0, len(ids), 24)):
            done = list(run([good[i]['path'] for i in some]))
            for i, (x, places, pauses), s in zip(some, done, opus(ff, [d[0] for d in done])):
                if length(s) != len(x): raise SystemExit(f'{i}: {length(s)} samples in the stream, {len(x)} in the sound')
                made.append((i, s, len(x), word_times(good[i], texts[i], moved(places, len(x)), x))); seen.append((loudness(x), float(abs(x).max()), pauses))
        parts = max(1, int(np.ceil(sum(len(m[1]) for m in made) / LIMIT))); size = sum(len(m[1]) for m in made) / parts; group, at = [], 0
        for n, m in enumerate(made):
            group.append(m); at += len(m[1])
            if at >= size - 4000 or n == len(made) - 1:
                data = b''.join(g[1] for g in group); file = f'{name}-{hashlib.sha256(data).hexdigest()[:10]}.ogg'; open(os.path.join(out, file), 'wb').write(data); pos = 0
                for i, s, count, times in group: index[i] = [text_hash(texts[i]), len(files), pos, len(s), count, times]; pos += len(s)
                files.append({'name': file, 'size': len(data)}); print(file, len(group), len(data), flush=True); group, at = [], 0
    order = [r['id'] for r in rows if r['id'] in index]
    open(note, 'w', encoding='utf-8', newline='\n').write('{\n"files":[\n' + ',\n'.join(json.dumps(f, separators=(',', ':')) for f in files) + '\n],\n"lines":{\n' + ',\n'.join(f'{json.dumps(i)}:{json.dumps(index[i], separators=(",", ":"))}' for i in order) + '\n}}\n')
    counted = {}
    for r in rows:
        if '@' in r['id']:
            i, n = r['id'].split('@'); counted.setdefault(i, [])
            if r['id'] in index: counted[i].append(int(n))
    json.dump({'left': [i for i in left if '@' not in i], 'counted': counted}, open('src/youtube/narrator-ids.json', 'w', encoding='utf-8', newline='\n'), separators=(',', ':'))
    loud = np.array([v[0] for v in seen]); print(json.dumps({'lines': len(index), 'left': left, 'files': len(files), 'bytes': sum(f['size'] for f in files), 'minutes': round(sum(e[4] for e in index.values()) / SR / 60, 1), 'loudness': [round(float(v), 2) for v in (loud.min(), loud.mean(), loud.max())], 'peak': round(max(v[1] for v in seen), 3), 'pauses': sum(v[2] for v in seen)}, ensure_ascii=False))
