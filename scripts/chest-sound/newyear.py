"""Звуки «Новогоднего»: деревня ночью, бубенцы, гирлянда по нотам, голем, ракета, салют. Инструменты — forge.py.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/newyear.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import CAVE, HALL, SR, Mix, bell, bp, chord, decay, drive, env, finish, growl, hp, lp, n_of, noise, notes, pan, rec, shimmer, sound, sub, thunder, whoosh, wet

F.SOUNDS.clear()


def jingle(sec, rate_hz, seed, loud=1.0):
    """Бубенцы: горсть латунных шариков, каждый со своим тоном, встряхнули в долю."""
    r = np.random.default_rng(seed)
    m = Mix(sec + 0.4)
    at = 0.0
    while at < sec:
        for _ in range(7):
            hz, n = r.uniform(3200, 7600), n_of(0.16)
            t = np.arange(n) / SR
            x = (np.sin(2 * np.pi * hz * t) + 0.6 * np.sin(2 * np.pi * hz * 1.47 * t) + 0.3 * r.standard_normal(n)) * decay(n, r.uniform(0.05, 0.14))
            m.add(pan(x, r.uniform(-0.7, 0.7)), at + r.uniform(0, 0.03), 0.09 * loud * r.uniform(0.5, 1))
        at += 1 / rate_hz
    return m.x


@sound
def ny_night():
    """Ночь в деревне, 9 с по кругу: мягкий ветер, снег шуршит, где-то музыкальная шкатулка."""
    s = 9.0
    n = n_of(s)
    t = np.arange(n) / SR
    f = np.fft.rfftfreq(n, 1 / SR)

    def band(mid, wide, seed):
        x = np.random.default_rng(seed).standard_normal((n, 2))
        y = np.fft.irfft(np.fft.rfft(x, axis=0) * np.exp(-(((np.log(np.maximum(f, 1)) - np.log(mid)) / wide) ** 2))[:, None], n, axis=0)
        return y / np.sqrt((y ** 2).mean())

    slow = (0.6 + 0.4 * np.sin(2 * np.pi * t / s * 2))[:, None]
    m = Mix(s)
    m.x += band(180, 0.7, 1) * 0.30 * slow + band(900, 0.6, 2) * 0.05 * (1.3 - slow) + band(6500, 0.4, 3) * 0.03
    # Восемь нот по кругу: хвост последней уходит в начало, шва нет.
    for i, k in enumerate(notes('D5 A5 F#5 E5 A4 D5 E5 F#5')):
        x = bell(k, 2.4, 0.7, 0.4) * 0.16
        a = n_of(i * s / 8 + 0.05)
        idx = (a + np.arange(len(x))) % n
        np.add.at(m.x, (idx, 0), x * (0.8 if i % 2 else 0.5))
        np.add.at(m.x, (idx, 1), x * (0.5 if i % 2 else 0.8))
    return m.x / np.abs(m.x).max() * F.db(-9)


@sound
def ny_bells():
    """Пролёт над крышами: сани с бубенцами проносятся мимо."""
    s = 2.4
    x = jingle(s, 6.2, 301)
    n = len(x)
    x *= env(n, [(0, 0.1), (0.9, 1), (1.5, 0.6), (2.6, 0)])[:, None]
    m = Mix(3)
    m.add(x, 0, 1.0)
    m.add(whoosh(1.5, 200, 1700, 0.55, 1, 303), 0.1, 0.5)
    m.add(shimmer(1.5, notes('D6 F#6 A6 D7'), 30, 305), 0.7, 0.2)
    return finish(wet(m.x, HALL, 0.35), -4, -18, 0.5)


def strike(i):
    """Удар по подарку: снег и дерево, нота выше с каждым разом, следом загорается волна лампочек."""
    m = Mix(3.2)
    k = [0.85, 1.0, 1.2][i]
    m.add(hp(noise(0.01) * decay(n_of(0.01), 0.007)[:, None], 1500), 0, 1.0)
    m.add(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + i), 0.8), 0, 0.9)
    m.add(rec('imp/qubodupImpact/qubodupImpactStone.flac', 0.95 - i * 0.06), 0, 0.6 * k)
    m.add(rec('bang/bang_0%d.ogg' % (2 + i), 0.85), 0, 0.55 * k)
    m.add(sub(0.8, 180, 44, 0.5 + i * 0.1, 2.1, 0.035), 0, 1.1 * k)
    m.add(lp(noise(0.35), 3800, 2) * decay(n_of(0.35), 0.25)[:, None], 0.004, 0.5)
    c = ['D4 F#4 A4', 'A4 D5 F#5', 'D5 F#5 A5 D6'][i]
    for j, hz in enumerate(notes(c)):
        m.add(pan(bell(hz, 2.6, 1.1), (j - 1) * 0.5), 0.004 + j * 0.012, 0.42)
    # Лампочки щёлкают вверх по гамме.
    scale = notes('D5 E5 F#5 A5 B5 D6 E6 F#6 A6 D7')
    r = np.random.default_rng(310 + i)
    for j in range(22):
        hz = scale[min(9, i + j * 7 // 22)]
        n = n_of(0.3)
        t = np.arange(n) / SR
        m.add(pan(np.sin(2 * np.pi * hz * t) * decay(n, 0.22) + 0.3 * np.sin(2 * np.pi * hz * 3.01 * t) * decay(n, 0.08), r.uniform(-0.8, 0.8)), 0.06 + j * 0.029, 0.16)
    m.add(jingle(0.5, 9, 320 + i, 0.8), 0.02, 0.8)
    if i == 2:
        chord(m, 'D4 A4 D5 F#5', 0.35, 1.8, choir_g=0.7, vowel='a', seed=325, swell=[(0, 0), (0.12, 1), (0.8, 0.5), (1.8, 0)])
    return finish(wet(drive(m.x, 1.25), HALL, 0.3), -0.8, [-11, -10.2, -9.2][i], 0.6)


for _i in range(3):
    F.SOUNDS['ny-hit-%d' % (_i + 1)] = (lambda i: lambda: strike(i))(_i)


@sound
def ny_golem():
    """Голем обрадовался: снег скрипит, глухое «у-ух», подарок хрустит в варежках."""
    m = Mix(1.7)
    for j in range(7):
        x = lp(noise(0.16), 2400 + j * 250, 2) * env(n_of(0.16), [(0, 0), (0.02, 1), (0.16, 0)])[:, None]
        m.add(x, 0.02 + j * 0.075, 0.5)
    g = growl(0.9, 82, 128, 13, 331) * env(n_of(0.9), [(0, 0), (0.12, 1), (0.6, 0.8), (0.9, 0)])
    m.add(F.stereo(lp(g, 620), 0.5), 0.1, 0.9)
    m.add(F.stereo(bp(g, 300, 900), 0.8), 0.1, 0.35)
    for j in range(5):
        m.add(pan(rec('brk/bfh1_wood_breaking_0%d.ogg' % (1 + j % 4), 1.3 + j * 0.1, sec=0.2), (-1) ** j * 0.3), 0.62 + j * 0.07, 0.35)
    m.add(sub(0.6, 70, 48, 0.5, 1.5, 0.2), 0.05, 0.6)
    return finish(wet(m.x, CAVE, 0.25), -3, -14, 0.2)


@sound
def ny_fuse():
    """Фитиль и старт: шипение, свист всё выше, за 70 мс до залпа тишина. 1,5 с."""
    s = 1.52
    n = n_of(s)
    t = np.arange(n) / SR
    stop = s - 0.07
    m = Mix(s)
    m.add(hp(noise(s), 3500, 2) * env(n, [(0, 0), (0.05, 0.6), (0.3, 1), (stop, 0.7), (s, 0)])[:, None], 0, 0.3)
    m.add(rec('bang/fw_01.ogg', 0.9, soft=True), 0.05, 0.6)
    m.add(whoosh(stop, 120, 2600, 0.5, 1.2, 341), 0.02, 0.9)
    hz = 480 * 2 ** (np.clip(t / stop, 0, 1) ** 0.8 * 2.4) + 14 * np.sin(2 * np.pi * 27 * t)
    m.add(F.stereo(np.sin(2 * np.pi * np.cumsum(hz) / SR) * env(n, [(0, 0), (0.2, 0.7), (stop, 1), (s, 0)]), 1), 0, 0.22)
    m.add(sub(0.8, 120, 50, 0.6, 1.8, 0.08), 0.02, 0.9)
    m.x *= env(n, [(0, 1), (stop - 0.012, 1), (stop, 0), (s, 0)])[:, None]
    return finish(m.x, -1.5, -12, 0.004)


@sound
def ny_boom():
    """Главный залп над деревней: разрыв, раскат по холмам, золотой треск."""
    m = Mix(5.4)
    m.add(hp(noise(0.016) * decay(n_of(0.016), 0.01)[:, None], 1000, 2), 0, 1.3)
    for nm, r, g in [('bang/cannon_01.ogg', 0.56, 1.0), ('bang/cannon_04.ogg', 0.72, 0.9), ('bang/bang_01.ogg', 0.7, 0.8), ('bang/fw_03.ogg', 0.75, 0.9), ('sfx1/explosion.ogg', 0.7, 0.6)]:
        m.add(rec(nm, r), 0, g)
    m.add(sub(2.4, 210, 32, 1.5, 2.6, 0.045), 0, 1.5)
    m.add(thunder(3, 1.1, 351), 0.02, 0.35)
    r = np.random.default_rng(353)
    for _ in range(170):
        k = n_of(r.uniform(0.003, 0.012))
        m.add(pan(hp(r.standard_normal(k) * decay(k, 0.012), 2500, 2), r.uniform(-0.95, 0.95)), 0.35 + r.gamma(2.2, 0.42), r.uniform(0.12, 0.42))
    for j, hz in enumerate(notes('D4 A4 D5 F#5 A5')):
        m.add(pan(bell(hz, 3.4, 1.1), j * 0.4 - 0.8), 0.01, 0.34)
    x = wet(drive(m.x, 1.8), HALL, 0.36)
    x *= env(len(x), [(0, 1), (0.3, 1), (0.6, 0.5), (1.6, 0.24), (len(x) / SR, 0)])[:, None]
    return finish(x, -0.2, -6, 0.9)


@sound
def ny_salute():
    """Салют вдогонку: хлопки разного размера по сторонам, время — как у шаров в сцене."""
    m = Mix(4.6)
    for j, (at, p) in enumerate([(0.0, -0.6), (0.3, 0.6), (0.62, -0.4), (0.9, 0.5), (1.68, -0.75), (2.18, 0.75), (2.8, 0.2)]):
        m.add(pan(rec('bang/fw_0%d.ogg' % (1 + j % 6), 0.8 + (j % 3) * 0.12), p), at, 0.7)
        m.add(pan(sub(0.6, 130, 46, 0.4, 1.7, 0.04), p * 0.5), at, 0.45)
    m.add(shimmer(3.2, notes('D6 F#6 A6 D7'), 70, 361, up=False), 0.3, 0.14)
    return finish(wet(m.x, HALL, 0.55), -4, -16, 0.8)


@sound
def ny_land():
    """Герой завис: воздух под вещью, лёд звенит, бубенцы вдогонку."""
    m = Mix(2)
    m.add(whoosh(0.4, 200, 1700, 0.6, 1, 371), 0, 0.9)
    m.add(sub(0.5, 120, 46, 0.35, 1.8, 0.04), 0.1, 0.8)
    m.add(shimmer(0.8, notes('D6 F#6 A6 D7'), 30, 373), 0.08, 0.35)
    m.add(jingle(0.6, 9, 375), 0.1, 0.9)
    return finish(wet(m.x, HALL, 0.32), -2, -13, 0.4)


if __name__ == '__main__':
    F.run()
