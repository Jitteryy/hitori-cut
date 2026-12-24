import glob, json, os, subprocess, sys, time, urllib.request, urllib.error
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from score import Scorer, rank, load, pitch
W = os.path.expanduser('~/w'); OUT = W + '/out'; os.makedirs(OUT, exist_ok=True)
part = int(sys.argv[1]); C = json.loads(os.environ['AD_CFG']); J = C['jobs'][part]; T0 = time.time()

def acute(t):
    o, hit = [], False
    for c in t:
        if c == '+': hit = True; continue
        o.append(c)
        if hit: o.append('\u0301'); hit = False
    return ''.join(o)

class Server:
    def __init__(s, port, model):
        exe = [p for p in glob.glob(W + '/bin/**/audiocpp_server', recursive=True) if os.path.isfile(p)][0]
        cfg = {'host': '127.0.0.1', 'port': port, 'backend': 'cpu', 'threads': 4, 'lazy_load': False, 'models': [model]}
        c = f'{W}/server{port}.json'; json.dump(cfg, open(c, 'w')); s.port, s.id = port, model['id']; t = time.time()
        s.log = open(f'{OUT}/server{port}.log', 'wb'); s.p = subprocess.Popen([exe, '--config', c], stdout=s.log, stderr=s.log, cwd=os.path.dirname(exe))
        while True:
            try: urllib.request.urlopen(f'http://127.0.0.1:{port}/health', timeout=2).read(); break
            except Exception:
                if s.p.poll() is not None: raise SystemExit(f'server stopped, code {s.p.returncode}')
                if time.time() - t > 400: raise SystemExit('server start timeout')
                time.sleep(.5)
    def say(s, out, **k):
        r = urllib.request.Request(f'http://127.0.0.1:{s.port}/v1/audio/speech', json.dumps({'model': s.id, **k}).encode(), {'Content-Type': 'application/json'})
        t = time.time()
        try: b = urllib.request.urlopen(r, timeout=900).read()
        except urllib.error.HTTPError as e: open(f'{OUT}/errors.txt', 'ab').write(e.read() + b'\n'); print('request error', e.code); return None
        open(out, 'wb').write(b); return time.time() - t
    def stop(s): s.p.terminate(); s.p.wait(30)

rep = {'mode': 'synth', 'part': part, 'takes': [], 'design': []}
S0 = Scorer()
if J.get('desc'):
    v = Server(8090, {'id': 'd', 'family': 'qwen3_tts', 'path': W + '/design.gguf', 'task': 'vdes', 'mode': 'offline'})
    for k in range(C['designs']):
        f = f'{OUT}/v{part}_{k}.wav'
        if v.say(f, input=C['ref_text'], language='ru', seed=J['seed'] + 37 * k, max_tokens=230, options={'instruct': J['desc']}) is None: continue
        r = S0(f, C['ref_text']); r['pick'] = (r.get('cerr', 99) if r['err'] else 0) + max(0, 100 - r['f0']) * .1 + max(0, r['f0'] - 138) * .1 + abs(r['cps'] - 15) * .25 - r['spread'] * .4 - r.get('ovr', 3) + max(0, r['gap'] - .5) * 3
        rep['design'].append(r); print('voice', k, 'f0', r['f0'], 'pace', r['cps'], 'err', r['err'])
    v.stop(); b = min(rep['design'], key=lambda r: r['pick']); ref, rt = OUT + '/' + b['file'], C['ref_text']
else:
    ref = f"{W}/refs/{J['ref']}.wav"; rt = open(ref[:-3] + 'txt', encoding='utf-8').read().strip(); b = S0(ref, rt)
speed = min(J.get('cap', 1.25), max(1., C['pace'] / b['cps'])); rep.update(ref=os.path.basename(ref), speed=round(speed, 2))
import imageio_ffmpeg
fast = f'{OUT}/ref_{part}.wav'; subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), '-v', 'error', '-y', '-i', ref, '-af', f'atempo={speed:.3f}', '-ar', '24000', '-ac', '1', '-c:a', 'pcm_s16le', fast], check=True)
S = Scorer(fast); sr, x = load(fast); rf = pitch(x, sr)[0]; rep['ref_f0'] = rf
v = Server(8091, {'id': 'q', 'family': 'qwen3_tts', 'path': W + '/m', 'task': 'tts', 'mode': 'offline', 'session_options': {'qwen3_tts.weight_type': 'q8_0'}})
for n in range(C['takes']):
    if time.time() - T0 > C['limit']: print('time is up'); break
    q = n % len(C['texts']); t = C['texts'][q]; f = f'{OUT}/p{part}_t{n}.wav'; temp = C['temps'][n % len(C['temps'])]
    w = v.say(f, input=acute(t), language='ru', voice_ref=fast, reference_text=rt, seed=9000 + 997 * n + 31 * part, temperature=temp, max_tokens=int(len(t) / 9 * 12.5) + 50)
    if w is None: continue
    r = S(f, t); r.update(id=f'p{part}', marked=t, take=n, text=q, temp=temp, wall=round(w, 1)); r['rank'] = list(rank(r, rf)); rep['takes'].append(r)
    print('take', n, 'sec', r['sec'], 'err', r['err'], r['cerr'], 'pace', r['cps'], 'f0', r['f0'], 'wall', r['wall'], flush=True)
v.stop(); json.dump(rep, open(f'{OUT}/report_synth_{part}.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
