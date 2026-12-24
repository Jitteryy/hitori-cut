# Scores a take: recognition, pitch, silence, clipping, DNSMOS, likeness to the reference voice.
import os, re, wave
import numpy as np, onnxruntime as ort
W = os.path.expanduser('~/w')

def load(f):
    with wave.open(f, 'rb') as w:
        sr, n, c, b = w.getframerate(), w.getsampwidth(), w.getnchannels(), w.readframes(w.getnframes())
    x = np.frombuffer(b, '<i2').astype(np.float32) / 32768 if n == 2 else np.frombuffer(b, '<f4')
    return sr, x.reshape(-1, c).mean(1)

def resample(x, sr, to=16000):
    if sr == to or len(x) < 10: return x.astype(np.float32)
    n = int(len(x) * to / sr); F = np.fft.rfft(x); k = n // 2 + 1
    F = F[:k] if len(F) >= k else np.pad(F, (0, k - len(F)))
    return (np.fft.irfft(F, n) * n / len(x)).astype(np.float32)

def session(p, threads=2):
    o = ort.SessionOptions(); o.intra_op_num_threads = threads; o.inter_op_num_threads = 1; o.log_severity_level = 3
    return ort.InferenceSession(p, o, providers=['CPUExecutionProvider'])

AL = ' абвгдежзийклмнопрстуфхцчшщъыьэюя'
_e = 700 * ((1 + 8000 / 700) ** (np.arange(66) / 65) - 1); _f = np.arange(161) * 50.
FB = np.stack([np.clip(np.minimum((_f - _e[m]) / (_e[m+1] - _e[m]), (_e[m+2] - _f) / (_e[m+2] - _e[m+1])), 0, None) for m in range(64)])
HANN = .5 - .5 * np.cos(2 * np.pi * np.arange(320) / 320)

def words(t):
    t = t.replace('+', '').replace('\u0301', '').lower().replace('ё', 'е')
    return re.sub(r'[^а-яa-z0-9 ]+', ' ', t).split()

def dist(a, b):
    d = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        p, d[0] = d[0], i
        for j, y in enumerate(b, 1):
            p, d[j] = d[j], min(d[j] + 1, d[j-1] + 1, p + (x != y))
    return d[-1]

def pitch(x, sr):
    N, H = int(.04 * sr), int(.01 * sr); lo, hi = int(sr / 350), int(sr / 70); rms = np.sqrt((x ** 2).mean()); out = []
    for i in range(0, len(x) - N, H):
        f = x[i:i+N]
        if np.sqrt((f ** 2).mean()) < .5 * rms: continue
        f = (f - f.mean()) * np.hanning(N); a = np.fft.irfft(abs(np.fft.rfft(f, 2 * N)) ** 2)[:hi+1]
        if a[0] <= 0: continue
        a = a / a[0]; k = lo + a[lo:hi].argmax()
        if a[k] > .45: out.append(sr / k)
    if len(out) < 10: return 0., 0., 0.
    p = np.array(out); st = 12 * np.log2(p / np.median(p)); st = st[abs(st) < 10]
    return float(np.median(p)), float(st.std()), float(np.percentile(st, 95) - np.percentile(st, 5))

class Scorer:
    def __init__(s, ref=None):
        s.asr = session(W + '/asr/m.onnx'); s.an = [i.name for i in s.asr.get_inputs()]
        s.mos = s.spk = s.ref = None
        try: s.mos = session(W + '/mos/sig_bak_ovr.onnx')
        except Exception as e: print('no mos', type(e).__name__)
        try:
            import kaldi_native_fbank as knf
            s.knf = knf; s.spk = session(W + '/mos/spk.onnx')
        except Exception as e: print('no spk', type(e).__name__)
        if ref: sr, x = load(ref); s.ref = s.emb(resample(x, sr))
    def text(s, x16):
        fr = np.lib.stride_tricks.sliding_window_view(x16, 320)[::160] * HANN
        m = np.log(np.clip((abs(np.fft.rfft(fr, axis=1)) ** 2) @ FB.T, 1e-9, 1e9)).T[None].astype(np.float32)
        o = s.asr.run(None, {s.an[0]: m, s.an[1]: np.array([m.shape[2]], np.int64)})[0][0]
        out, p = [], 33
        for i in o.argmax(-1):
            if i != p and i < 33: out.append(AL[i])
            p = i
        return ''.join(out).strip()
    def dnsmos(s, x16):
        if s.mos is None: return None
        L = int(9.01 * 16000); x = x16
        while len(x) < L: x = np.concatenate([x, x16])
        r = []
        for k in range(0, len(x) - L + 1, 16000):
            r.append(s.mos.run(None, {s.mos.get_inputs()[0].name: x[None, k:k+L].astype(np.float32)})[0][0])
        a, b, c = np.mean(r, 0)
        return [round(float(np.polyval(p, v)), 2) for p, v in (([-.08397278, 1.22083953, .0052439], a), ([-.13166888, 1.60915514, -.39604546], b), ([-.06766283, 1.11546468, .04602535], c))]
    def emb(s, x16):
        if s.spk is None: return None
        o = s.knf.FbankOptions(); o.frame_opts.samp_freq = 16000; o.frame_opts.dither = 0; o.frame_opts.window_type = 'hamming'
        o.mel_opts.num_bins = 80; o.frame_opts.snip_edges = True
        f = s.knf.OnlineFbank(o); f.accept_waveform(16000, (x16 * 32768).tolist()); f.input_finished()
        F = np.stack([f.get_frame(i) for i in range(f.num_frames_ready)]).astype(np.float32); F -= F.mean(0)
        e = s.spk.run(None, {s.spk.get_inputs()[0].name: F[None]})[0].ravel(); return e / np.linalg.norm(e)
    def __call__(s, f, text):
        sr, x = load(f); n = len(x); r = {'file': os.path.basename(f), 'sec': round(n / sr, 2)}
        if n < sr // 5: return {**r, 'bad': 'empty', 'err': 99, 'cerr': 99}
        x16 = resample(x, sr); hyp = s.text(x16); a, b = words(text), words(hyp)
        r.update(heard=hyp, err=dist(a, b), cerr=dist(''.join(a), ''.join(b)), words=len(a))
        h = int(.01 * sr); e = np.sqrt((x[:n // h * h].reshape(-1, h) ** 2).mean(1)) + 1e-9
        on = np.where(e > np.percentile(e, 95) * 10 ** (-32 / 20))[0]
        r['lead'] = round(on[0] * .01, 2); r['tail'] = round((len(e) - 1 - on[-1]) * .01, 2)
        r['gap'] = round(float(np.diff(on).max() - 1) * .01, 2) if len(on) > 1 else 0
        r['cut'] = bool(r['tail'] < .03 and 20 * np.log10(e[-3:].max() / np.percentile(e, 95)) > -18)
        r['clip'] = int((abs(x) > .995).sum()); r['peak'] = round(float(abs(x).max()), 3); r['rms_db'] = round(float(20 * np.log10(np.sqrt((x ** 2).mean()) + 1e-9)), 1)
        p, st, rng = pitch(x, sr); r.update(f0=round(p), spread=round(st, 2), range=round(rng, 1))
        speech = max(.1, (on[-1] - on[0]) * .01); r['cps'] = round(sum(map(len, a)) / speech, 1)
        S = abs(np.fft.rfft(x * np.hanning(n))) ** 2; q = np.fft.rfftfreq(n, 1 / sr); g = lambda u, v: S[(q >= u) & (q < v)].sum() + 1e-12
        r['hi_db'] = round(float(10 * np.log10(g(5000, 10000) / g(80, 5000))), 1)
        m = s.dnsmos(x16)
        if m: r['sig'], r['bak'], r['ovr'] = m
        if s.ref is not None: r['same'] = round(float(s.emb(x16) @ s.ref), 3)
        return r

def good(r, ref_f0):
    # a take that can be used as it is
    return not r.get('bad') and (r['err'] == 0 or r['err'] == 1 and r['cerr'] <= 2) and not r['cut'] and r['clip'] <= 20 and (not ref_f0 or abs(12 * np.log2(max(r['f0'], 40) / ref_f0)) < 3.5) and r.get('same', 1) > .6

def rank(r, ref_f0, style='normal'):
    # smaller is better: errors, cut end, pitch away from the reference, then liveliness
    if r.get('bad'): return (99, 99, 99)
    want = {'excited': 1.06, 'quiet': .95}.get(style, 1.) * (ref_f0 or r['f0'] or 1)
    off = abs(12 * np.log2(max(r['f0'], 40) / want)); live = r['spread'] * (-.3 if style == 'quiet' else 1)
    soft = max(0, off - 1.5) * 1.0 - live * .6 + max(0, r['gap'] - .7) * 2 + max(0, .6 - r.get('same', 1)) * 10 - r.get('ovr', 3) * .8
    return (r['cerr'] if r['err'] else 0, int(r['cut']) + int(r['clip'] > 20), round(soft, 3))
