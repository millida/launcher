"""Звуки идеи «Визер»: ветер в рёбрах, черепа, Иссушитель, волна, молния. Инструменты — forge.py.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/wither.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import CAVE, HALL, SR, Mix, N, bell, bp, chord, decay, drive, env, finish, growl, hp, lp, n_of, noise, notes, pan, rate, rec, shimmer, sound, sub, sweep_lp, tape, thunder, whoosh, wet

F.SOUNDS.clear()


@sound
def wit_wind():
    """Ветер воет в рёбрах великана, 9 с по кругу: каждое ребро — своя труба; внизу гул, рядом потрескивает огонь."""
    s = 9.0
    n = n_of(s)
    t = np.arange(n) / SR
    f = np.fft.rfftfreq(n, 1 / SR)

    def band(mid, wide, seed):
        x = np.random.default_rng(seed).standard_normal((n, 2))
        g = np.exp(-(((np.log(np.maximum(f, 1)) - np.log(mid)) / wide) ** 2))
        y = np.fft.irfft(np.fft.rfft(x, axis=0) * g[:, None], n, axis=0)
        return y / np.sqrt((y ** 2).mean())

    out = band(75, 0.5, 1) * 0.5 + band(420, 0.7, 2) * 0.12
    for i, (hz, turns, ph) in enumerate([(293.7, 1, 0.0), (349.2, 2, 1.7), (440.0, 1, 3.4), (587.3, 2, 4.4), (698.5, 3, 0.6)]):
        gust = np.clip(np.sin(2 * np.pi * turns * t / s + ph), 0, 1) ** 1.8
        out += np.stack([band(hz, 0.035, 10 + i)[:, 0] * gust * (0.6 + 0.4 * np.sin(i)), band(hz, 0.035, 10 + i)[:, 1] * gust * (0.6 - 0.4 * np.sin(i))], 1) * [0.34, 0.26, 0.24, 0.16, 0.1][i]
    r = np.random.default_rng(7)
    for _ in range(90):
        a, m = r.integers(0, n - 900), r.integers(60, 700)
        out[a:a + m] += hp(pan(r.standard_normal(m) * decay(m, m / SR), r.uniform(-1, 1)), 1800, 2) * r.uniform(0.1, 0.5)
    return out / np.abs(out).max() * F.db(-7)


@sound
def wit_choir():
    """Долина узнала игрока: низкий хор и шёпот теней."""
    s = 5.2
    m = Mix(s)
    up = [(0, 0), (1.6, 0.8), (3.4, 1), (5.2, 0)]
    chord(m, 'D2 A2 D3', 0, s, choir_g=0.9, vowel='o', seed=201, swell=up)
    chord(m, 'Eb3 A3', 1.0, s - 1, choir_g=0.35, vowel='o', seed=203, swell=[(0, 0), (1.8, 1), (4.2, 0)])
    for i, (nm, at) in enumerate([('rpgpack/shade3.wav', 0.5), ('rpgpack/shade7.wav', 1.5), ('rpgpack/shade12.wav', 2.5)]):
        m.add(pan(rec(nm, 0.62, soft=True), [-0.8, 0.8, 0][i]), at, 0.2)
    return finish(wet(m.x, HALL, 0.6), -5, -18, 0.8, 0.05)


def skull(i):
    """Череп падает 0,16 с и садится: гром, камень, кость; третий — самый тяжёлый."""
    m = Mix(3.4)
    d = 0.16
    k = [0.85, 1.0, 1.25][i]
    m.add(whoosh(d + 0.02, 400, 4200, 0.92, 1.1, 210 + i), 0, 0.8)
    m.add(F.stereo(rec('rpgpack/shade%d.wav' % [2, 9, 14][i], 1.5, soft=True)[: n_of(d)], 1), 0, 0.35)
    m.add(hp(noise(0.012) * decay(n_of(0.012), 0.008)[:, None], 1400), d, 1.2)
    m.add(thunder(2.4, 0.8 + i * 0.4, 215 + i), d, 0.75 * k)
    m.add(rec('bang/cannon_0%d.ogg' % [4, 2, 1][i], 0.8 - i * 0.08), d, 0.9 * k)
    m.add(rec('imp/qubodupImpact/qubodupImpactStone.flac', 0.72 - i * 0.05), d, 0.9)
    m.add(rec('brk/bfh1_wood_breaking_0%d.ogg' % (1 + i), 0.62), d + 0.004, 0.55)
    m.add(sub(1.2, 200, 36 - i * 2, 0.8 + i * 0.2, 2.3, 0.035), d, 1.2 * k)
    # Нота удара: ре, фа, си-бемоль — лестница к тритону в рёве.
    note = ['D', 'F', 'Bb'][i]
    chord(m, f'{note}2 {note}3', d, 2.0, choir_g=0.7 * k, brass_g=0.7 * k, vowel='a', seed=220 + i, swell=[(0, 0), (0.03, 1), (0.5, 0.5), (2.0, 0)])
    m.add(bell(N[note + '3'], 2.2, 0.8), d, 0.4)
    # Кость трясётся, песок сыплется.
    for j in range(6):
        m.add(pan(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + j % 3), 1.5 + j * 0.1), (-1) ** j * 0.5), d + 0.12 + j * 0.05 * (1 + j * 0.2), 0.2 / (1 + j * 0.3))
    m.add(rec('brk/bfh1_rock_falling_0%d.ogg' % (2 + i), 0.8), d + 0.1, 0.3)
    # Удар короткий, хвост тихий: иначе следующему черепу не во что бить.
    x = wet(drive(m.x, 1.5), HALL, 0.26)
    x *= env(len(x), [(0, 1), (d + 0.2, 1), (d + 0.5, 0.42), (d + 1.0, 0.2), (3.0, 0.1)])[:, None]
    return finish(x, -0.4, [-9.6, -8.6, -7.4][i], 0.7)


for _i in range(3):
    F.SOUNDS['wit-skull-%d' % (_i + 1)] = (lambda i: lambda: skull(i))(_i)


@sound
def wit_birth():
    """Песок осыпается, позвонки встают на место — щелчок за щелчком, под ними поднимается гул. 2,2 с."""
    s = 2.3
    m = Mix(s)
    r = np.random.default_rng(231)
    for k in range(16):
        m.add(pan(rec('brk/bfh1_rock_falling_0%d.ogg' % (1 + k % 9), r.uniform(0.5, 0.9)), r.uniform(-0.8, 0.8)), r.uniform(0, 1.1), r.uniform(0.2, 0.45))
    for k in range(9):
        m.add(pan(rec('brk/bfh1_wood_breaking_0%d.ogg' % (1 + k % 4), 0.9 + k * 0.06, sec=0.25), (-1) ** k * 0.4), 0.15 + k * 0.11, 0.42)
        m.add(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + k % 3), 0.8 + k * 0.05), 0.15 + k * 0.11, 0.5)
    up = [(0, 0.1), (1.8, 1), (2.25, 0.5), (2.3, 0)]
    m.add(lp(noise(s), 110, 2) * env(n_of(s), up)[:, None] * 5, 0, 0.9)
    chord(m, 'D2 A2 Bb2 D3', 0.1, s - 0.1, choir_g=0.6, brass_g=0.5, vowel='o', seed=235, swell=up)
    return finish(wet(m.x, CAVE, 0.3, tail=False), -2, -13, 0.06)


@sound
def wit_roar():
    """Три головы кричат разом: сухой костяной вой, каждая на своей ноте, вразнобой."""
    m = Mix(3.2)
    for j, (a, b, rough, at, p) in enumerate([(146, 92, 37, 0.0, 0.0), (220, 131, 49, 0.07, -0.7), (311, 175, 61, 0.13, 0.7)]):
        e = env(n_of(1.5), [(0, 0), (0.05, 1), (0.7, 0.9), (1.15, 0.6), (1.5, 0)])
        m.add(pan(growl(1.5, a, b, rough, 240 + j) * e, p), at, [0.85, 0.55, 0.45][j])
    for nm, r, g, p in [('rpg/creature_roar_01.ogg', 0.66, 0.9, 0), ('rpgpack/shade5.wav', 0.5, 0.7, -0.7), ('rpgpack/shade11.wav', 0.56, 0.7, 0.7), ('rpg/creature_monster_04.ogg', 0.6, 0.6, 0), ('rpgpack/giant4.wav', 0.5, 0.5, 0)]:
        m.add(pan(rec(nm, r, soft=True), p), 0.02, g)
    m.add(bp(noise(1.5), 1400, 7000, 1) * env(n_of(1.5), [(0, 0), (0.06, 0.7), (0.8, 0.5), (1.5, 0)])[:, None], 0.02, 0.4)
    m.add(sub(1.5, 84, 38, 1.2, 1.7, 0.4), 0, 0.8)
    return finish(wet(drive(m.x, 1.9), HALL, 0.42), -0.6, -8.8, 0.7)


@sound
def wit_charge():
    """Моргает всё чаще: удары сердца сжимаются в дробь, воздух втягивает, за 80 мс до взрыва — ничего. 1,7 с, играет с конца."""
    s = 1.7
    n = n_of(s)
    t = np.arange(n) / SR
    stop = s - 0.08
    m = Mix(s)
    at, step = 0.0, 0.34
    while at < stop - 0.03:
        k = at / stop
        m.add(sub(0.16, 150 + 160 * k, 58 + 60 * k, 0.12, 2.0, 0.02), at, 0.55 + 0.6 * k)
        m.add(rec('sfx1/metal_08.ogg', 1.1 + k, sec=0.12), at, 0.12 + 0.3 * k)
        at += step
        step = max(0.028, step * 0.84)
    m.add(whoosh(stop, 160, 8000, 0.985, 1.2, 251), 0, 1.1)
    hz = 73.42 * 2 ** ((t / stop) ** 1.6 * 3)
    x = sum(np.sin(2 * np.pi * np.cumsum(hz * d) / SR + d * 3) / (1 + 0.4 * j) for j, d in enumerate((1, 1.006, 1.414, 2.01, 2.83, 3.02)))
    m.add(F.stereo(x * np.clip(t / stop, 0, 1) ** 2.4, 1), 0, 0.2)
    boom = rec('bang/cannon_01.ogg', 0.6, sec=1.4)[::-1]
    m.add(hp(boom, 200, 2), stop - len(boom) / SR, 0.6)
    m.x *= env(n, [(0, 0.5), (stop - 0.012, 1), (stop, 0), (s, 0)])[:, None]
    return finish(drive(m.x, 1.3), -1.2, -11, 0.004)


@sound
def wit_boom():
    """Волна сносит долину. Щелчок стоп-кадра, потом сам взрыв; время вязнет — звук уходит под воду и выныривает раскатом."""
    s = 6.0
    m = Mix(s)
    lag = 0.1
    # Кадр тушью: сухой разряд без хвоста, и на нём — вся тишина мира.
    m.add(hp(noise(0.02) * decay(n_of(0.02), 0.012)[:, None], 900, 2), 0, 1.3)
    m.add(rec('bang/shot_02.ogg', 1.0, sec=0.09), 0, 0.9)
    b = Mix(s)
    for nm, r, g in [('bang/cannon_01.ogg', 0.46, 1.1), ('bang/cannon_04.ogg', 0.62, 1.0), ('bang/bang_01.ogg', 0.6, 0.9), ('bang/bang_07.ogg', 0.7, 0.6), ('sfx1/slam_02.ogg', 0.5, 0.8), ('sfx1/explosion.ogg', 0.55, 0.9), ('brk/bfh1_wood_breaking_03.ogg', 0.6, 0.6)]:
        b.add(rec(nm, r), 0, g)
    b.add(rec('chunky/a.mp3', 0.75, sec=4), 0, 1.1)
    b.add(sub(3.0, 240, 27, 2.0, 3.0, 0.05), 0, 1.8)
    b.add(thunder(3.4, 1.8, 261), 0, 0.7)
    x = wet(drive(b.x, 2.2), HALL, 0.35)
    k = env(len(x), [(0, 1), (0.28, 1), (0.5, 0.42), (1.2, 0.24), (1.75, 0.12), (len(x) / SR, 0)])[:, None]
    deep = lp(x, 260, 2) * 1.5
    x = x * k + deep * env(len(x), [(0, 0), (0.4, 0.5), (1.6, 0.25), (3, 0)])[:, None]
    m.x += np.pad(x, ((n_of(lag), max(0, len(m.x) - len(x) - n_of(lag))), (0, 0)))[: len(m.x)]
    # Кости и камни вязнут вместе с картинкой.
    rock = Mix(1.7)
    r = np.random.default_rng(265)
    for j in range(30):
        nm = ['brk/bfh1_wood_breaking_0%d.ogg' % (1 + j % 4), 'brk/bfh1_rock_falling_0%d.ogg' % (1 + j % 9), 'brk/bfh1_rock_breaking_0%d.ogg' % (1 + j % 3)][j % 3]
        rock.add(pan(rec(nm, r.uniform(0.42, 0.8)), r.uniform(-0.95, 0.95)), r.uniform(0, 1) ** 1.5, r.uniform(0.25, 0.6))
    m.add(wet(sweep_lp(tape(rock.x, 1.2, 0.3), 9000, 700, 0.7), HALL, 0.3), lag + 0.08, 0.9)
    m.add(wet(whoosh(1.1, 1800, 120, 0.2, 1.1, 267), HALL, 0.3), lag, 0.9)
    m.add(wet(lp(rec('sfx1/gong_02.ogg', 0.34), 1500), HALL, 0.5), lag, 0.7)
    return finish(m.x, -0.1, -5.0, 0.9)


@sound
def wit_after():
    """Тучи сдуло: звон в ушах, звёзды, одна чистая нота растёт к молнии."""
    s = 1.9
    n = n_of(s)
    t = np.arange(n) / SR
    m = Mix(s + 0.8)
    m.add(F.stereo(np.sin(2 * np.pi * 3520 * t) * env(n, [(0, 0), (0.05, 0.5), (0.9, 0.12), (1.6, 0)]), 1), 0, 0.12)
    chord(m, 'D3 A3', 0, s, choir_g=0.7, vowel='o', seed=271, swell=[(0, 0), (0.6, 0.3), (1.5, 1), (1.85, 0.1), (1.9, 0)])
    m.add(shimmer(1.4, notes('A5 D6 E6 A6'), 26, 273), 0.25, 0.12)
    m.add(pan(rec('rpgpack/shade3.wav', 0.5, soft=True), -0.5), 0.2, 0.12)
    return finish(wet(m.x, HALL, 0.5), -5, -19, 0.4, 0.02)


@sound
def wit_bolt():
    """Молния зажигает крылья: треск, удар, разряд бежит по кромке."""
    m = Mix(3)
    m.add(thunder(2.6, 1.5, 281), 0, 1.0)
    m.add(rec('bang/shot_02.ogg', 0.8), 0, 0.8)
    m.add(rec('bang/cannon_04.ogg', 0.85), 0.004, 0.7)
    m.add(sub(1.1, 210, 40, 0.8, 2.2, 0.035), 0, 1.0)
    m.add(rec('sfx2/sfx100v2_metal_hit_01.ogg', 0.9), 0, 0.35)
    m.add(whoosh(0.4, 200, 1600, 0.5, 1, 283), 0.05, 0.8)
    m.add(rec('rpgpack/cloth-heavy.wav', 0.7, soft=True), 0.08, 0.5)
    r = np.random.default_rng(285)
    at = 0.08
    while at < 0.9:
        k = n_of(r.uniform(0.004, 0.02))
        m.add(pan(hp(r.standard_normal(k) * decay(k, 0.02), 2200, 2), r.uniform(-0.9, 0.9)), at, 0.5 * (1 - at))
        at += r.exponential(0.035)
    m.add(shimmer(0.8, notes('D6 A6 D7'), 22, 287), 0.1, 0.18)
    x = wet(drive(m.x, 1.5), HALL, 0.26)
    x *= env(len(x), [(0, 1), (0.22, 1), (0.55, 0.4), (1.2, 0.18), (3.0, 0.08)])[:, None]
    return finish(x, -0.4, -7.4, 0.6)


if __name__ == '__main__':
    F.run()
