"""Звуки сундука: слои из записей CC0 и своего синтеза → public/sounds/chest/*.ogg.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/forge.py <папка с записями> [имена…]

Записи и откуда они — docs/CHEST-SOUND.md. Всё считается одинаково от запуска к запуску.
"""
import os
import sys

import numpy as np
import soundfile as sf
from scipy import signal

SR = 48000
SRC = sys.argv[1]
ONLY = set(sys.argv[2:])
OUT = os.path.join(os.path.dirname(__file__), '../../public/sounds/chest')
WAV = os.environ.get('CHEST_WAV')
rng = np.random.default_rng(1224)

# ── Инструменты ────────────────────────────────────────────────


def n_of(sec):
    return int(round(sec * SR))


def db(v):
    return 10 ** (v / 20)


def filt(x, kind, hz, order=4):
    hz = np.clip(np.atleast_1d(hz), 12, SR / 2 - 200)
    sos = signal.butter(order, hz if len(hz) > 1 else hz[0], kind, fs=SR, output='sos')
    return signal.sosfilt(sos, x, axis=0)


def lp(x, hz, order=4):
    return filt(x, 'lowpass', hz, order)


def hp(x, hz, order=4):
    return filt(x, 'highpass', hz, order)


def bp(x, lo, hi, order=2):
    return filt(x, 'bandpass', [lo, hi], order)


def sweep_lp(x, hz_from, hz_to, curve=1.0, block=256):
    """Фильтр едет вместе со звуком: мутнеет или раскрывается."""
    out = np.zeros_like(x)
    n = len(x)
    zi = None
    for a in range(0, n, block):
        k = (a / n) ** curve
        hz = hz_from * (hz_to / hz_from) ** k
        sos = signal.butter(2, min(hz, SR / 2 - 300), 'lowpass', fs=SR, output='sos')
        if zi is None:
            zi = np.zeros((sos.shape[0], 2) + x.shape[1:])
        out[a:a + block], zi = signal.sosfilt(sos, x[a:a + block], axis=0, zi=zi)
    return out


def env(n, points):
    """Огибающая по точкам (сек, уровень)."""
    t = np.arange(n) / SR
    return np.interp(t, [p[0] for p in points], [p[1] for p in points])


def decay(n, t60):
    return 10 ** (-3 * np.arange(n) / SR / t60)


def stereo(x, spread=0.0):
    if x.ndim == 2:
        return x
    if not spread:
        return np.stack([x, x], 1)
    d = n_of(0.011 * spread)
    late = np.concatenate([np.zeros(d), x])[:len(x)]
    return np.stack([x + late * 0.35 * spread, x - late * 0.35 * spread], 1)


def pan(x, p):
    a = (p + 1) * np.pi / 4
    m = x if x.ndim == 1 else x.mean(1)
    return np.stack([m * np.cos(a), m * np.sin(a)], 1) * 1.2


def rate(x, r):
    """Выше и короче при r > 1 — как ускоренная плёнка."""
    n = max(8, int(len(x) / r))
    at = np.linspace(0, len(x) - 1, n)
    if x.ndim == 1:
        return np.interp(at, np.arange(len(x)), x)
    return np.stack([np.interp(at, np.arange(len(x)), x[:, c]) for c in range(x.shape[1])], 1)


def tape(x, r0, r1):
    """Плёнка тормозит от r0 до r1: обломки вязнут вместе с картинкой."""
    n = int(len(x) / ((r0 + r1) / 2))
    speed = np.linspace(r0, r1, n)
    at = np.minimum(np.cumsum(speed), len(x) - 1)
    if x.ndim == 1:
        return np.interp(at, np.arange(len(x)), x)
    return np.stack([np.interp(at, np.arange(len(x)), x[:, c]) for c in range(x.shape[1])], 1)


def drive(x, k):
    return np.tanh(x * k) / np.tanh(k)


def noise(sec, ch=2):
    return rng.standard_normal((n_of(sec), ch)) if ch > 1 else rng.standard_normal(n_of(sec))


cache = {}


def rec(name, r=1.0, trim=True, sec=None, soft=False):
    """Запись: 48 кГц, пик 1. Начинается с самого удара, а не с шороха перед ним; `soft` — с первого слышимого звука."""
    key = (name, r, trim, sec, soft)
    if key in cache:
        return cache[key].copy()
    x, sr = sf.read(os.path.join(SRC, name), always_2d=True)
    if sr != SR:
        g = np.gcd(sr, SR)
        x = signal.resample_poly(x, SR // g, sr // g, axis=0)
    if x.shape[1] == 1:
        x = np.repeat(x, 2, 1)
    a = np.abs(x).max(1)
    if trim:
        w = n_of(0.003)
        e = np.convolve(a, np.ones(w) / w, 'same')
        first = max(0, np.argmax(e > e.max() * (0.05 if soft else 0.42)) - (48 if soft else n_of(0.0035)))
        x = x[first:]
        x[:96] *= np.linspace(0, 1, 96)[:, None]
    if r != 1:
        x = rate(x, r)
    if sec:
        x = x[:n_of(sec)]
        f = min(len(x), n_of(0.02))
        x[-f:] *= np.linspace(1, 0, f)[:, None]
    x = x / (np.abs(x).max() + 1e-9)
    cache[key] = x
    return x.copy()


class Mix:
    def __init__(self, sec):
        self.x = np.zeros((n_of(sec), 2))

    def add(self, x, at=0.0, gain=1.0):
        x = stereo(x) * gain
        a = n_of(at)
        n = min(len(x), len(self.x) - a)
        if n > 0:
            self.x[a:a + n] += x[:n]
        return self


def space(sec, bright=6000, pre=0.012, seed=1):
    """Зал: шум, который гаснет, верх — быстрее низа."""
    r = np.random.default_rng(seed)
    n = n_of(sec)
    x = r.standard_normal((n, 2))
    low = lp(x, 500, 2) * decay(n, sec * 1.0)[:, None] * 1.6
    mid = bp(x, 500, 3000) * decay(n, sec * 0.7)[:, None]
    top = lp(hp(x, 3000, 2), bright, 2) * decay(n, sec * 0.36)[:, None] * 0.8
    ir = low + mid + top
    ir[:n_of(0.004)] *= np.linspace(0, 1, n_of(0.004))[:, None]
    ir = np.concatenate([np.zeros((n_of(pre), 2)), ir])
    return ir / np.sqrt((ir ** 2).sum(0)).max()


HALL = space(3.0, 6500, 0.018, 3)
CAVE = space(1.7, 4200, 0.01, 5)
ROOM = space(0.55, 7000, 0.004, 7)


def wet(x, ir, amount, dry=1.0, tail=True):
    x = stereo(x)
    w = np.stack([signal.fftconvolve(x[:, c], ir[:, c]) for c in (0, 1)], 1)
    if not tail:
        w = w[:len(x)]
    out = np.zeros_like(w)
    out[:len(x)] = x * dry
    return out + w * amount


def finish(x, peak=-1.0, loud=None, end=0.05, start=0.0):
    """Убрать постоянную, поджать верхушки, выровнять, закрыть хвост."""
    x = hp(stereo(x), 24, 2)
    if loud is not None:
        # Громкость по самым плотным 120 мс: удары сравниваются ударами, а не хвостами.
        m = np.sqrt(np.convolve((x ** 2).mean(1), np.ones(n_of(0.12)) / n_of(0.12), 'same').max()) + 1e-9
        x = x * db(loud) / m
    top = db(peak)
    over = np.abs(x).max(1)
    # Мягкий потолок: всё, что выше 0.7 от пика, сжимается, а не режется.
    knee = top * 0.7
    g = np.ones(len(x))
    hot = over > knee
    g[hot] = (knee + (top - knee) * np.tanh((over[hot] - knee) / (top - knee))) / over[hot]
    x = x * g[:, None]
    a = np.abs(x).max(1)
    alive = np.where(a > db(-62))[0]
    if len(alive):
        x = x[:min(len(x), alive[-1] + n_of(0.02))]
    f = min(len(x), n_of(end))
    x[-f:] *= (np.linspace(1, 0, f) ** 1.5)[:, None]
    if start:
        s = n_of(start)
        x[:s] *= np.linspace(0, 1, s)[:, None]
    return x


# ── Голоса ─────────────────────────────────────────────────────


def sub(sec, hi, lo, t60, k=1.4, drop=0.06):
    """Удар в живот: синус падает вниз за первые миллисекунды."""
    n = n_of(sec)
    t = np.arange(n) / SR
    hz = lo + (hi - lo) * np.exp(-t / drop)
    x = np.sin(2 * np.pi * np.cumsum(hz) / SR) * decay(n, t60)
    x[:n_of(0.002)] *= np.linspace(0, 1, n_of(0.002))
    return drive(x, k)


def bell(hz, sec, bright=1.0, strike=1.0):
    """Колокол: негармонические призвуки, верхние гаснут первыми."""
    n = n_of(sec)
    t = np.arange(n) / SR
    x = np.zeros(n)
    for ratio, amp, life in [(0.5, 0.35, 1.0), (1, 1, 0.9), (1.19, 0.32, 0.7), (1.5, 0.3, 0.6), (2.0, 0.62, 0.55), (2.52, 0.24, 0.4), (2.66, 0.22, 0.36), (3.01, 0.26, 0.3), (4.17, 0.18, 0.2), (5.43, 0.13, 0.14), (6.8, 0.08, 0.1)]:
        f = hz * ratio
        if f > 15000:
            continue
        x += amp * (bright if ratio > 1.4 else 1) * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) * decay(n, sec * life)
    c = noise(0.012, 1) * decay(n_of(0.012), 0.01) * 0.5 * strike
    x[:len(c)] += hp(c, 2500, 2)
    x[:n_of(0.001)] *= np.linspace(0, 1, n_of(0.001))
    return x / 2.6


def harp(hz, sec, soft=0.5):
    """Струна Карплуса — Стронга."""
    n = n_of(sec)
    p = SR / hz
    m = int(p)
    b = lp(rng.uniform(-1, 1, m), 2500 + 5000 * (1 - soft), 1)
    x = np.zeros(n)
    x[:m] = b
    g = 10 ** (-3 / (sec * hz)) * 0.999
    a = np.zeros(m + 2)
    a[0] = 1
    a[m] = -g * 0.5
    a[m + 1] = -g * 0.5
    return signal.lfilter([1], a, x)


VOWEL = {'a': [(730, 1.0, 90), (1150, 0.55, 110), (2600, 0.32, 160), (3500, 0.22, 200)], 'o': [(420, 1.0, 80), (760, 0.4, 90), (2500, 0.12, 150), (3400, 0.08, 200)]}


def saws(hz, sec, voices, spread=0.012, vib=0.0045, seed=0):
    """Много певцов или скрипок на одной ноте: у каждого своя расстройка, вибрато и вход."""
    r = np.random.default_rng(seed + int(hz * 10))
    n = n_of(sec)
    t = np.arange(n) / SR
    out = np.zeros((n, 2))
    for _ in range(voices):
        cents = r.normal(0, spread)
        wob = vib * np.sin(2 * np.pi * r.uniform(4.6, 6.1) * t + r.uniform(0, 6.28)) * np.clip(t / 0.35, 0, 1)
        slow = np.interp(t, np.linspace(0, sec, 9), r.normal(0, spread * 0.35, 9))
        ph = np.cumsum(hz * (1 + cents + wob + slow)) / SR + r.uniform()
        # Пила без зеркальных призвуков: сумма гармоник до 9 кГц.
        x = np.zeros(n)
        for h in range(1, max(2, min(40, int(9000 / hz)))):
            x += np.sin(2 * np.pi * h * ph) / h
        p = r.uniform(-0.8, 0.8)
        a = (p + 1) * np.pi / 4
        out += np.stack([x * np.cos(a), x * np.sin(a)], 1)
    return out / voices ** 0.6


def choir(hz, sec, vowel='a', voices=9, seed=0):
    x = saws(hz, sec, voices, 0.007, 0.005, seed)
    out = np.zeros_like(x)
    for f, amp, bw in VOWEL[vowel]:
        out += bp(x, f - bw, f + bw, 1) * amp
    air = bp(noise(sec), 2500, 7000, 1) * 0.02
    return out * 1.6 + lp(x, 320, 2) * 0.25 + air


def brass(hz, sec, swell, seed=0, dark=1.0):
    """Медь: чем громче, тем ярче."""
    x = saws(hz, sec, 4, 0.0035, 0.002, seed + 50)
    n = len(x)
    out = np.zeros_like(x)
    prev = 0
    lvl = env(n, swell)
    for cut in (420, 900, 1800, 3600):
        band = lp(x, cut * dark, 2) - prev
        prev = prev + band
        need = {420: 0.0, 900: 0.25, 1800: 0.5, 3600: 0.72}[cut]
        out += band * (np.clip((lvl - need) / 0.3, 0, 1) if need else np.ones(n))[:, None]
    return drive(out * lvl[:, None] * 0.8, 1.5)


def shimmer(sec, notes, count, seed=0, up=True):
    """Россыпь мелких колокольчиков по нотам аккорда."""
    r = np.random.default_rng(seed)
    m = Mix(sec + 0.6)
    for i in range(count):
        k = i / count
        hz = notes[min(len(notes) - 1, int((k if up else r.uniform()) * len(notes)))] * r.choice([1, 2])
        n = n_of(0.35)
        t = np.arange(n) / SR
        x = (np.sin(2 * np.pi * hz * t) + 0.35 * np.sin(2 * np.pi * hz * 2.76 * t)) * decay(n, r.uniform(0.18, 0.42))
        x[:24] *= np.linspace(0, 1, 24)
        m.add(pan(x, r.uniform(-0.9, 0.9)), k * sec + r.uniform(0, 0.03), r.uniform(0.25, 0.8) * (0.4 + 0.6 * k))
    return m.x


def whoosh(sec, lo, hi, peak=0.6, q=0.8, seed=0):
    r = np.random.default_rng(seed + 900)
    n = n_of(sec)
    x = r.standard_normal((n, 2))
    out = np.zeros_like(x)
    block = 256
    zi = None
    for a in range(0, n, block):
        k = a / n
        c = lo * (hi / lo) ** (k / peak if k < peak else 1 - (k - peak) / (1 - peak) * 0.7)
        sos = signal.butter(1, [c / (1 + q), min(c * (1 + q), SR / 2 - 300)], 'bandpass', fs=SR, output='sos')
        if zi is None:
            zi = np.zeros((sos.shape[0], 2, 2))
        out[a:a + block], zi = signal.sosfilt(sos, x[a:a + block], axis=0, zi=zi)
    t = np.linspace(0, 1, n)
    e = np.where(t < peak, (t / peak) ** 2.2, np.clip(1 - (t - peak) / (1 - peak), 0, 1) ** 1.6)
    return out * e[:, None] * 2.2


def thunder(sec, power, seed=0):
    """Близкая молния: сухой треск, разрыв и раскат. Треск — пачка случайных щелчков, как у настоящего разряда."""
    r = np.random.default_rng(seed + 300)
    n = n_of(sec)
    crack = np.zeros((n, 2))
    at = 0.0
    while at < 0.05 + power * 0.05:
        i = n_of(at)
        m = n_of(r.uniform(0.002, 0.012))
        c = r.standard_normal((m, 2)) * decay(m, 0.012)[:, None] * r.uniform(0.4, 1) * (1 - at * 6)
        crack[i:i + m] += c[:max(0, n - i)]
        at += r.exponential(0.006)
    crack = hp(crack, 900, 2) * 1.4
    tear = bp(r.standard_normal((n, 2)), 180, 2400, 1) * env(n, [(0, 0), (0.004, 1), (0.05, 0.6), (0.16, 0.2), (0.5 * power, 0.04), (sec, 0)])[:, None]
    roll = lp(r.standard_normal((n, 2)), 130, 2) * 5
    wob = np.interp(np.arange(n) / SR, np.linspace(0, sec, 14), r.uniform(0.35, 1, 14))
    roll *= (env(n, [(0, 0), (0.03, 1), (0.35 * sec, 0.5), (sec, 0)]) * wob)[:, None]
    return drive(crack + tear * 1.3 + roll * 0.8 * power, 1.7)


def growl(sec, hz0, hz1, rough=26, seed=0):
    """Горло: пила с хрипом. Хрип — частая рваная модуляция, как у льва и крокодила вместе."""
    r = np.random.default_rng(seed)
    n = n_of(sec)
    t = np.arange(n) / SR
    k = np.linspace(0, 1, n)
    hz = hz0 + (hz1 - hz0) * k + 5 * np.sin(2 * np.pi * 3.1 * t)
    ph = np.cumsum(hz * (1 + 0.03 * np.interp(t, np.linspace(0, sec, int(sec * 60)), r.standard_normal(int(sec * 60))))) / SR
    x = sum(np.sin(2 * np.pi * h * ph) / h ** 0.8 for h in range(1, 28))
    flut = 0.55 + 0.45 * np.sign(np.sin(2 * np.pi * np.cumsum(rough * (1 + 0.25 * np.sin(t * 9))) / SR)) * np.abs(np.sin(2 * np.pi * rough * 0.5 * t)) ** 0.4
    x = x * flut
    out = bp(x, 160, 520, 1) * 1.2 + bp(x, 700, 1300, 1) * 0.8 + bp(x, 2100, 3000, 1) * 0.25 + lp(x, 140, 2) * 0.8
    return out / np.abs(out).max()


# ── Ноты: всё в ре, чтобы удары, нарастание и аккорд редкости сложились ───────────

D = 146.83
N = {'D1': D / 4, 'A1': 55.0, 'Bb1': 58.27, 'C2': 65.41, 'D2': D / 2, 'Eb2': 77.78, 'F2': 87.31, 'F#2': 92.5, 'G2': 98.0, 'A2': 110.0, 'Bb2': 116.54, 'B2': 123.47, 'C3': 130.81, 'D3': D, 'Eb3': 155.56, 'E3': 164.81, 'F3': 174.61, 'F#3': 185.0, 'G3': 196.0, 'A3': 220.0, 'Bb3': 233.08, 'B3': 246.94, 'C4': 261.63, 'C#4': 277.18, 'D4': D * 2, 'Eb4': 311.13, 'E4': 329.63, 'F4': 349.23, 'F#4': 369.99, 'G4': 392.0, 'A4': 440.0, 'Bb4': 466.16, 'B4': 493.88, 'C5': 523.25, 'C#5': 554.37, 'D5': D * 4, 'E5': 659.25, 'F#5': 739.99, 'G5': 783.99, 'A5': 880.0, 'B5': 987.77, 'C#6': 1108.73, 'D6': D * 8, 'E6': 1318.5, 'F#6': 1479.98, 'A6': 1760.0, 'D7': D * 16}


def notes(s):
    return [N[k] for k in s.split()]


SOUNDS = {}


def sound(f):
    SOUNDS[f.__name__.replace('_', '-')] = f
    return f


# ── Сундук: появление ──────────────────────────────────────────


@sound
def myth_fall():
    """0,47 с: метеор сверху — вой вниз, огонь, воздух."""
    s = 0.47
    m = Mix(s + 0.05)
    n = n_of(s)
    t = np.arange(n) / SR
    hz = 1500 * (260 / 1500) ** (t / s)
    howl = np.sin(2 * np.pi * np.cumsum(hz) / SR) * 0.3 + np.sin(2 * np.pi * np.cumsum(hz * 1.503) / SR) * 0.14
    m.add(stereo(howl * (t / s) ** 1.7, 1), 0, 0.5)
    m.add(whoosh(s, 500, 3400, 0.92, 1.2, 1), 0, 1.0)
    m.add(lp(noise(s), 160, 2) * ((t / s) ** 2)[:, None] * 4, 0, 1.0)
    return finish(wet(m.x, ROOM, 0.3, tail=False), -2, -15, 0.008)


@sound
def myth_land():
    """Тяжёлый сундук бьёт в каменный пол: низ, камень, железо внутри, осыпь."""
    m = Mix(1.5)
    m.add(sub(1.1, 165, 34, 0.85, 2.2, 0.035), 0, 1.25)
    m.add(rec('imp/qubodupImpact/qubodupImpactStone.flac', 0.8), 0, 0.9)
    m.add(lp(rec('chunky/a.mp3', 1.25, sec=1.1), 1800), 0.0, 0.7)
    m.add(rec('sfx1/slam_02.ogg', 0.85), 0.002, 0.75)
    m.add(rec('sfx1/metal_08.ogg', 0.9), 0.004, 0.6)
    m.add(rec('rpgpack/chainmail1.wav', 0.85, soft=True), 0.03, 0.32)
    m.add(rec('brk/bfh1_rock_breaking_01.ogg', 0.9), 0.02, 0.4)
    m.add(pan(rec('brk/bfh1_rock_falling_03.ogg', 0.95), -0.5), 0.22, 0.24)
    m.add(pan(rec('brk/bfh1_rock_falling_01.ogg', 1.1), 0.6), 0.34, 0.2)
    return finish(wet(drive(m.x, 1.3), CAVE, 0.4), -0.8, -8.5, 0.3)


def latch(i):
    """Цепь вылетает из стены и щёлкает на сундуке: четыре раза, каждый раз туже и выше."""
    m = Mix(0.8)
    r = [0.82, 0.9, 1.0, 1.12][i]
    m.add(pan(rec('rpg/chain_0%d.ogg' % (1 + i % 3), 1.35 * r, sec=0.2, soft=True), [-0.7, 0.7, -0.6, 0.6][i]), 0, 0.5)
    m.add(rec('metal/bong1.wav', 1.7 * r, sec=0.5), 0.09, 0.34)
    m.add(rec('sfx2/sfx100v2_metal_hit_01.ogg', 1.05 * r), 0.09, 0.8)
    m.add(rec('rpg/lock_01.ogg', 0.9 * r), 0.085, 0.55)
    m.add(sub(0.25, 150 * r, 60 * r, 0.16, 1.5, 0.02), 0.09, 0.55)
    return finish(wet(m.x, ROOM, 0.5), -2, -14 + i, 0.08)


for _i in range(4):
    SOUNDS['myth-latch-%d' % (_i + 1)] = (lambda i: lambda: latch(i))(_i)


# ── Удары игрока ───────────────────────────────────────────────


def bolt(i):
    """Молния по железу: треск разряда, звон корпуса, удар в живот. Каждый следующий больше прошлого."""
    big = [0.55, 0.75, 1.0, 1.35][i]
    m = Mix(1.2 + big * 1.4)
    m.add(thunder(0.7 + big * 1.1, big, i), 0, 0.85)
    m.add(sub(0.5 + big * 0.5, 190, 44 - i * 3, 0.3 + big * 0.4, 2.0, 0.03), 0, 0.85 + big * 0.3)
    m.add(rec('imp/qubodupImpact/qubodupImpactMetal.flac', 0.95 - i * 0.07), 0, 0.75)
    m.add(rec('wm2/metal%d.aif' % [5, 3, 9, 1][i], 0.72 - i * 0.05), 0.004, 0.42)
    m.add(rec('sfx1/metal_%s.ogg' % ['06', '09', '08', '08'][i], 1.05 - i * 0.1), 0.0, 0.55)
    m.add(pan(rec('brk/bfh1_metal_falling_0%d.ogg' % [3, 2, 1, 1][i], 1.0), 0.5 if i % 2 else -0.5), 0.12, 0.2 + i * 0.05)
    if i > 1:
        m.add(rec('bang/cannon_01.ogg', 0.9 - (i - 2) * 0.12), 0.0, 0.7)
    if i == 3:
        m.add(lp(rec('sfx1/gong_02.ogg', 0.5), 1500), 0.01, 0.6)
    return finish(wet(drive(m.x, 1.35), CAVE, 0.28 + i * 0.05), -0.8, [-11.5, -10.5, -9.5, -8][i], 0.35)


for _i in range(4):
    SOUNDS['myth-bolt-%d' % (_i + 1)] = (lambda i: lambda: bolt(i))(_i)


def snap(i):
    """Цепь лопается: щелчок металла, звон, хлёст и падение звеньев."""
    m = Mix(1.3)
    r = [1.0, 0.94, 0.88, 0.8][i]
    m.add(rec('sfx2/sfx100v2_metal_hit_02.ogg', 0.8), 0, 0.9)
    m.add(rec('rpgpack/sword-unsheathe2.wav', 0.75 * r), 0.0, 0.5)
    m.add(rec('metal/bing1.wav', 0.9 * r), 0.0, 0.45)
    m.add(pan(whoosh(0.22, 700, 3800, 0.4, 0.9, i), -0.4 if i % 2 else 0.4), 0.03, 0.35)
    side = -0.6 if i in (0, 2) else 0.6
    m.add(pan(rec('rpg/chain_03.ogg', 0.78 * r, soft=True), side), 0.16, 0.42)
    m.add(pan(rec('rpg/chain_01.ogg', 0.7 * r, soft=True), side), 0.42, 0.26)
    return finish(wet(m.x, ROOM, 0.45), -2, -15, 0.12)


for _i in range(4):
    SOUNDS['myth-snap-%d' % (_i + 1)] = (lambda i: lambda: snap(i))(_i)


@sound
def strike_note():
    """Нота удара, ре: высоту ей задаёт цвет света. Колокол с наковальней."""
    m = Mix(1.5)
    m.add(stereo(bell(N['D4'], 1.4, 1.1), 0.8), 0, 0.8)
    m.add(stereo(bell(N['D3'], 1.0, 0.7), 0.4), 0, 0.5)
    m.add(stereo(bell(N['A4'], 0.8, 0.8), 1), 0.004, 0.22)
    return finish(wet(m.x, HALL, 0.35), -3, -17, 0.3)


@sound
def tension_loop():
    """Петля ожидания, 2 с: низкое ре с биениями и пульсом. Каждый удар поднимает её выше и открывает фильтр."""
    s = 2.0
    n = n_of(s)
    t = np.arange(n) / SR
    x = np.zeros((n, 2))
    # Частоты кратны полгерцу — петля сходится без щелчка.
    for f, a, p in [(73.5, 1, 0), (74.0, 0.8, 0.5), (110.0, 0.5, -0.4), (110.5, 0.4, 0.4), (147.0, 0.35, 0.2), (155.5, 0.16, -0.6), (220.5, 0.12, 0.7)]:
        saw = sum(np.sin(2 * np.pi * f * h * t + h) / h for h in range(1, 12))
        x += pan(saw, p) * a
    pulse = 0.62 + 0.38 * np.cos(2 * np.pi * 4 * t) ** 2
    x = x * pulse[:, None]
    r = np.random.default_rng(4)
    hiss = np.fft.irfft(np.fft.rfft(r.standard_normal((n, 2)), axis=0) * (np.abs(np.fft.rfftfreq(n, 1 / SR) - 900) < 700)[:, None], n, axis=0)
    x = x * 0.16 + hiss * 0.05 * pulse[::-1, None]
    # Фильтр по кругу, чтобы начало и конец петли сошлись.
    X = np.fft.rfft(x, axis=0) / (1 + (np.fft.rfftfreq(n, 1 / SR) / 1400) ** 2)[:, None]
    x = np.fft.irfft(X, n, axis=0)
    return x / np.abs(x).max() * db(-6)


@sound
def myth_last():
    """Не открылся: сундук повис на последней цепи. Железо стонет, внизу сердце."""
    m = Mix(1.9)
    m.add(bp(rec('winch/winch - Marker #7.wav', 0.42, sec=1.5, soft=True), 120, 2600), 0, 0.6)
    m.add(bp(rec('winch/winch - Marker 2.wav', 0.5, sec=1.4, soft=True), 200, 3000), 0.1, 0.4)
    for at, g in [(0.12, 1), (0.34, 0.7), (0.82, 1), (1.04, 0.7)]:
        m.add(sub(0.3, 90, 42, 0.2, 1.6, 0.03), at, 0.75 * g)
    m.add(lp(noise(1.6), 90, 2) * env(n_of(1.6), [(0, 0), (0.8, 1), (1.6, 0)])[:, None] * 4, 0, 0.5)
    return finish(wet(m.x, HALL, 0.35), -3, -15, 0.4, 0.02)


# ── Тишина, падение, взрыв ─────────────────────────────────────


@sound
def hush():
    """0,9 с, конец — в самый конец тишины: всё втягивается внутрь и обрывается. Играет с середины, если тишина короче."""
    s = 0.9
    n = n_of(s)
    m = Mix(s)
    back = wet(rec('sfx1/gong_01.ogg', 0.7, sec=1.0), HALL, 0.8, 0.5)[:n_of(1.3)][::-1]
    m.add(back[-n:], 0, 0.5)
    m.add(whoosh(s, 180, 5200, 0.985, 1.0, 5), 0, 0.42)
    ring = np.sin(2 * np.pi * 3520 * np.arange(n) / SR) * env(n, [(0, 0), (0.5, 0.05), (0.88, 0.16), (0.9, 0)])
    m.add(stereo(ring, 1), 0, 0.3)
    # Удары изнутри всё чаще.
    for k, at in enumerate([0.05, 0.3, 0.5, 0.65, 0.76, 0.84]):
        m.add(sub(0.18, 110 + k * 8, 46, 0.12, 1.8, 0.02), at, 0.5 + k * 0.07)
        c = noise(0.03) * decay(n_of(0.03), 0.02)[:, None]
        m.add(hp(c, 3000, 2), at, 0.1 + k * 0.03)
    x = m.x * env(n, [(0, 0.5), (0.88, 1), (0.893, 0)])[:, None]
    return finish(x, -3, -16, 0.004)


@sound
def drop():
    """0,14 с перед ударом: воздух рвётся."""
    return finish(whoosh(0.15, 900, 5200, 0.93, 1.0, 7), -3, -16, 0.004)


def boom(size):
    """Взрыв. 1 — хлопок обычной вещи, 4 — мифическая и Реликвия: удар, провал, обломки вязнут вместе со временем."""
    s = [1.1, 1.7, 2.8, 3.6][size]
    m = Mix(s + 0.6)
    # 1. Щелчок: первые 10 мс решают, насколько это близко.
    c = noise(0.014) * decay(n_of(0.014), 0.009)[:, None]
    m.add(hp(c, 1200, 2), 0, 1.2)
    m.add(rec('sfx1/shot_01.ogg' if size < 2 else 'bang/shot_02.ogg', 0.9), 0, 0.7)
    # 2. Тело: пушка и настоящий взрыв.
    m.add(rec('bang/cannon_04.ogg', 1.05 - size * 0.1), 0, 0.9)
    if size:
        m.add(rec('bang/bang_01.ogg', 0.95 - size * 0.08), 0, 0.8)
    if size > 1:
        m.add(rec('chunky/a.mp3', 0.95, sec=3), 0.0, 0.9)
        m.add(rec('bang/cannon_01.ogg', 0.62), 0.004, 0.9)
        m.add(thunder(1.6, 1.4, 9), 0.0, 0.5)
    # 3. Низ: от него дрожит стол.
    m.add(sub(0.5 + size * 0.5, 210, 41 - size * 3, 0.4 + size * 0.3, 2.6, 0.04), 0, 1.1 + size * 0.15)
    # 4. Металл сундука рвётся.
    m.add(rec('sfx2/sfx100v2_metal_hit_01.ogg', 0.7), 0, 0.5 + size * 0.1)
    m.add(rec('brk/bfh1_metal_falling_01.ogg', 0.85, soft=True), 0.05, 0.3 + size * 0.05)
    x = wet(drive(m.x, 1.5 + size * 0.15), [ROOM, CAVE, HALL, HALL][size], [0.35, 0.35, 0.3, 0.32][size])
    if size < 2:
        return finish(x, -0.3, [-10, -8][size], 0.5)
    # Провал: грохот уходит за спину, как только время вязнет, — место хору и вещи.
    gate = 0.3
    x *= env(len(x), [(0, 1), (gate, 1), (gate + 0.2, 0.3), (gate + 1.1, 0.16), (len(x) / SR, 0)])[:, None]
    q = Mix(len(x) / SR)
    q.x += x[:len(q.x)]
    q.add(sub(2.6, 52, 27, 2.6, 1.5, 0.5) * env(n_of(2.6), [(0, 0), (0.25, 1), (2.6, 0.6)]), 0.2, 0.55)
    q.add(wet(lp(rec('sfx1/gong_01.ogg', 0.42), 2200), HALL, 0.4), 0.0, 0.5 + 0.1 * size)
    junk = Mix(1.2)
    for k, name in enumerate(['rpg/chain_01.ogg', 'rpg/chain_03.ogg', 'brk/bfh1_metal_falling_02.ogg', 'brk/bfh1_metal_falling_04.ogg', 'sfx2/sfx100v2_metal_01.ogg', 'rpgpack/chainmail2.wav', 'brk/bfh1_rock_breaking_01.ogg']):
        junk.add(pan(rec(name, 0.85 + k * 0.05, soft=True), [-0.8, 0.8, -0.4, 0.5, -0.6, 0.3, 0][k]), k * 0.045, 0.4)
    # Время вязнет: плёнка тормозит, верх уходит.
    q.add(wet(sweep_lp(tape(junk.x, 1.15, 0.2), 9000, 500, 0.6), HALL, 0.4), 0.17, 0.95)
    # Осыпь по полу, когда ход времени вернулся.
    r = np.random.default_rng(size)
    for k in range(12 + size * 4):
        nm = ['brk/bfh1_rock_falling_0%d.ogg' % (2 + k % 7), 'brk/bfh1_metal_hit_01.ogg', 'brk/bfh1_metal_falling_05.ogg'][0 if k % 3 else 1 + k % 2]
        q.add(pan(wet(rec(nm, r.uniform(0.8, 1.25)), ROOM, 0.4), r.uniform(-0.9, 0.9)), (1.2 if size == 3 else 0.85) + r.uniform(0, 1) ** 1.4 * 1.1, r.uniform(0.06, 0.2))
    return finish(q.x, -0.2, [0, 0, -7, -5.5][size], 0.6)


for _i in range(4):
    SOUNDS['boom-%d' % (_i + 1)] = (lambda i: lambda: boom(i))(_i)


# ── Вещь: нарастание и аккорд редкости ─────────────────────────


def chord(m, names, at, sec, choir_g=0.0, brass_g=0.0, bell_g=0.0, harp_g=0.0, vowel='a', roll=0.0, seed=0, swell=None):
    ns = notes(names)
    for i, hz in enumerate(ns):
        t = at + i * roll
        if choir_g:
            x = choir(hz, sec, vowel, 7, seed + i)
            m.add(x * env(len(x), swell or [(0, 0), (0.09, 1), (sec * 0.55, 0.75), (sec, 0)])[:, None], t, choir_g / len(ns) ** 0.5)
        if brass_g and hz < 480:
            m.add(brass(hz, sec, swell or [(0, 0), (0.035, 1), (0.16, 0.78), (sec * 0.6, 0.6), (sec, 0)], seed + i), t, brass_g / len(ns) ** 0.5)
        if bell_g:
            m.add(pan(bell(hz * 2, min(sec * 1.2, 3), 0.9), (i / max(1, len(ns) - 1) - 0.5) * 1.2), t, bell_g / len(ns) ** 0.5)
        if harp_g:
            m.add(pan(harp(hz, min(sec, 1.8), 0.4), (i / max(1, len(ns) - 1) - 0.5)), t, harp_g / len(ns) ** 0.4)
    return m


def timpani(hz, sec=1.2):
    n = n_of(sec)
    t = np.arange(n) / SR
    x = sum(a * np.sin(2 * np.pi * hz * r * t) * decay(n, sec * l) for r, a, l in [(1, 1, 0.8), (1.5, 0.55, 0.5), (1.99, 0.35, 0.4), (2.44, 0.2, 0.25)])
    x[:n_of(0.02)] += lp(noise(0.02, 1), 1200, 2) * decay(n_of(0.02), 0.015) * 1.5
    return x


@sound
def chord_common():
    """Квинта двумя колокольчиками: коротко и приятно."""
    m = Mix(1.0)
    m.add(pan(bell(N['D5'], 0.7), -0.3), 0, 0.8)
    m.add(pan(bell(N['A5'], 0.8), 0.3), 0.075, 0.75)
    m.add(harp(N['D4'], 0.6), 0, 0.4)
    return finish(wet(m.x, ROOM, 0.5), -4, -18, 0.2)


@sound
def chord_uncommon():
    """Мажорное трезвучие вверх."""
    m = Mix(1.2)
    for i, k in enumerate(notes('D5 F#5 A5')):
        m.add(pan(bell(k, 0.9), i * 0.4 - 0.4), i * 0.07, 0.7)
        m.add(harp(k / 2, 0.8), i * 0.07, 0.4)
    return finish(wet(m.x, ROOM, 0.6), -4, -17, 0.25)


@sound
def chord_rare():
    """Мажор с ноной: четыре шага вверх и мягкая россыпь."""
    m = Mix(1.9)
    for i, k in enumerate(notes('D4 A4 E5 F#5 A5 D6')):
        m.add(pan(bell(k, 1.3), i * 0.3 - 0.75), i * 0.055, 0.55)
        m.add(pan(harp(k, 1.2), 0.6 - i * 0.25), i * 0.055, 0.45)
    chord(m, 'D4 F#4 A4', 0.1, 1.2, choir_g=0.22, vowel='o', seed=1)
    m.add(shimmer(0.5, notes('D6 E6 F#6 A6'), 12, 2), 0.3, 0.14)
    return finish(wet(m.x, HALL, 0.35), -3, -16, 0.4)


@sound
def chord_epic():
    """Си-минор с ноной: арфа взлетает, хор раскрывается, колокол сверху."""
    m = Mix(2.6)
    for i, k in enumerate(notes('B2 F#3 B3 D4 F#4 A4 C#5 F#5 B5 C#6')):
        m.add(pan(harp(k, 1.8, 0.3), i * 0.18 - 0.8), i * 0.032, 0.5)
    chord(m, 'B2 F#3 D4 A4 C#5', 0.24, 1.9, choir_g=0.62, bell_g=0.32, seed=3)
    m.add(sub(0.9, 120, 61.7, 0.8, 1.5, 0.05), 0.24, 0.5)
    m.add(shimmer(0.8, notes('B5 C#6 D6 F#6'), 22, 4), 0.3, 0.16)
    return finish(wet(m.x, HALL, 0.42), -2, -14, 0.5)


@sound
def chord_legendary():
    """Соль — ре мажор: медь, литавры и колокола, развязка сразу."""
    m = Mix(3.4)
    chord(m, 'G2 D3 B3 D4', 0, 0.3, brass_g=0.75, choir_g=0.3, seed=5, swell=[(0, 0), (0.02, 1), (0.2, 0.8), (0.3, 0)])
    m.add(timpani(N['G2']), 0, 0.6)
    chord(m, 'D2 D3 A3 D4 F#4 A4', 0.24, 2.6, brass_g=0.95, choir_g=0.6, bell_g=0.36, seed=7)
    m.add(timpani(N['D2'], 1.6), 0.24, 0.9)
    m.add(sub(1.4, 140, 73.4, 1.1, 1.6, 0.05), 0.24, 0.55)
    m.add(rec('sfx1/bell_01.ogg', 0.5), 0.24, 0.12)
    m.add(shimmer(1.1, notes('D6 F#6 A6 D7'), 34, 6), 0.3, 0.15)
    return finish(wet(m.x, HALL, 0.4), -1, -11.5, 0.7)


@sound
def chord_mythic():
    """Си-бемоль — до — ре мажор: три ступени вверх, на третьей открывается всё."""
    m = Mix(4.4)
    a, b, c = 0.0, 0.2, 0.44
    short = [(0, 0), (0.018, 1), (0.15, 0.85), (0.25, 0)]
    chord(m, 'Bb1 Bb2 F3 Bb3 D4', a, 0.25, brass_g=0.9, choir_g=0.4, seed=11, swell=short)
    chord(m, 'C2 C3 G3 C4 E4', b, 0.29, brass_g=1.0, choir_g=0.45, seed=13, swell=[(0, 0), (0.018, 1), (0.18, 0.9), (0.29, 0)])
    chord(m, 'D2 A2 D3 A3 D4 F#4 A4 D5', c, 3.2, brass_g=1.25, choir_g=0.95, bell_g=0.42, seed=17)
    chord(m, 'D5 F#5 A5', c + 0.03, 2.8, choir_g=0.4, seed=19)
    for at, k, g in [(a, 'Bb1', 0.7), (b, 'C2', 0.75), (c, 'D2', 1.1), (c + 0.11, 'D2', 0.5)]:
        m.add(timpani(N[k], 1.6), at, g)
    m.add(sub(2.4, 150, 36.7, 2.0, 1.8, 0.06), c, 0.85)
    m.add(lp(rec('sfx1/gong_01.ogg', 0.5), 3500), c, 0.5)
    m.add(rec('sfx1/bell_03.ogg', 0.55), c, 0.1)
    m.add(shimmer(1.5, notes('A5 D6 F#6 A6 D7'), 52, 8), c + 0.05, 0.16)
    return finish(wet(m.x, HALL, 0.42), -0.6, -9.5, 0.9)


@sound
def chord_relic():
    """Реликвия: низкий хор на открытой квинте, над ним ми-бемоль — и медленное золото фа-диеза сверху."""
    m = Mix(5.2)
    c = 0.36
    chord(m, 'Eb2 Bb2 Eb3 G3', 0, 0.42, brass_g=0.9, choir_g=0.6, vowel='o', seed=21, swell=[(0, 0), (0.03, 1), (0.28, 0.9), (0.42, 0)])
    m.add(timpani(N['Eb2'], 1.5), 0, 0.8)
    chord(m, 'D1 D2 A2 D3 A3 D4', c, 3.9, brass_g=1.2, choir_g=1.0, vowel='o', seed=23)
    chord(m, 'F#4 A4 D5 E5', c + 0.4, 3.4, choir_g=0.6, bell_g=0.4, seed=29, swell=[(0, 0), (0.7, 1), (2.0, 0.7), (3.4, 0)])
    m.add(timpani(N['D2'], 2.0), c, 1.1)
    m.add(sub(3.0, 130, 36.7, 2.6, 1.8, 0.08), c, 0.95)
    m.add(lp(rec('sfx1/gong_01.ogg', 0.36), 2600), c, 0.75)
    for i, k in enumerate(notes('A5 F#6 E6 D6 A6 D7')):
        m.add(pan(bell(k, 1.8, 0.7), (-1) ** i * 0.6), c + 0.5 + i * 0.16, 0.18)
    m.add(shimmer(2.0, notes('D6 E6 F#6 A6'), 40, 10), c + 0.6, 0.12)
    return finish(wet(m.x, HALL, 0.5), -0.6, -9.5, 1.0)


def rise(names, sec, power, vowel='a', seed=0):
    """Нарастание к вещи: хор и воздух открываются, конец — ровно в аккорд."""
    m = Mix(sec)
    n = n_of(sec)
    up = [(0, 0), (sec * 0.5, 0.22), (sec * 0.97, 1), (sec, 0)]
    chord(m, names, 0, sec, choir_g=0.8 * power, vowel=vowel, seed=seed, swell=up)
    m.add(whoosh(sec, 300, 7000, 0.98, 1.1, seed), 0, 0.3 * power)
    # Тон ползёт вверх на октаву: чем реже вещь, тем выше приходит.
    t = np.arange(n) / SR
    hz = 220 * (2 ** (np.clip(t / sec, 0, 1) ** 1.6 * (0.6 + power)))
    g = sum(np.sin(2 * np.pi * np.cumsum(hz * d) / SR + i) for i, d in enumerate([1, 1.005, 1.498, 2.003]))
    m.add(stereo(g * (t / sec) ** 2.4, 1), 0, 0.07 * power)
    x = sweep_lp(m.x, 500, 14000, 1.3)
    return finish(x * env(n, [(0, 1), (sec - 0.012, 1), (sec, 0)])[:, None], -3, -15 + power * 2, 0.006)


SOUNDS['rise-epic'] = lambda: rise('B3 D4 F#4 A4', 1.1, 0.7, 'o', 31)
SOUNDS['rise-legendary'] = lambda: rise('G3 B3 D4 A4', 1.7, 0.9, 'a', 33)
SOUNDS['rise-mythic'] = lambda: rise('G3 Bb3 D4 F4 A4', 2.2, 1.1, 'a', 35)
SOUNDS['rise-relic'] = lambda: rise('G2 Bb2 Eb3 G3 D4', 2.6, 1.2, 'o', 37)


@sound
def sigh():
    """Вздох вещи: воздух выдохнули, по нему россыпь."""
    m = Mix(1.4)
    m.add(whoosh(0.9, 900, 4200, 0.18, 0.7, 41), 0, 0.5)
    m.add(rec('rpg/spell_02.ogg', 0.8, soft=True), 0.02, 0.22)
    m.add(shimmer(0.7, notes('A5 D6 E6 A6 D7'), 26, 12), 0.03, 0.4)
    return finish(wet(m.x, HALL, 0.4), -5, -21, 0.4)


# ── Монеты и герой ─────────────────────────────────────────────


def coin(i):
    """Камень падает на камень. Высоту крутит сцена."""
    m = Mix(0.5)
    m.add(rec(['rpg/item_gem_02.ogg', 'sfx2/sfx100v2_glass_01.ogg', 'rpg/item_gem_03.ogg'][i], 1.3), 0, 0.6)
    m.add(bell([N['D6'], N['E6'], N['F#6']][i], 0.35, 0.8), 0.0, 0.5)
    m.add(rec('brk/bfh1_rock_hit_01.ogg', 1.4), 0, 0.16)
    return finish(wet(m.x, ROOM, 0.35), -6, -22, 0.08)


for _i in range(3):
    SOUNDS['coin-%d' % (_i + 1)] = (lambda i: lambda: coin(i))(_i)


@sound
def hero_jump():
    m = Mix(0.45)
    m.add(whoosh(0.34, 260, 1500, 0.35, 0.9, 51), 0, 0.8)
    m.add(rec('rpgpack/cloth.wav', 1.1, sec=0.3, soft=True), 0.0, 0.4)
    return finish(m.x, -6, -20, 0.05)


@sound
def hero_grab():
    """Поймал: хлопок ладоней, звон и тёплая квинта."""
    m = Mix(1.2)
    m.add(rec('imp/qubodupImpact/qubodupImpactMeat02.flac', 1.25), 0, 0.7)
    m.add(rec('rpgpack/metal-ringing.wav', 1.12), 0, 0.3)
    for i, k in enumerate(notes('D5 A5 D6')):
        m.add(pan(bell(k, 0.9), i * 0.5 - 0.5), i * 0.018, 0.4)
    m.add(sub(0.3, 170, 73, 0.2, 1.6, 0.025), 0, 0.6)
    return finish(wet(m.x, ROOM, 0.5), -3, -14, 0.2)


@sound
def hero_thud():
    """Приземлился: камень, доспех, пыль."""
    m = Mix(0.8)
    m.add(sub(0.5, 140, 45, 0.32, 2.0, 0.03), 0, 1)
    m.add(rec('imp/qubodupImpact/qubodupImpactStone.flac', 1.05), 0, 0.7)
    m.add(rec('rpgpack/armor-light.wav', 1.1, sec=0.35), 0.015, 0.28)
    m.add(pan(rec('brk/bfh1_rock_falling_02.ogg', 1.1), 0.4), 0.12, 0.2)
    return finish(wet(m.x, CAVE, 0.25), -2, -12, 0.15)


def run():
    global rng
    os.makedirs(OUT, exist_ok=True)
    total = 0
    for name, make in SOUNDS.items():
        if ONLY and name not in ONLY:
            continue
        rng = np.random.default_rng(sum(map(ord, name)))
        x = np.clip(make(), -1, 1)
        p = os.path.join(OUT, name + '.ogg')
        with sf.SoundFile(p, 'w', SR, 2, format='OGG', subtype='VORBIS', compression_level=0.55) as f:
            for a in range(0, len(x), 4096):
                f.write(x[a:a + 4096])
        if WAV:
            os.makedirs(WAV, exist_ok=True)
            sf.write(os.path.join(WAV, name + '.wav'), x, SR, subtype='PCM_16')
        total += os.path.getsize(p)
        print('%-18s %5.2f с  пик %5.1f дБ  %4d КБ' % (name, len(x) / SR, 20 * np.log10(np.abs(x).max() + 1e-9), os.path.getsize(p) // 1024), flush=True)
    print('всего %d КБ' % (total // 1024))


if __name__ == '__main__':
    run()
