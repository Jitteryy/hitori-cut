# After synthesis: is every marked stress heard in the audio, and how natural does it sound (UTMOS). Then picks the best take again.
import glob, json, os, re, sys, time
HERE = os.path.dirname(os.path.abspath(__file__)); W = os.path.expanduser('~/w'); OUT = W + '/out'; sys.path[:0] = [HERE, W + '/st']
os.environ.setdefault('METER2_HEAD', W + '/st/head.pt'); os.environ.setdefault('METER2_THREADS', '4')
import torch
torch.set_num_threads(4)
def utmos():
    for k in range(5):
        try: return torch.hub.load('tarepan/SpeechMOS:v1.2.0', 'utmos22_strong', trust_repo=True, skip_validation=True, verbose=False)
        except Exception as e: print('retry', type(e).__name__); time.sleep(5 + 10 * k)
if sys.argv[1:] == ['fetch']:
    from huggingface_hub import hf_hub_download
    for f in ('config.json', 'preprocessor_config.json', 'vocab.json', 'pytorch_model.bin'): hf_hub_download('jonatasgrosman/wav2vec2-large-xlsr-53-russian', f)
    utmos(); sys.exit()
import numpy as np
from score import load, resample
t0 = time.time(); P = utmos(); M = None
try:
    import meter2 as M
    M.load_ctc(); M.load_head()
except Exception as e: print('no stress meter', type(e).__name__); M = None
print('models', round(time.time() - t0), 's')

def stress(x, sr, text):
    want = [M.marked_index(w) for w in re.findall(r"[А-Яа-яЁё+\u0301]*[А-Яа-яЁё\u0301]+(?:-[А-Яа-яЁё+\u0301]+)*", text.replace('ё', '+ё').replace('++', '+'))]
    got = M.judge(resample(x, sr), 16000, text); bad, seen = [], 0
    if len(want) != len(got): return None, 0
    for w, g in zip(want, got):
        if w is None or g['best'] is None or len(M.vowel_pos(g['word'])) < 2: continue
        seen += 1
        if g['best'] != w and g['margin'] > .3: bad.append(f"{g['word']}:{g['best'] + 1}({g['margin']:.2f})")
    return bad, seen

for rf in glob.glob(OUT + '/report_*.json'):
    R = json.load(open(rf, encoding='utf-8')); by = {}
    for r in R['takes']:
        sr, x = load(OUT + '/' + r['file'])
        with torch.no_grad():
            if P is not None: r['ut'] = round(float(P(torch.from_numpy(resample(x, sr))[None], 16000)), 2)
            if P is not None:
                y = resample(x, sr); L = 5 * 16000; r['utw'] = [round(float(P(torch.from_numpy(y[k:k + L].copy())[None], 16000)), 2) for k in range(0, max(1, len(y) - L // 2), L)]
            if M is not None and r.get('marked'):
                b, n = stress(x, sr, r['marked'])
                if b is not None: r['stress_bad'], r['stress_seen'] = b, n
        r.pop('best', None); k = list(r.get('rank') or [0, 0, 0]); r['key'] = [k[0], k[1], len(r.get('stress_bad', [])), round(k[2] - 1.5 * r.get('ut', 3), 3)]
        by.setdefault(r.get('id', r.get('n')), []).append(r)
    if R['mode'] != 'design':
        for v in by.values(): min(v, key=lambda r: r['key'])['best'] = True
    json.dump(R, open(rf, 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
    print('takes', len(R['takes']), 'stress misses', sum(len(r.get('stress_bad', [])) for r in R['takes']), 'of', sum(r.get('stress_seen', 0) for r in R['takes']), 'words;', round(time.time() - t0), 's')
