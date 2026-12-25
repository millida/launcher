"""Звуки «Крыльев»: ветер на высоте, фантомы, поводки, падение, вода, крылья. Инструменты — forge.py.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/wings.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import HALL, SR, Mix, N, bell, bp, chord, decay, drive, env, finish, harp, hp, lp, n_of, noise, notes, pan, rec, shimmer, sound, sub, whoosh, wet

F.SOUNDS.clear()


def screech(sec, a, b, seed):
    """Крик фантома: сухой, сверху вниз, с хрипом — птица и летучая мышь сразу."""
    n = n_of(sec)
    t = np.arange(n) / SR
    hz = a * (b / a) ** (t / sec) * (1 + 0.05 * np.sin(2 * np.pi * 31 * t))
    r = np.random.default_rng(seed)
    ph = np.cumsum(hz * (1 + 0.02 * np.interp(t, np.linspace(0, sec, 40), r.standard_normal(40)))) / SR
    x = sum(np.sin(2 * np.pi * h * ph) / h ** 0.9 for h in range(1, 9)) * (0.6 + 0.4 * np.sign(np.sin(2 * np.pi * 47 * t)))
    return bp(x, 500, 5200, 1) * env(n, [(0, 0), (0.03, 1), (sec * 0.5, 0.7), (sec, 0)])


@sound
def wng_sky():
    """Высота, 9 с по кругу: ровный ветер, порывы, далёкие перья хора."""
    s = 9.0
    n = n_of(s)
    t = np.arange(n) / SR
    f = np.fft.rfftfreq(n, 1 / SR)

    def band(mid, wide, seed):
        x = np.random.default_rng(seed).standard_normal((n, 2))
        y = np.fft.irfft(np.fft.rfft(x, axis=0) * np.exp(-(((np.log(np.maximum(f, 1)) - np.log(mid)) / wide) ** 2))[:, None], n, axis=0)
        return y / np.sqrt((y ** 2).mean())

    gust = (0.55 + 0.45 * np.sin(2 * np.pi * t / s * 2 + 0.6) * np.sin(2 * np.pi * t / s * 3))[:, None]
    out = band(140, 0.6, 1) * 0.4 + band(520, 0.7, 2) * 0.26 * gust + band(2400, 0.6, 3) * 0.05 * gust
    for hz, a in [(146.83, 0.5), (220.0, 0.34), (293.66, 0.24), (369.99, 0.14)]:
        hz = round(hz * s) / s
        out += pan(sum(np.sin(2 * np.pi * hz * h * t + h) / h ** 2.2 for h in range(1, 5)) * (0.7 + 0.3 * np.sin(2 * np.pi * t / s + hz)), np.sin(hz)) * a * 0.3
    return out / np.abs(out).max() * F.db(-9)


@sound
def wng_pass():
    """Пролёт под крылом: взмах, взмах, крик издалека."""
    m = Mix(2.6)
    for j, at in enumerate((0.05, 0.62, 1.2)):
        m.add(pan(whoosh(0.5, 90, 560, 0.42, 1, 401 + j), 0.4 - j * 0.4), at, 1.1 - j * 0.25)
        m.add(lp(rec('rpgpack/cloth-heavy.wav', 0.75, soft=True), 2600), at + 0.12, 0.5 - j * 0.12)
    m.add(pan(screech(0.7, 1900, 900, 405), -0.4), 0.55, 0.16)
    return finish(wet(m.x, HALL, 0.45), -4, -17, 0.5)


def snap(i):
    """Выстрел и поводок: тетива, хлыст, крик, сундук ухает вниз на ремнях."""
    m = Mix(2.8)
    m.add(harp(196, 0.25, 0.2), 0, 0.5)
    m.add(whoosh(0.09, 1500, 7000, 0.8, 1, 411 + i), 0, 0.7)
    d = 0.05
    m.add(hp(noise(0.008) * decay(n_of(0.008), 0.006)[:, None], 1800), d, 1.3)
    m.add(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + i), 1.35), d, 0.6)
    m.add(rec('rpgpack/swing%s.wav' % ['', '2', '3'][i], 1.1, soft=True), d, 0.6)
    m.add(rec('bang/bang_0%d.ogg' % (3 + i), 1.05 - i * 0.08), d, 0.55 + i * 0.15)
    m.add(sub(0.7, 190, 46 - i * 3, 0.45 + i * 0.12, 2.1, 0.035), d, 1.0 + i * 0.15)
    m.add(pan(screech(0.85, 2500 - i * 260, 760, 415 + i), [-0.6, 0.6, 0][i]), d + 0.06, 0.4)
    # Сундук повис на оставшихся: скрип ремня, две ноты вниз.
    for j in range(3):
        m.add(lp(rec('rpgpack/cloth.wav', 0.5 + j * 0.05, soft=True), 1800), 0.34 + j * 0.3, 0.3 / (1 + j))
    for j, k in enumerate([('A4', 'D5'), ('F#4', 'A4'), ('D4', 'F#4')][i]):
        m.add(pan(bell(N[k], 2.2, 1.0), j - 0.5), d + j * 0.014, 0.42)
    return finish(wet(drive(m.x, 1.3), HALL, 0.32), -0.8, [-11.5, -10.5, -9.5][i], 0.6)


for _i in range(3):
    F.SOUNDS['wng-hit-%d' % (_i + 1)] = (lambda i: lambda: snap(i))(_i)


@sound
def wng_fall():
    """Падение: миг пустоты, потом ветер растёт до рёва и обрывается за 80 мс до воды. 2,6 с."""
    s = 2.62
    n = n_of(s)
    t = np.arange(n) / SR
    stop = s - 0.08
    m = Mix(s)
    k = np.clip(t / stop, 0, 1)
    w = whoosh(stop, 140, 5200, 0.985, 1.3, 421)
    m.add(w, 0, 1.3)
    m.add(lp(noise(s), 180, 2) * (k ** 2.2)[:, None] * 5, 0, 0.9)
    # Сундук кувыркается: воздух бьёт в грани всё чаще.
    at, step = 0.5, 0.26
    while at < stop - 0.05:
        m.add(pan(whoosh(0.12, 300, 1500 + 1800 * at / s, 0.5, 1, int(at * 1000)), np.sin(at * 9)), at, 0.5 * (at / s) + 0.1)
        at += step
        step = max(0.07, step * 0.88)
    hz = 440 * 2 ** (-k * 1.6)
    m.add(F.stereo(np.sin(2 * np.pi * np.cumsum(hz) / SR) * k ** 1.6, 1), 0, 0.1)
    m.x *= env(n, [(0, 0), (0.12, 0.4), (stop - 0.012, 1), (stop, 0), (s, 0)])[:, None]
    return finish(m.x, -1.2, -11, 0.004)


@sound
def wng_boom():
    """Удар о воду: хлопок, стена брызг, глубина отвечает снизу, перья взлетают."""
    m = Mix(5)
    m.add(hp(noise(0.014) * decay(n_of(0.014), 0.009)[:, None], 1000, 2), 0, 1.2)
    for nm, r, g in [('bang/cannon_01.ogg', 0.56, 0.9), ('bang/bang_01.ogg', 0.7, 0.8), ('sfx1/splash_01.ogg', 0.5, 1.1), ('sfx1/splash_02.ogg', 0.62, 1.0), ('sfx1/slam_02.ogg', 0.6, 0.6)]:
        m.add(rec(nm, r), 0, g)
    m.add(sub(2.4, 200, 30, 1.5, 2.6, 0.05), 0, 1.6)
    # Брызги: шум уходит вверх и осыпается дождём.
    m.add(bp(noise(2.4), 900, 6500, 1) * env(n_of(2.4), [(0, 0), (0.05, 1), (0.5, 0.5), (1.3, 0.3), (2.4, 0)])[:, None], 0.01, 0.55)
    r = np.random.default_rng(431)
    for _ in range(90):
        hz, k = r.uniform(900, 3200), n_of(0.05)
        t = np.arange(k) / SR
        m.add(pan(np.sin(2 * np.pi * hz * t * (1 + 6 * t)) * decay(k, 0.04), r.uniform(-0.9, 0.9)), 0.5 + r.gamma(2.4, 0.3), r.uniform(0.03, 0.12))
    x = wet(drive(m.x, 1.7), HALL, 0.34)
    x *= env(len(x), [(0, 1), (0.28, 1), (0.6, 0.5), (1.6, 0.26), (len(x) / SR, 0)])[:, None]
    return finish(x, -0.2, -6, 0.9)


@sound
def wng_after():
    """Из брызг встают крылья из света: перья загораются снизу вверх."""
    s = 2.2
    m = Mix(s + 0.8)
    chord(m, 'D3 A3 D4', 0, s, choir_g=0.7, vowel='o', seed=441, swell=[(0, 0), (0.5, 0.3), (1.5, 1), (2.1, 0.3), (2.2, 0)])
    chord(m, 'F#4 A4 D5', 0.4, s - 0.4, choir_g=0.4, vowel='a', seed=443, swell=[(0, 0), (1.1, 1), (1.8, 0)])
    m.add(shimmer(1.7, notes('D5 F#5 A5 D6 F#6 A6 D7'), 90, 445), 0.1, 0.3)
    m.add(whoosh(1.3, 160, 1900, 0.85, 1, 447), 0.1, 0.4)
    return finish(wet(m.x, HALL, 0.5), -4, -17, 0.5, 0.02)


@sound
def wng_open():
    """Крылья раскрылись: один большой взмах, второй легче."""
    m = Mix(2.2)
    m.add(whoosh(0.42, 110, 1300, 0.7, 1.1, 451), 0, 1.5)
    m.add(rec('rpgpack/cloth-heavy.wav', 0.62, soft=True), 0.2, 1.0)
    m.add(rec('rpgpack/cloth.wav', 0.6, soft=True), 0.26, 0.5)
    m.add(sub(0.6, 130, 42, 0.42, 1.9, 0.04), 0.27, 1.1)
    m.add(whoosh(0.5, 90, 800, 0.5, 1, 453), 0.85, 0.7)
    m.add(shimmer(0.8, notes('D6 F#6 A6 D7'), 30, 455), 0.28, 0.28)
    return finish(wet(m.x, HALL, 0.32), -1.5, -12, 0.4)


if __name__ == '__main__':
    F.run()
