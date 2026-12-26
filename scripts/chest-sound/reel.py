"""Одна звуковая дорожка на сундук: всё, что звучит в куске ролика, сведено заранее и лежит подряд в одном файле.

  python reel.py <указатель.json> <папка ogg> <куда, без расширения>

Пишет .ogg и .flac (для Safari до 18.4) и кладёт в указатель `sound`: какой кусок с какого места играть. Ровный фон идёт отдельной
петлёй. Петля обёрнута собственным началом и концом, поэтому сжатие с потерями не слышно на стыке.
"""
import json
import os
import sys

import numpy as np
import soundfile as sf

SR = 48000
PAD = int(0.12 * SR)
path, src, out = sys.argv[1:4]
pack = json.load(open(path))
cache = {}


def load(f):
    if f not in cache:
        x, sr = sf.read(os.path.join(src, f + '.ogg'), always_2d=True)
        assert sr == SR, (f, sr)
        cache[f] = np.repeat(x, 2, 1) if x.shape[1] == 1 else x
    return cache[f]


def cue(c):
    """Одна запись так, как её сыграл бы браузер: сдвиг, скорость, громкость, панорама стерео."""
    x = load(c['f'])[int(c.get('from', 0) * SR):]
    r = c.get('rate', 1) or 1
    if r != 1:
        n = int(len(x) / r)
        at = np.arange(n) * r
        x = np.stack([np.interp(at, np.arange(len(x)), x[:, k]) for k in (0, 1)], 1)
    p = c.get('pan', 0) or 0
    a = (p + 1 if p <= 0 else p) * np.pi / 2
    l, g = np.cos(a), np.sin(a)
    y = np.empty_like(x)
    if p <= 0:
        y[:, 0], y[:, 1] = x[:, 0] + x[:, 1] * l, x[:, 1] * g
    else:
        y[:, 0], y[:, 1] = x[:, 0] * l, x[:, 1] + x[:, 0] * g
    return y * c.get('gain', 1)


# Взрыв записан на последнем кадре заряда, а звучать обязан вместе со своим куском: иначе тишина перед ним гасит и его,
# а быстрое нажатие и вовсе проскакивает.
for a, b in zip(pack['segs'], pack['segs'][1:]):
    for c in pack['cues']:
        if not a['loop'] and c['seg'] == a['name'] and c['do'] == 'play' and c['t'] * pack['fps'] >= a['count'] - 3:
            c['seg'], c['t'] = b['name'], 0
parts, quiet, tape, at, beds = [], [], [], PAD, {}


def lay(x, loop):
    """Положить кусок на ленту; громкость поднята до предела, сколько — помнит `gain`."""
    global at
    peak = max(1e-6, np.abs(x).max())
    k = 0.89 / peak
    y = x * k
    y = np.concatenate([y[-PAD:], y, y[:PAD]]) if loop else np.concatenate([np.zeros((PAD, 2)), y, np.zeros((PAD, 2))])
    tape.append(y)
    off = at
    at += len(y)
    return off, 1 / k


at = 0
for s in pack['segs']:
    mine = [c for c in pack['cues'] if c['seg'] == s['name']]
    once = [c for c in mine if c['do'] == 'play' and not c.get('loop')]
    if once:
        ys = [(int(round(c['t'] * SR)), cue(c)) for c in once]
        x = np.zeros((max(a + len(y) for a, y in ys), 2))
        for a, y in ys:
            x[a:a + len(y)] += y
        # Хвост тише −66 дБ не храним.
        loud = np.nonzero(np.abs(x).max(1) > 5e-4)[0]
        x = x[:loud[-1] + 1]
        f = min(len(x), 480)
        x[-f:] *= np.linspace(1, 0, f)[:, None]
        off, g = lay(x, False)
        parts.append({'seg': s['name'], 't': 0, 'off': off + PAD, 'len': len(x), 'gain': round(g, 5)})
    for c in mine:
        if c['do'] == 'quiet':
            quiet.append({'seg': s['name'], 't': c['t'], 'ms': c.get('ms', 60)})
        elif c.get('loop'):
            if c['f'] not in beds:
                x = load(c['f'])
                off, g = lay(x, True)
                beds[c['f']] = (off + PAD, len(x), g)
            off, n, g = beds[c['f']]
            parts.append({'seg': s['name'], 't': c['t'], 'off': off, 'len': n, 'gain': round(g * c.get('gain', 1), 5), 'loop': True, **({'phase': c['from']} if c.get('from') else {})})
x = np.concatenate(tape)
with sf.SoundFile(out + '.ogg', 'w', SR, 2, format='OGG', subtype='VORBIS', compression_level=0.3) as f:
    for a in range(0, len(x), 4096):
        f.write(x[a:a + 4096])
sf.write(out + '.flac', x, SR, subtype='PCM_16')
got = sf.info(out + '.ogg')
assert got.frames == len(x), (got.frames, len(x))
pack['sound'] = {'src': os.path.basename(out), 'rate': SR, 'parts': parts, 'quiet': quiet}
json.dump(pack, open(path, 'w'), ensure_ascii=False, separators=(',', ':'))
print(os.path.basename(out), '%.1f с' % (len(x) / SR), 'ogg', os.path.getsize(out + '.ogg') // 1024, 'КБ, flac', os.path.getsize(out + '.flac') // 1024, 'КБ, кусков', len(parts), 'петель', len(beds))
