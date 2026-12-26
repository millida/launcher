"""Звуки «Осколков»: жеода поёт, удар — нота, гул стягивается назад, взрыв, остановленное время, сборка героя. Инструменты — forge.py.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/shards.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import CAVE, HALL, SR, Mix, N, bell, chord, choir, decay, drive, env, finish, hp, lp, n_of, noise, notes, pan, rec, shimmer, sound, sub, whoosh, wet

F.SOUNDS.clear()


def glass(hz, sec, seed, bright=1.0):
    """Кристалл поёт: поющая чаша — почти чистый тон, рядом его двойник, биение между ними, сверху тонкие призвуки."""
    r = np.random.default_rng(seed)
    n = n_of(sec)
    t = np.arange(n) / SR
    out = np.zeros((n, 2))
    for k, (m, a, d) in enumerate([(1, 1, 1), (2.006, 0.42, 0.7), (2.94, 0.24 * bright, 0.5), (4.18, 0.14 * bright, 0.34), (5.43, 0.08 * bright, 0.22)]):
        for s in (-1, 1):
            f = hz * m * (1 + s * 0.0011 * (k + 1))
            out += pan(np.sin(2 * np.pi * f * t + r.uniform(0, 6.28)) * decay(n, sec * d), s * (0.25 + 0.12 * k)) * a * 0.5
    out *= np.minimum(1, t / 0.004)[:, None]
    return out


def crush(i, size=1.0, sec=1.4):
    """Кристалл лопнул: щелчок, крошка, осыпь."""
    r = np.random.default_rng(800 + i)
    m = Mix(sec + 0.6)
    m.add(hp(noise(0.006) * decay(n_of(0.006), 0.004)[:, None], 2600), 0, 1.2)
    m.add(rec('brk/bfh1_glass_breaking_0%d.ogg' % (1 + i % 6), 0.86 / size ** 0.3), 0, 0.9)
    m.add(rec('brk/bfh1_rock_breaking_0%d.ogg' % (1 + i % 3), 1.1 / size ** 0.4), 0, 0.5 * size)
    for j in range(int(9 * size)):
        m.add(pan(rec('brk/bfh1_glass_falling_0%d.ogg' % (1 + j % 4), r.uniform(1.0, 1.7), sec=0.5), r.uniform(-0.8, 0.8)), 0.14 + r.gamma(2, 0.14), r.uniform(0.08, 0.24))
    return m.x


@sound
def shd_cave():
    """Жеода дышит, 9 с по кругу: четыре чаши входят и уходят, капли, воздух."""
    s = 9.0
    n = n_of(s)
    t = np.arange(n) / SR
    f = np.fft.rfftfreq(n, 1 / SR)

    def band(mid, wide, seed):
        x = np.random.default_rng(seed).standard_normal((n, 2))
        y = np.fft.irfft(np.fft.rfft(x, axis=0) * np.exp(-(((np.log(np.maximum(f, 1)) - np.log(mid)) / wide) ** 2))[:, None], n, axis=0)
        return y / np.sqrt((y ** 2).mean())

    out = band(130, 0.5, 1) * 0.2 + band(1900, 0.3, 2) * 0.02
    for j, (hz, a) in enumerate([(73.42, 0.7), (146.83, 0.6), (220.0, 0.42), (293.66, 0.34), (369.99, 0.22), (440.0, 0.2), (587.33, 0.12)]):
        hz = round(hz * s) / s
        w = 1 + j % 3
        slow = 0.5 + 0.5 * np.sin(2 * np.pi * t / s * w + j * 1.9)
        out += pan(np.sin(2 * np.pi * hz * t) + 0.3 * np.sin(2 * np.pi * round(hz * 2.006 * s) / s * t), np.sin(j * 2.1) * 0.7) * (a * 0.26 * slow)[:, None]
    r = np.random.default_rng(6)
    for _ in range(11):
        k = n_of(0.5)
        q = np.arange(k) / SR
        hz = r.choice(notes('A5 D6 F#6 A6'))
        x = wet(pan(np.sin(2 * np.pi * hz * q * (1 + 0.04 * np.exp(-q * 60))) * decay(k, 0.09), r.uniform(-0.8, 0.8)), CAVE, 0.7)
        idx = (n_of(r.uniform(0, s)) + np.arange(len(x))) % n
        for c in (0, 1):
            np.add.at(out, (idx, c), x[:, c] * r.uniform(0.05, 0.16))
    return out / np.abs(out).max() * F.db(-10)


@sound
def shd_pass():
    """Пролёт вдоль стены: кристаллы звенят один за другим, волна света приходит к сундуку. Старт на 0,2 с."""
    m = Mix(3.2)
    for j, k in enumerate('A5 F#5 D5 E5 A4 D5 F#5 D4'.split()):
        m.add(pan(glass(N[k], 1.6, 811 + j, 1.2), -0.9 + j * 0.24), 0.05 + j * 0.15, 0.26 + 0.03 * j)
    m.add(whoosh(1.3, 300, 2600, 0.7, 1, 812), 0.05, 0.4)
    m.add(sub(0.9, 110, 55, 0.5, 1.6, 0.05), 1.3, 0.6)
    m.add(rec('brk/bfh1_glass_hit_01.ogg', 0.8), 1.5, 0.35)
    return finish(wet(m.x, CAVE, 0.55), -3, -18, 0.7)


def note(i):
    """Удар — нота: глыба лопается, чаша поёт, эхо ноты бежит по стенам и возвращается."""
    m = Mix(3.8)
    m.add(crush(i, 1.0 + i * 0.35), 0, 1.0)
    m.add(rec('bang/bang_0%d.ogg' % (2 + i), 0.95 - i * 0.07), 0, 0.5 + i * 0.16)
    m.add(sub(0.8, 185, 42 - i * 3, 0.5 + i * 0.12, 2.2, 0.035), 0, 1.0 + i * 0.2)
    names = ['D4 D5', 'F#4 A4 F#5', 'A4 D5 A5 D6'][i].split()
    for j, k in enumerate(names):
        m.add(glass(N[k], 3.2, 821 + i * 5 + j, 1.3), 0.004 + j * 0.012, 0.62)
    # Волна по стенам: та же нота всё дальше и тише.
    for j in range(7):
        k = names[j % len(names)]
        m.add(pan(lp(glass(N[k] * (2 if j % 2 else 1), 1.0, 841 + i * 7 + j, 0.7), 5200 - j * 420), (j % 2 * 2 - 1) * 0.85), 0.16 + j * 0.09, 0.26 * 0.82 ** j)
    m.add(shimmer(0.8, [N[k] * 2 for k in names], 30 + i * 12, 851 + i), 0.1, 0.22)
    return finish(wet(drive(m.x, 1.25), CAVE, 0.42), -0.8, [-12, -11, -10][i], 0.9)


for _i in range(3):
    F.SOUNDS['shd-hit-%d' % (_i + 1)] = (lambda i: lambda: note(i))(_i)


@sound
def shd_hum():
    """Вся пещера гудит аккордом, волны бегут назад всё чаще; на 1,3 с свет уходит — один тонкий звон. 1,82 с."""
    s = 1.82
    n = n_of(s)
    t = np.arange(n) / SR
    m = Mix(s)
    for j, k in enumerate('D3 A3 D4 F#4 A4 D5'.split()):
        hz = N[k] * (1 + 0.06 * np.clip(t / 1.3, 0, 1) ** 2)
        ph = np.cumsum(hz) / SR
        x = sum(np.sin(2 * np.pi * h * ph) / h ** 1.5 for h in (1, 2, 3, 5)) * (0.7 + 0.3 * np.sin(2 * np.pi * np.cumsum(5 + 22 * t) / SR))
        m.add(pan(x * np.clip(t / 1.25, 0, 1) ** 1.5, np.sin(j * 1.7) * 0.7), 0, 0.2)
    at, step, j = 0.0, 0.3, 0
    while at < 1.24:
        m.add(pan(whoosh(max(0.07, step), 3400, 500, 0.75, 0.9, 861 + j), (j % 2 * 2 - 1) * 0.5), at, 0.35 + at * 0.6)
        m.add(glass(N[['D5', 'F#5', 'A5'][j % 3]], 0.5, 871 + j), at + step * 0.8, 0.2)
        at += step
        step, j = max(0.055, step * 0.8), j + 1
    m.add(lp(noise(1.3), 190, 2) * (np.linspace(0, 1, n_of(1.3)) ** 2)[:, None] * 5, 0, 0.55)
    m.x *= env(n, [(0, 0.5), (0.4, 0.8), (1.28, 1), (1.33, 0.02), (s, 0)])[:, None]
    m.add(F.stereo(np.sin(2 * np.pi * 1174.66 * t[:n_of(0.46)]) * np.linspace(0.1, 1, n_of(0.46)) ** 2), 1.33, 0.07)
    m.add(sub(0.16, 70, 46, 0.1, 1.5, 0.03), 1.42, 0.7)
    m.add(sub(0.16, 70, 46, 0.1, 1.5, 0.03), 1.55, 0.7)
    m.x[-n_of(0.006):] = 0
    return finish(drive(m.x, 1.2), -1.2, -12, 0.003)


@sound
def shd_boom():
    """Жеода взорвалась — и на 0,15 с время встало: звук тянется вниз, как плёнка под пальцем, и повисает."""
    m = Mix(1.4)
    m.add(hp(noise(0.012) * decay(n_of(0.012), 0.008)[:, None], 1000, 2), 0, 1.2)
    for nm, r, g in [('bang/cannon_02.ogg', 0.6, 1.0), ('bang/bang_01.ogg', 0.7, 0.8), ('sfx1/slam_02.ogg', 0.6, 0.6)]:
        m.add(rec(nm, r), 0, g)
    for j in range(5):
        m.add(pan(rec('brk/bfh1_glass_breaking_0%d.ogg' % (1 + j), 0.62 + j * 0.13), -0.8 + j * 0.4), j * 0.012, 0.8)
    m.add(sub(1.4, 200, 30, 1.1, 2.6, 0.05), 0, 1.6)
    x = drive(m.x, 1.7)
    # Плёнка: 0,15 с в полную скорость, потом почти стоп.
    out_n = n_of(1.6)
    speed = np.interp(np.arange(out_n) / SR, [0, 0.14, 0.3, 0.7, 1.6], [1, 1, 0.34, 0.1, 0.04])
    pos = np.cumsum(speed)
    i = np.clip(pos.astype(int), 0, len(x) - 2)
    f = (pos - i)[:, None]
    y = x[i] * (1 - f) + x[i + 1] * f
    y *= env(out_n, [(0, 1), (0.2, 1), (0.6, 0.5), (1.6, 0)])[:, None]
    return finish(wet(y, CAVE, 0.4), -0.2, -7, 0.9)


@sound
def shd_frozen():
    """Время стоит: редкие стеклянные искры, низкий воздух. С 1,2 с осколки трогаются и летят в одну точку — на 2,07 с."""
    s = 2.1
    n = n_of(s)
    t = np.arange(n) / SR
    m = Mix(s)
    r = np.random.default_rng(881)
    for j in range(26):
        k = r.choice('D6 E6 F#6 A6 D7 A5'.split())
        m.add(pan(glass(N[k] * r.uniform(0.998, 1.002), 0.8, 882 + j, 0.5), r.uniform(-0.95, 0.95)), r.uniform(0, 1.3), r.uniform(0.03, 0.12))
    m.add(F.stereo(np.sin(2 * np.pi * 55 * t) * env(n, [(0, 0), (0.3, 1), (1.6, 0.8), (s, 0)])), 0, 0.3)
    # Сборка: осыпь стекла, пущенная назад.
    back = Mix(0.95)
    for j in range(16):
        back.add(pan(rec('brk/bfh1_glass_falling_0%d.ogg' % (1 + j % 4), r.uniform(1.0, 1.6), sec=0.5), r.uniform(-0.9, 0.9)), r.gamma(1.6, 0.13), 0.4)
    m.add(back.x[::-1], s - 0.98, 0.8)
    m.add(whoosh(0.86, 260, 6400, 0.97, 1.1, 899), s - 0.89, 1.0)
    m.add(F.stereo(rec('metal/bing1.wav', 0.9)[:n_of(0.7)][::-1].mean(1)), s - 0.73, 0.25)
    m.x *= env(n, [(0, 1), (2.06, 1), (2.075, 0), (s, 0)])[:, None]
    return finish(m.x, -1.5, -15, 0.004)


@sound
def shd_born():
    """Собрался: стекло сомкнулось аккордом, удар, крылья раскрылись, крошка сыплется."""
    m = Mix(4.4)
    m.add(hp(noise(0.006) * decay(n_of(0.006), 0.004)[:, None], 2600), 0.03, 1.1)
    m.add(rec('brk/bfh1_glass_hit_02.ogg', 0.7), 0.03, 0.8)
    m.add(rec('bang/bang_03.ogg', 0.8), 0.03, 0.6)
    m.add(sub(1.2, 180, 36, 0.8, 2.3, 0.045), 0.03, 1.4)
    for j, k in enumerate('D4 A4 D5 F#5 A5 D6'.split()):
        m.add(glass(N[k], 4.0, 901 + j, 1.2), 0.03 + j * 0.01, 0.5)
    m.add(whoosh(0.4, 120, 1700, 0.55, 1.1, 911), 0.1, 1.0)
    m.add(rec('rpgpack/cloth-heavy.wav', 0.7, soft=True), 0.26, 0.6)
    m.add(shimmer(1.4, notes('D6 F#6 A6 D7'), 60, 912, up=False), 0.1, 0.26)
    return finish(wet(drive(m.x, 1.2), CAVE, 0.4), -0.8, -10.5, 1.0)


if __name__ == '__main__':
    F.run()
