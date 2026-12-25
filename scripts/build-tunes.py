"""Builds the free music of the long video: public/music/*.ogg and the times for src/youtube/music-library.ts.

  python scripts/build-tunes.py FFMPEG SOURCES_DIR [out=public/music]

Every tune is cut so that it can go round and round: the mix lays the last .35 s of a pass over the first ones of the next
(LOOP_FADE in src/youtube/mix.ts), so the cut is looked for where the music goes on just as it began. Loudness is brought to
one level by gain alone: nothing is squeezed. A tune that changes gets another name: the offline copy keeps what it has. The sources and the proof of their licence stand in public/licenses/music-CC0.txt.
"""
import json, os, re, subprocess, sys
import numpy as np

SR, FADE, LUFS = 48000, .35, -16
# file in public/music: (source, about where it begins, about how long)
TUNES = {
    'hard-mode': ('hz/gamer_beats/04_HoliznaCC0_-_Hard_Mode.ogg', 36, 110),
    'tension': ('hz/horror_beats/01_HoliznaCC0_-_Tension_In_The_Air.ogg', 12, 125),
    'system-overload': ('raw/fightA_alt_system_overload_tricksntraps.ogg', 6, 120),
    'ninth-circle': ('dl/the-9th-circle__The_9th_Circle_V2.mp3', 0, 130),
    'nocturnal': ('hz/horror_beats_2/01_HoliznaCC0_-_Nocturnal.ogg', 20, 125),
    'wicked-beast': ('hz/Wicked_beast.ogg', 15, 115),
    'ai-fight': ('dl/t-t-free-cyberpunk-pack-2__ai_fight_120bpm.ogg', 20, 130),
    'the-hunt': ('dl/the-hunt__The_Hunt.ogg', 14, 125),
}

def run(ff, args, data=None):
    return subprocess.run([ff, '-hide_banner', '-threads', '2', *args], input=data, capture_output=True, check=True)
def loudness(ff, x):
    text = run(ff, ['-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-af', 'ebur128=peak=true', '-f', 'null', '-'], x.astype('<f4').tobytes()).stderr.decode('utf-8', 'ignore')
    text = text[text.rindex('Summary'):]
    return [float(re.search(p, text).group(1)) for p in (r'I:\s+(-?[\d.]+)', r'Peak:\s+(-?[\d.]+)')]
def picture(x):
    """What is heard in every 10 ms: 40 bands, loudness on a log scale."""
    n, h = 2048, 480
    fr = np.lib.stride_tricks.sliding_window_view(np.pad(x, (n // 2, n // 2)), n)[::h]
    out = []
    edges = np.unique(np.geomspace(2, n // 2, 41).astype(int))
    for part in np.array_split(fr, max(1, len(fr) // 2000)):
        s = abs(np.fft.rfft(part * np.hanning(n), axis=1))
        out.append(np.log1p(20 * np.add.reduceat(s, edges[:-1], axis=1)))
    return np.concatenate(out).astype('f4')

def cut(x, begin, length):
    """The two places of the music that sound most alike for six seconds, about `length` apart: from the second one goes back to the first."""
    mono = x.mean(1); p = picture(mono); k = 5
    q = p[:len(p) // k * k].reshape(-1, k, p.shape[1]).mean(1); q = q - q.mean(0); loud = q.mean(1)  # 50 ms
    q = q / (np.sqrt((q ** 2).sum(1))[:, None] + 1e-6); w = 120; full = np.percentile(loud, 60)
    best = None
    for lag in range(int((length - 25) * 20), int((length + 25) * 20)):
        # Beginnings within half a minute from where the tune is wanted.
        lo, hi = int(begin * 20), min(int((begin + 30) * 20), len(q) - lag - w)
        if hi <= lo: break
        same = np.convolve((q[lo:hi + w] * q[lo + lag:hi + w + lag]).sum(1), np.ones(w) / w, 'valid')[:hi - lo]
        level = np.convolve(loud[lo:hi + w], np.ones(w) / w, 'valid')[:hi - lo]
        same = same - np.maximum(0, full - level) * .5
        i = int(same.argmax())
        if best is None or same[i] > best[0]: best = (float(same[i]), lo + i, lag)
    like, a, lag = best; a *= k; lag *= k
    # A beginning on a beat: the strongest attack of the next second.
    up = np.r_[0, np.maximum(0, np.diff(p, axis=0)).mean(1)]; a = max(0, a + int(np.argmax(up[a:a + 100])) - 1)
    # To the sample: the sound laid over itself, first by its attacks, then by the wave.
    near = max(range(-8, 9), key=lambda s: float((np.diff(p[a:a + 400], axis=0) * np.diff(p[a + lag + s:a + lag + s + 400], axis=0)).sum()) if a + lag + s + 400 <= len(p) else -1)
    A, B, n = a * 480, (a + lag + near) * 480, SR * 2; low = np.convolve(mono, np.ones(24) / 24, 'same'); ref = low[A:A + n]
    fine = max(range(-480, 481, 2), key=lambda s: float(ref @ low[B + s:B + s + n]) if B + s + n <= len(low) else -1e9)
    return A, min(len(x), B + fine + int(FADE * SR)), like

if __name__ == '__main__':
    ff, sources = sys.argv[1:3]; out = sys.argv[3] if len(sys.argv) > 3 else 'public/music'; only = sys.argv[4:]
    os.makedirs(out, exist_ok=True)
    for name, (source, begin, length) in TUNES.items():
        if only and name not in only: continue
        x = np.frombuffer(run(ff, ['-v', 'error', '-i', os.path.join(sources, source), '-ac', '2', '-ar', str(SR), '-f', 'f32le', '-']).stdout, '<f4').reshape(-1, 2)
        a, b, like = cut(x, begin, length); y = x[a:b].copy()
        # The very first samples must not click.
        n = int(.003 * SR); y[:n] *= np.linspace(0, 1, n)[:, None]
        loud, peak = loudness(ff, y); gain = min(LUFS - loud, -1.5 - peak); y *= 10 ** (gain / 20)
        file = os.path.join(out, name + '.ogg')
        run(ff, ['-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '2', '-i', '-', '-map_metadata', '-1', '-c:a', 'libopus', '-b:a', '64k', '-vbr', 'on', '-application', 'audio', '-fflags', '+bitexact', file], y.astype('<f4').tobytes())
        print(json.dumps({'file': name + '.ogg', 'seconds': round(len(y) / SR, 2), 'from': round(a / SR, 2), 'loop': round(like, 2), 'was': loud, 'gain': round(gain, 1), 'bytes': os.path.getsize(file)}), flush=True)
