"""Чиптюн-синтезатор Millida: квадрат / треугольник / пила / шум, паттерны как в трекере.
Только numpy + wave. Дорожки рендерятся в кольцевой буфер: хвосты нот и эхо заворачиваются
на начало, поэтому петля бесшовная."""
import re
import numpy as np

SR = 44100
NOTE_RE = re.compile(r'^([A-G])([#b]?)(-?\d)$')
PC = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}
QUALITY = {'': [0, 4, 7], 'm': [0, 3, 7], '7': [0, 4, 7, 10], 'maj7': [0, 4, 7, 11], 'm7': [0, 3, 7, 10], 'sus': [0, 5, 7]}


def midi(name):
    m = NOTE_RE.match(name)
    if not m:
        raise ValueError('нота: ' + name)
    return 12 * (int(m.group(3)) + 1) + PC[m.group(1)] + {'#': 1, 'b': -1, '': 0}[m.group(2)]


def hz(m):
    return 440.0 * 2 ** ((m - 69) / 12)


def chord(name):
    m = re.match(r'^([A-G][#b]?)(.*)$', name)
    root = PC[m.group(1)[0]] + {'#': 1, 'b': -1, '': 0}[m.group(1)[1:]]
    return root % 12, QUALITY[m.group(2)]


def parse_melody(text, steps):
    """'E5/2 G5/2 r/4' -> [(start, len, midi|None)]; сумма длин обязана быть равна steps."""
    out, pos = [], 0
    for tok in text.split():
        n, l = tok.split('/')
        l = int(l)
        out.append((pos, l, None if n == 'r' else midi(n)))
        pos += l
    if pos != steps:
        raise ValueError('мелодия %d шагов вместо %d: %s' % (pos, steps, text))
    return out


_rng = np.random.default_rng(7)


def noise(n, rate):
    k = max(1, int(SR / rate))
    return np.repeat(_rng.integers(0, 2, n // k + 2) * 2.0 - 1.0, k)[:n]


def boxlp(x, w):
    if w <= 1:
        return x
    c = np.cumsum(np.concatenate([np.zeros(w), x]))
    y = (c[w:] - c[:-w]) / w
    return y[:len(x)]


def osc(kind, f, n, duty=0.5, vib=(0.0, 0.0)):
    t = np.arange(n) / SR
    fi = f * (1 + vib[1] * np.sin(2 * np.pi * vib[0] * t) * np.clip(t * 6 - 0.8, 0, 1)) if vib[1] else np.full(n, f)
    p = (np.cumsum(fi) / SR) % 1.0
    if kind == 'pulse':
        return np.where(p < duty, 1.0, -1.0)
    if kind == 'tri':
        return np.round((2 * np.abs(2 * p - 1) - 1) * 7.5) / 7.5
    if kind == 'saw':
        return np.round((2 * p - 1) * 7.5) / 7.5
    raise ValueError(kind)


def envelope(nn, rel, dec, sus):
    total = nn + rel
    t = np.arange(total) / SR
    body = sus + (1 - sus) * np.exp(-t / dec)
    body = body * np.clip(t / 0.003, 0, 1)
    if rel:
        body[nn:] = body[nn - 1] * np.linspace(1, 0, rel)
    return body


class Mix:
    def __init__(self, length, tail):
        self.length, self.tail = length, tail
        self.buf = {}

    def bus(self, name):
        if name not in self.buf:
            self.buf[name] = np.zeros((2, self.length + self.tail))
        return self.buf[name]

    def add(self, name, start, sig, pan=0.0, gain=1.0):
        b = self.bus(name)
        a = (pan + 1) * np.pi / 4
        end = min(start + len(sig), b.shape[1])
        s = sig[:end - start] * gain
        b[0, start:end] += s * np.cos(a)
        b[1, start:end] += s * np.sin(a)

    def folded(self, name):
        b = self.bus(name)
        out = b[:, :self.length].copy()
        out[:, :self.tail] += b[:, self.length:]
        return out


def note_sig(kind, m, nsamp, ch):
    rel = int(ch.get('rel', 0.03) * SR)
    sig = osc(kind, hz(m), nsamp + rel, ch.get('duty', 0.5), ch.get('vib', (0, 0)))
    return sig * envelope(nsamp, rel, ch.get('dec', 9.0), ch.get('sus', 1.0))


def kick(vel=1.0):
    n = int(0.16 * SR)
    t = np.arange(n) / SR
    ph = np.cumsum(46 + 150 * np.exp(-t * 28)) / SR
    s = np.round(np.sin(2 * np.pi * ph) * 7.5) / 7.5
    return s * np.exp(-t / 0.06) * vel


def snare(vel=1.0):
    n = int(0.16 * SR)
    t = np.arange(n) / SR
    s = noise(n, 12000) * np.exp(-t / 0.05) * 0.8 + osc('tri', 190, n) * np.exp(-t / 0.025) * 0.6
    return s * vel


def hat(vel=1.0, open_=False):
    n = int((0.11 if open_ else 0.035) * SR)
    t = np.arange(n) / SR
    x = noise(n, 20000)
    x = x - boxlp(x, 6)
    return x * np.exp(-t / (0.05 if open_ else 0.012)) * vel * 0.55


def shaker(vel=1.0):
    n = int(0.07 * SR)
    t = np.arange(n) / SR
    x = noise(n, 22000)
    x = x - boxlp(x, 4)
    return x * np.clip(t / 0.008, 0, 1) * np.exp(-t / 0.03) * vel * 0.5


DRUMS = {
    'beat':  dict(k='x.......x.x.....', s='....x.......x...', h='x.x.x.x.x.x.x.x.'),
    'four':  dict(k='x...x...x...x...', s='....x.......x...', h='..x...x...x...x.', o=True),
    'drive': dict(k='x..x..x.x..x..x.', s='....x.......x..x', h='xxxxxxxxxxxxxxxx'),
    'soft':  dict(k='x.......x.......', s='........x.......', h='x...x...x...x...'),
    'sleigh': dict(k='x.......x.......', s='....x.......x...', h='', b='x.x.x.x.x.x.x.x.'),
    'bounce': dict(k='x...x...x...x...', s='....x.......x...', h='.x.x.x.x.x.x.x.x'),
}
BASS = {
    'oct':   {0: (0, 2), 2: (12, 2), 4: (0, 2), 6: (12, 2), 8: (0, 2), 10: (12, 2), 12: (0, 2), 14: (12, 2)},
    'half':  {0: (0, 6), 6: (0, 2), 8: (7, 6), 14: (12, 2)},
    'drive': {i: ((12 if i % 8 == 6 else 0), 1) for i in range(16)},
    'oompah': {0: (0, 3), 4: (7, 3), 8: (0, 3), 12: (7, 3)},
    'walk':  {0: (0, 4), 4: (7, 4), 8: (12, 4), 12: (7, 4)},
    'pulse': {0: (0, 3), 3: (0, 1), 4: (0, 2), 8: (0, 3), 11: (7, 1), 12: (0, 2), 14: (12, 2)},
}
ARP = {
    'up':   [0, 1, 2, 3, 2, 1, 0, 1, 2, 3, 4, 3, 2, 1, 2, 3],
    'gem':  [2, 4, 3, 5, 4, 5, 3, 4, 2, 4, 3, 5, 4, 5, 6, 5],
    'bell': [0, None, None, None, 2, None, None, None, 1, None, None, None, 3, None, None, None],
    'saw':  [0, 2, 1, 2, 0, 2, 1, 2, 0, 2, 1, 2, 0, 2, 1, 2],
}


def tones(cname, base=60):
    root, iv = chord(cname)
    r = base + ((root - base) % 12)
    t = [r + i for i in iv]
    return t + [x + 12 for x in t[:3]]


def render(song):
    bpm, bsteps = song['bpm'], 16
    step = int(round(SR * 60.0 / bpm / 4))
    phrase_bars = 4
    form = song['form']
    nbars = len(form) * phrase_bars
    length = nbars * bsteps * step
    tail = int(1.2 * SR)
    mx = Mix(length, tail)
    mel = {k: parse_melody(v, phrase_bars * bsteps) for k, v in song['melody'].items()}
    lead, arpc, bassc = song['lead'], song['arp'], song['bass']
    dr = DRUMS[song['drums']]
    for pi, (sec, layers) in enumerate(form):
        layers = layers.split(',')
        chords = song['chords'][sec]
        for bi in range(phrase_bars):
            bar = pi * phrase_bars + bi
            b0 = bar * bsteps * step
            cn = chords[bi]
            root, _ = chord(cn)
            if 'bass' in layers:
                bm = 40 + ((root - 4) % 12)
                for s, (off, ln) in BASS[song['bassp']].items():
                    sig = note_sig('tri', bm + off, ln * step - 40, bassc)
                    mx.add('bass', b0 + s * step, sig, 0.0, bassc['vol'])
            if 'arp' in layers:
                tn = tones(cn, arpc.get('base', 60))
                for s in range(16):
                    ix = ARP[song['arpp']][s]
                    if ix is None:
                        continue
                    m = tn[ix % len(tn)] + 12 * arpc.get('oct', 0)
                    sig = note_sig(arpc.get('kind', 'pulse'), m, step - 30, arpc)
                    mx.add('arp', b0 + s * step, sig, -0.5 if (s // 2) % 2 else 0.5, arpc['vol'])
            if 'drums' in layers:
                last = bi == phrase_bars - 1
                for s in range(16):
                    t0 = b0 + s * step
                    fill = last and s >= 12 and song.get('fills', True)
                    if dr['k'][s] == 'x':
                        mx.add('drum', t0, kick(), 0.0, 0.5)
                    if dr['s'][s] == 'x' or fill:
                        mx.add('drum', t0, snare(0.8 if fill else 1.0), 0.1, 0.4)
                    if dr['h'] and dr['h'][s] == 'x':
                        mx.add('drum', t0, hat(0.7 if s % 4 else 1.0), -0.3, 0.3)
                    if dr.get('o') and dr['h'][s] == 'x' and s % 8 == 2:
                        mx.add('drum', t0, hat(1.0, True), 0.3, 0.25)
                    if dr.get('b') and dr['b'][s] == 'x':
                        mx.add('drum', t0, shaker(1.0 if s % 4 == 2 else 0.6), 0.4 if (s // 2) % 2 else -0.4, 0.5)
        if 'lead' in layers or 'oct' in layers:
            for (s, ln, m) in mel[sec]:
                if m is None:
                    continue
                t0 = pi * phrase_bars * bsteps * step + s * step
                if 'lead' in layers:
                    sig = note_sig('pulse', m, max(60, ln * step - 80), lead)
                    mx.add('lead', t0, sig, 0.0, lead['vol'])
                if 'oct' in layers:
                    sig = note_sig('pulse', m + 12, max(60, ln * step - 80), dict(lead, duty=0.125, vol=0))
                    mx.add('oct', t0, sig, 0.15, lead['vol'] * 0.38)
    out = np.zeros((2, length))
    for name in mx.buf:
        out += mx.folded(name)
    lead_bus = mx.folded('lead') + mx.folded('oct') if 'lead' in mx.buf else 0
    echo = song.get('echo', 3)
    if echo and 'lead' in mx.buf:
        d = echo * step
        out += 0.30 * np.roll(lead_bus, d, axis=1) + 0.14 * np.roll(lead_bus, 2 * d, axis=1)
    out[0] = boxlp(out[0], 2)
    out[1] = boxlp(out[1], 2)
    out = out - out.mean(axis=1, keepdims=True)
    out /= max(1e-9, np.abs(out).max()) / 0.92
    return out
