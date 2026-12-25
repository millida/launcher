"""Звуки «Шапок»: сцена фокусника — тиканье и струны, веер карт, дробь, хлопок, занавес, шляпы. Инструменты — forge.py.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/hats.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import HALL, ROOM, SR, Mix, bell, bp, decay, drive, env, finish, harp, hp, lp, n_of, noise, notes, pan, rec, saws, shimmer, sub, timpani, wet, whoosh

F.SOUNDS.clear()
F.N.update({'F5': 698.46})
sound = F.sound


def ring(sec):
    n = n_of(sec)
    out = np.zeros((n, 2))

    def put(x, at, gain=1.0):
        x = F.stereo(x) * gain
        np.add.at(out, (n_of(at) + np.arange(len(x))) % n, x)

    return out, put


def flick(seed, hz=2600):
    """Одна карта: короткий шлепок бумаги."""
    n = n_of(0.028)
    x = np.random.default_rng(seed).standard_normal(n)
    return bp(x, hz * 0.55, hz * 1.7, 1) * decay(n, 0.018) * np.hanning(n) ** 0.3


def riffle(count, sec, seed, up=1.0):
    """Колода под пальцем: шлепки частят."""
    r = np.random.default_rng(seed)
    m = Mix(sec + 0.1)
    for j in range(count):
        k = j / count
        m.add(pan(flick(seed + j, 2000 + 1800 * k * up), np.sin(j * 0.6) * 0.8), sec * (1 - (1 - k) ** 1.4), 0.5 + 0.5 * r.uniform())
    return m.x


def pluck(hz, sec=0.5):
    """Щипок контрабаса."""
    n = n_of(sec)
    t = np.arange(n) / SR
    x = sum(np.sin(2 * np.pi * hz * h * t) * np.exp(-t * (5 + h * 3.5)) / h for h in range(1, 9))
    x[:n_of(0.006)] += lp(noise(0.006, 1), 1800, 2) * 0.5
    return x


@sound
def hat_bed():
    """Фокус начинается, 6,4 с по кругу: крадущийся бас, щётки, треугольник."""
    b = 0.4
    out, put = ring(16 * b)
    for i, nt in enumerate('D2 A2 D3 A2 F2 C3 F3 C3 Bb1 F2 Bb2 F2 A1 E3 A2 C3'.split()):
        if i % 2 == 0 or i in (7, 15):
            put(pluck(F.N[nt], 0.6), i * b, 0.7)
    r = np.random.default_rng(801)
    for i in range(16):
        n = n_of(0.12)
        put(hp(r.standard_normal((n, 2)), 4200, 2) * np.hanning(n)[:, None], (i + 0.06) * b, 0.07 if i % 2 else 0.04)
    for at, hz in ((2, 'D5'), (3, 'F5'), (6, 'A5'), (10, 'D5'), (11, 'C5'), (14, 'C#5')):
        put(pan(harp(F.N[hz], 0.9, 0.3), 0.5 if at % 2 else -0.5), at * b, 0.16)
    put(pan(bell(2349, 1.6, 1.0), 0.7), 7.5 * b, 0.06)
    return out / np.abs(out).max() * F.db(-9)


def trick(i):
    m = Mix(2.4)
    m.add(hp(noise(0.008) * decay(n_of(0.008), 0.006)[:, None], 1600), 0, 0.9)
    m.add(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + i), 0.85), 0, 1.0)
    m.add(rec('sfx1/slam_02.ogg', 1.0), 0, 0.3)
    m.add(sub(0.6, 165, 48, 0.4, 2.0, 0.03), 0, 1.0 + i * 0.1)
    m.add(riffle(26 + i * 12, 0.42 + i * 0.1, 810 + i * 60), 0.02, 0.62)
    m.add(whoosh(0.6, 700, 5200, 0.3, 0.9, 820 + i), 0.02, 0.5)
    for j, hz in enumerate(notes(['D4 F4 A4', 'F4 A4 C5', 'A4 C#5 E5 G4'][i])):
        m.add(pan(bell(hz, 2.0, 0.9), (j - 1) * 0.5), 0.004 + j * 0.022, 0.3)
    if i == 1:
        # Кролик: шмыгнул и пискнул.
        for at in (0.4, 0.5, 0.72):
            m.add(bp(noise(0.05), 1200, 3800, 1) * env(n_of(0.05), [(0, 0), (0.02, 1), (0.05, 0)])[:, None], at, 0.5)
        n = n_of(0.09)
        t = np.arange(n) / SR
        m.add(np.sin(2 * np.pi * np.cumsum(1500 + 900 * np.sin(np.pi * t / 0.09)) / SR) * np.hanning(n), 0.62, 0.16)
    return finish(wet(drive(m.x, 1.2), HALL, 0.22), -1.0, [-12, -11.2, -10.4][i], 0.5)


for _i in range(3):
    F.SOUNDS['hat-hit-%d' % (_i + 1)] = (lambda i: lambda: trick(i))(_i)


@sound
def hat_roll():
    """Барабанная дробь, вихрь карт, струны вверх. 1,62 с — и тишина."""
    s = 1.64
    stop = 1.62
    m = Mix(s)
    r = np.random.default_rng(831)
    at, j = 0.0, 0
    while at < stop - 0.02:
        k = at / stop
        n = n_of(0.05)
        hit = bp(r.standard_normal((n, 2)), 500, 5200, 1) * decay(n, 0.035)[:, None]
        m.add(hit, at, (0.25 + 0.75 * k) * (1 if j % 2 else 0.8))
        m.add(lp(noise(0.04, 1), 260, 2) * decay(n_of(0.04), 0.03), at, 0.4 * k)
        at += 0.043 - 0.012 * k
        j += 1
    m.add(riffle(70, stop - 0.1, 840), 0.05, 0.5)
    for i, hz in enumerate(notes('D3 F3 A3 C#4')):
        n = n_of(stop)
        x = saws(hz, stop, 5, 0.006, 0.006, 845 + i)
        m.add(x * (np.linspace(0, 1, n) ** 1.8 * (0.7 + 0.3 * np.sin(2 * np.pi * 13 * np.arange(n) / SR)))[:, None], 0, 0.2)
    m.add(whoosh(stop, 220, 7000, 0.985, 1.1, 849), 0, 0.7)
    m.x *= env(n_of(s), [(0, 1), (stop - 0.008, 1), (stop, 0), (s, 0)])[:, None]
    return finish(drive(m.x, 1.2), -1.5, -11.5, 0.004)


@sound
def hat_boom():
    """Хлопок — ящика нет: порох, дым, колода в зал, медь."""
    m = Mix(3.6)
    m.add(hp(noise(0.012) * decay(n_of(0.012), 0.008)[:, None], 1200, 2), 0, 1.2)
    for nm, q, g in [('bang/cannon_04.ogg', 0.95, 0.8), ('bang/bang_01.ogg', 0.95, 0.9), ('sfx1/shot_01.ogg', 0.8, 0.7)]:
        m.add(rec(nm, q), 0, g)
    m.add(sub(1.5, 210, 38, 0.95, 2.4, 0.04), 0, 1.4)
    m.add(riffle(110, 1.3, 860, -0.4), 0.03, 0.75)
    m.add(whoosh(1.5, 5200, 500, 0.08, 0.9, 865), 0.01, 0.8)
    for j, hz in enumerate(notes('D3 A3 D4 F#4 A4')):
        m.add(F.brass(hz, 1.3, [(0, 0), (0.03, 1), (0.3, 0.7), (1.3, 0)], 867 + j), 0, 0.26)
    m.add(timpani(73.4), 0, 0.7)
    m.add(shimmer(1.3, notes('D5 F#5 A5 D6 F#6'), 44, 869), 0.05, 0.26)
    x = wet(drive(m.x, 1.5), HALL, 0.28)
    x *= env(len(x), [(0, 1), (0.3, 1), (0.6, 0.6), (1.6, 0.34), (len(x) / SR, 0)])[:, None]
    return finish(x, -0.2, -6.5, 0.7)


@sound
def hat_open():
    """Занавес настежь: кольца по штанге, тяжёлая ткань; шляпы стучат по доскам."""
    m = Mix(2.4)
    m.add(whoosh(1.0, 220, 1800, 0.45, 0.8, 871), 0, 0.9)
    m.add(rec('rpgpack/cloth-heavy.wav', 0.7, soft=True), 0.05, 0.6)
    m.add(rec('rpgpack/cloth.wav', 0.6, soft=True), 0.3, 0.5)
    r = np.random.default_rng(873)
    for j in range(18):
        m.add(pan(bp(noise(0.03, 1), 3000, 7000, 1) * decay(n_of(0.03), 0.02), (-1) ** j * j / 18), 0.03 + j * 0.035, 0.22)
    for j in range(16):
        at = 0.69 + (j % 8) * 0.075
        x = lp(noise(0.07, 1), 700 + 900 * r.uniform(), 2) * decay(n_of(0.07), 0.05)
        m.add(pan(x, r.uniform(-0.9, 0.9)), at, 0.5)
        m.add(pan(x, r.uniform(-0.9, 0.9)), at + 0.46, 0.25)
    return finish(wet(m.x, HALL, 0.22), -3, -14, 0.4)


@sound
def hat_land():
    """Та-дам: приземлился, тарелка, дым."""
    m = Mix(2.4)
    m.add(sub(0.5, 135, 43, 0.34, 2.0, 0.035), 0, 1.1)
    m.add(rec('imp/qubodupImpact/qubodupImpactStone.flac', 0.85), 0, 0.35)
    m.add(hp(noise(1.6), 3600, 2) * decay(n_of(1.6), 1.1)[:, None], 0, 0.3)
    m.add(riffle(20, 0.4, 880), 0.1, 0.3)
    m.add(shimmer(0.9, notes('D6 F#6 A6 D7'), 28, 885), 0.04, 0.24)
    return finish(wet(m.x, HALL, 0.25), -2, -12.5, 0.4)


if __name__ == '__main__':
    F.run()
