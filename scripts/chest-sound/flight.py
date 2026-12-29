"""Звуки «Крыльев» сценами: край, курица, прыжок, падение, тишина, хлопок крыльев, пролёт, посадка. Инструменты — forge.py.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/flight.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import HALL, SR, Mix, bp, chord, decay, drive, env, finish, hp, lp, n_of, noise, notes, pan, rec, shimmer, sound, sub, whoosh, wet

F.SOUNDS.clear()


def cluck(sec, a, b, c, rough=0.3, seed=0):
    """Одно «ко»: короткий горловой слог, высота идёт вверх и падает."""
    n = n_of(sec)
    t = np.arange(n) / SR
    hz = np.interp(t, [0, sec * 0.35, sec], [a, b, c]) * (1 + 0.012 * np.random.default_rng(seed).standard_normal(n).cumsum() / 60)
    ph = np.cumsum(hz) / SR
    x = sum(np.sin(2 * np.pi * h * ph + h) / h ** 0.75 for h in range(1, 12)) * (1 - rough + rough * np.sign(np.sin(2 * np.pi * 62 * t)))
    return (bp(x, 700, 1500, 1) + bp(x, 2100, 3300, 1) * 0.55) * env(n, [(0, 0), (0.008, 1), (sec * 0.6, 0.7), (sec, 0)])


@sound
def flt_hen():
    """Курица идёт мимо: ко, ко-ко… и вопросительное «ко-о?»."""
    m = Mix(1.9)
    for i, (at, g) in enumerate([(0.0, 0.7), (0.34, 0.5), (0.47, 0.6), (0.86, 0.8)]):
        m.add(pan(cluck(0.09, 420, 560, 380, 0.35, i), -0.4 + i * 0.12), at, g)
    m.add(pan(cluck(0.24, 400, 520, 900, 0.2, 9), -0.05), 1.2, 0.9)
    for i in range(6):   # лапы по траве
        m.add(pan(bp(noise(0.03) * decay(n_of(0.03), 0.02)[:, None], 1400, 6000, 1), -0.4 + i * 0.07), 0.02 + i * 0.147, 0.16)
    return finish(wet(m.x, HALL, 0.12), -5, -18, 0.3)


def flutter(sec, hz, seed):
    """Суетливые крылья: короткие хлопки воздуха, каждый чуть иной."""
    m = Mix(sec + 0.2)
    r = np.random.default_rng(seed)
    at = 0.0
    while at < sec:
        m.add(pan(whoosh(0.085, 260, 1500 + r.uniform(0, 700), 0.45, 1, int(at * 999) + seed), r.uniform(-0.2, 0.2)), at, r.uniform(0.7, 1))
        at += 1 / hz * r.uniform(0.92, 1.08)
    return m.x


@sound
def flt_hen_go():
    """Прыгнула: возмущённое кудахтанье, частые крылья уходят в сторону."""
    m = Mix(2.0)
    m.add(cluck(0.3, 520, 1050, 640, 0.45, 3), 0, 1.0)
    m.add(cluck(0.12, 480, 760, 430, 0.4, 4), 0.42, 0.55)
    m.add(cluck(0.12, 470, 720, 420, 0.4, 5), 0.6, 0.42)
    f = flutter(1.5, 14, 21)
    k = np.linspace(0, 1, len(f))[:, None]
    m.add(np.concatenate([f[:, :1] * (1 - k * 0.2), f[:, 1:] * (1 - k * 0.8)], 1), 0.04, 0.95)
    return finish(wet(m.x, HALL, 0.16), -3, -15, 0.4)


@sound
def flt_edge():
    """Заглянул вниз: сердце два раза, камешки сорвались, ветер снизу."""
    m = Mix(2.4)
    for at, g in ((0.05, 0.8), (0.21, 0.5), (0.72, 0.9), (0.88, 0.55)):
        m.add(sub(0.22, 74, 44, 0.16, 1.5, 0.03), at, g)
    m.add(whoosh(1.2, 90, 520, 0.6, 1, 31), 0.1, 0.5)
    r = np.random.default_rng(33)
    for i in range(9):
        m.add(pan(lp(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + i % 3), 1.9 + r.uniform(0, 0.8)), 3400), r.uniform(-0.1, 0.4)), 1.1 + i * 0.045 + r.uniform(0, 0.05), 0.2 * (1 - i / 11))
    return finish(wet(m.x, HALL, 0.22), -5, -19, 0.5)


@sound
def flt_jump():
    """Замах и толчок: ткань, выдох воздуха, камера ушла вверх."""
    m = Mix(1.1)
    m.add(rec('rpgpack/cloth.wav', 0.8, soft=True), 0, 0.6)
    m.add(whoosh(0.5, 160, 2600, 0.62, 1.1, 41), 0.2, 1.2)
    m.add(sub(0.3, 120, 50, 0.2, 1.6, 0.03), 0.28, 0.7)
    m.add(rec('rpgpack/cloth-heavy.wav', 0.9, soft=True), 0.3, 0.7)
    return finish(m.x, -2.5, -14, 0.25)


@sound
def flt_fall():
    """Свободное падение, петля 2,2 с: ровный рёв, рукава хлопают. Конец сходится с началом: под удары она идёт по кругу."""
    s = 2.2
    n = n_of(s)
    t = np.arange(n) / SR
    f = np.fft.rfftfreq(n, 1 / SR)

    def band(mid, wide, seed):
        x = np.random.default_rng(seed).standard_normal((n, 2))
        y = np.fft.irfft(np.fft.rfft(x, axis=0) * np.exp(-(((np.log(np.maximum(f, 1)) - np.log(mid)) / wide) ** 2))[:, None], n, axis=0)
        return y / np.sqrt((y ** 2).mean())

    out = band(210, 0.8, 1) * 0.62 + band(1300, 0.7, 2) * 0.2 * (0.7 + 0.3 * np.sin(2 * np.pi * t * 5 / s))[:, None] + band(4200, 0.5, 3) * 0.05
    r = np.random.default_rng(51)
    for i in range(34):
        x = pan(bp(noise(0.05) * decay(n_of(0.05), 0.03)[:, None], 300, 1900, 1), r.uniform(-0.8, 0.8)) * r.uniform(0.5, 1.1)
        at = int((i / 34 * s + r.uniform(0, 0.02)) * SR)
        out[(at + np.arange(len(x))) % n] += x * 0.8
    return out / np.abs(out).max() * F.db(-4)


@sound
def flt_lid():
    """Сорвало крышку, 0,77 с: защёлка, петли, свет растёт — и обрыв в тишину."""
    s = 0.77
    n = n_of(s)
    m = Mix(s)
    m.add(rec('brk/bfh1_wood_hit_02.ogg', 0.8), 0.08, 1.0)
    m.add(sub(0.3, 180, 60, 0.18, 1.8, 0.02), 0.08, 0.8)
    m.add(hp(rec('brk/bfh1_wood_hit_01.ogg', 1.6), 900), 0.2, 0.4)
    chord(m, 'D4 A4 D5', 0.12, 0.65, choir_g=0.7, vowel='a', seed=53, swell=[(0, 0), (0.62, 1), (0.65, 0)])
    m.add(shimmer(0.6, notes('D5 A5 D6 F#6'), 60, 55), 0.12, 0.5)
    m.add(whoosh(0.62, 200, 6500, 0.98, 1.2, 57), 0.14, 1.0)
    m.x[:n] *= env(n, [(0, 1), (s - 0.006, 1), (s, 0)])[:, None]
    return finish(m.x[:n], -1.5, -12, 0.004)


@sound
def flt_clap():
    """Главный удар: два крыла расправились за три кадра. Хлопок, низ, воздух во все стороны."""
    m = Mix(3.4)
    m.add(hp(noise(0.012) * decay(n_of(0.012), 0.008)[:, None], 900, 2), 0, 1.3)
    for nm, k, g in [('bang/cannon_01.ogg', 0.62, 1.0), ('bang/bang_01.ogg', 0.8, 0.8), ('sfx1/slam_02.ogg', 0.62, 0.8), ('rpgpack/cloth-heavy.wav', 0.55, 1.4), ('rpgpack/cloth-heavy.wav', 0.8, 0.9)]:
        m.add(rec(nm, k, soft=nm.startswith('rpg')), 0, g)
    m.add(sub(1.8, 170, 30, 1.2, 2.4, 0.05), 0, 1.7)
    m.add(whoosh(0.9, 3800, 180, 0.08, 1.1, 61), 0.01, 1.5)
    chord(m, 'D3 A3 D4 F#4 A4 D5', 0.02, 2.4, choir_g=0.55, brass_g=0.35, vowel='a', seed=63, swell=[(0, 0), (0.06, 1), (0.9, 0.55), (2.4, 0)])
    m.add(shimmer(1.8, notes('D6 F#6 A6 D7'), 70, 65), 0.06, 0.4)
    return finish(wet(drive(m.x, 1.6), HALL, 0.34), -0.2, -7.5, 0.8)


@sound
def flt_past():
    """Мимо камеры: свист растёт, бочка, хвост уходит вниз."""
    m = Mix(1.4)
    m.add(whoosh(0.9, 140, 3600, 0.72, 1.2, 71), 0, 1.4)
    m.add(bp(noise(0.6), 300, 1200, 1) * env(n_of(0.6), [(0, 0), (0.42, 1), (0.6, 0)])[:, None], 0.1, 0.8)
    m.add(rec('rpgpack/cloth-heavy.wav', 0.7, soft=True), 0.48, 0.9)
    m.add(sub(0.5, 150, 40, 0.3, 1.8, 0.04), 0.56, 0.8)
    return finish(wet(m.x, HALL, 0.18), -1.5, -12, 0.4)


@sound
def flt_beat():
    """Один взмах больших крыльев."""
    m = Mix(0.9)
    m.add(whoosh(0.36, 90, 760, 0.55, 1, 81), 0, 1.3)
    m.add(rec('rpgpack/cloth-heavy.wav', 0.6, soft=True), 0.12, 0.6)
    return finish(m.x, -4, -16, 0.2)


@sound
def flt_down():
    """Посадка: подошвы, трава, крылья догоняют и складываются."""
    m = Mix(1.8)
    m.add(sub(0.5, 130, 38, 0.34, 2.0, 0.035), 0, 1.4)
    m.add(rec('sfx1/slam_02.ogg', 0.8), 0, 0.7)
    m.add(bp(noise(0.35) * decay(n_of(0.35), 0.16)[:, None], 900, 5200, 1), 0, 0.9)
    m.add(whoosh(0.5, 1200, 120, 0.15, 1, 91), 0.02, 0.9)
    m.add(rec('rpgpack/cloth-heavy.wav', 0.7, soft=True), 0.16, 0.8)
    m.add(rec('rpgpack/cloth.wav', 0.7, soft=True), 0.42, 0.4)
    return finish(wet(m.x, HALL, 0.2), -1.5, -12.5, 0.4)


@sound
def flt_box():
    """Сундук догнал: дерево, отскок, ещё отскок, крышка дребезжит."""
    m = Mix(1.5)
    for at, g, k in ((0, 1.0, 0.62), (0.24, 0.5, 0.74), (0.36, 0.26, 0.86)):
        m.add(rec('brk/bfh1_wood_hit_02.ogg', k), at, g)
        m.add(sub(0.24, 150 * k + 40, 52, 0.15, 1.8, 0.02), at, g * 0.9)
    for i in range(5):
        m.add(hp(rec('brk/bfh1_wood_hit_01.ogg', 1.7 + i * 0.05), 1200), 0.05 + i * 0.05, 0.2 / (1 + i * 0.5))
    return finish(wet(m.x, HALL, 0.18), -2, -14, 0.35)


@sound
def flt_hen_sit():
    """Села на голову: последний хлопок, довольное «ко»."""
    m = Mix(1.2)
    m.add(flutter(0.26, 15, 95), 0, 0.7)
    m.add(cluck(0.1, 430, 600, 400, 0.3, 96), 0.42, 0.9)
    m.add(cluck(0.16, 410, 640, 360, 0.25, 97), 0.56, 1.0)
    return finish(wet(m.x, HALL, 0.12), -4, -16, 0.3)


if __name__ == '__main__':
    F.run()
