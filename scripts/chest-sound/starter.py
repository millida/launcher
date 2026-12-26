"""Звуки «Входного»: рассвет с птицами, удары по дереву, корни, дуб за полсекунды, прыжок в траву. Инструменты — forge.py.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/starter.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import HALL, ROOM, SR, Mix, bell, bp, decay, drive, env, finish, harp, hp, lp, n_of, noise, notes, pan, rec, shimmer, sub, wet, whoosh

F.SOUNDS.clear()
sound = F.sound


def ring(sec):
    """Лента по кругу: что вылезло за конец, приходит в начало — петля без шва."""
    n = n_of(sec)
    out = np.zeros((n, 2))

    def put(x, at, gain=1.0):
        x = F.stereo(x) * gain
        np.add.at(out, (n_of(at) + np.arange(len(x))) % n, x)

    return out, put


def bed(sec, mid, wide, seed):
    n = n_of(sec)
    f = np.fft.rfftfreq(n, 1 / SR)
    x = np.random.default_rng(seed).standard_normal((n, 2))
    y = np.fft.irfft(np.fft.rfft(x, axis=0) * np.exp(-(((np.log(np.maximum(f, 1)) - np.log(mid)) / wide) ** 2))[:, None], n, axis=0)
    return y / np.sqrt((y ** 2).mean())


def tweet(hz, sec, up, wob=0.0):
    n = n_of(sec)
    t = np.arange(n) / SR
    f = hz * (1 + (up - 1) * np.sin(np.pi * t / sec)) + wob * hz * 0.06 * np.sin(2 * np.pi * 28 * t)
    ph = np.cumsum(f) / SR
    return (np.sin(2 * np.pi * ph) + 0.18 * np.sin(4 * np.pi * ph)) * np.hanning(n) ** 0.7


def birds(put, sec, count, seed, gain):
    r = np.random.default_rng(seed)
    for j in range(count):
        at, hz, p = r.uniform(0, sec), r.choice([2349, 2794, 3136, 3520, 3951]), r.uniform(-0.9, 0.9)
        for k in range(r.integers(2, 6)):
            put(pan(tweet(hz * r.uniform(0.94, 1.08), r.uniform(0.05, 0.13), r.uniform(0.8, 1.35), r.uniform(0, 1)), p), at + k * r.uniform(0.09, 0.16), gain * r.uniform(0.5, 1))


@sound
def str_bed():
    """Синие сумерки, 8 с: ветер в траве, первые птицы, далёкая капель нот."""
    s = 8.0
    out, put = ring(s)
    t = np.arange(len(out)) / SR
    out += bed(s, 300, 0.8, 1) * (0.11 * (0.7 + 0.3 * np.sin(2 * np.pi * t / s)))[:, None] + bed(s, 2600, 0.6, 2) * 0.016
    birds(put, s, 6, 611, 0.1)
    for k, hz in enumerate(notes('D4 A4 F#4 E4 D4 B4 A4 F#4')):
        put(pan(harp(hz, 1.9, 0.8), (-1) ** k * 0.35), k * 1.0, 0.09)
    return out / np.abs(out).max() * F.db(-10)


@sound
def str_day():
    """Полдень, 6 с: листва и птичий хор."""
    s = 6.0
    out, put = ring(s)
    t = np.arange(len(out)) / SR
    out += bed(s, 1500, 0.9, 3) * (0.07 * (0.75 + 0.25 * np.sin(4 * np.pi * t / s)))[:, None]
    birds(put, s, 13, 613, 0.13)
    return out / np.abs(out).max() * F.db(-10)


def knock(i):
    m = Mix(2.6)
    m.add(hp(noise(0.008) * decay(n_of(0.008), 0.006)[:, None], 1600), 0, 0.9)
    m.add(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + i), 0.66), 0, 1.2)
    m.add(rec('brk/bfh1_wood_breaking_0%d.ogg' % (1 + i), 0.85, sec=0.5), 0.004, 0.45 + i * 0.12)
    m.add(rec('sfx2/sfx100v2_metal_hit_01.ogg', 1.3, sec=0.4), 0, 0.22)
    m.add(sub(0.7, 175, 46, 0.45, 2.0, 0.03), 0, 1.1 + i * 0.1)
    for j, hz in enumerate(notes(['D4 F#4 A4', 'E4 A4 C#5', 'F#4 A4 D5 F#5'][i])):
        m.add(pan(bell(hz, 2.2, 0.9), (j - 1) * 0.5), 0.004 + j * 0.03, 0.34)
        m.add(pan(harp(hz * 2, 1.4, 0.4), (1 - j) * 0.4), 0.05 + j * 0.05, 0.22)
    # Листья и птица, которую спугнули.
    m.add(whoosh(0.7, 900, 5200, 0.25, 0.9, 621 + i), 0.03, 0.4)
    for k in range(3 + i):
        m.add(pan(tweet(2800 + 260 * k, 0.07, 1.25), 0.7 - k * 0.3), 0.28 + k * 0.08, 0.1)
    return finish(wet(drive(m.x, 1.2), HALL, 0.24), -1.0, [-12, -11.2, -10.4][i], 0.5)


for _i in range(3):
    F.SOUNDS['str-hit-%d' % (_i + 1)] = (lambda i: lambda: knock(i))(_i)


@sound
def str_roots():
    """Корни лезут из земли: треск, скрип дерева, гул растёт. 1,6 с и обрыв."""
    s = 1.6
    stop = s - 0.02
    m = Mix(s)
    r = np.random.default_rng(631)
    n = n_of(stop)
    t = np.arange(n) / SR
    k = t / stop
    m.add(F.stereo(np.sin(2 * np.pi * np.cumsum(38 + 60 * k ** 2) / SR) * k ** 0.8, 0.0), 0, 0.8)
    creak = np.sign(np.sin(2 * np.pi * np.cumsum(46 + 150 * k ** 1.6 + 14 * np.sin(2 * np.pi * 3.2 * t)) / SR))
    m.add(F.stereo(bp(creak, 380, 1900, 1) * (0.25 + k * 0.75), 0.5), 0, 0.32)
    for j in range(15):
        at = stop * (1 - (1 - j / 15) ** 1.5) * 0.98
        m.add(pan(rec('brk/bfh1_wood_breaking_0%d.ogg' % (1 + j % 3), r.uniform(0.6, 1.1), sec=0.3), (-1) ** j * r.uniform(0.2, 0.8)), at, 0.25 + 0.6 * at / stop)
        m.add(pan(rec('brk/bfh1_rock_falling_0%d.ogg' % (2 + j % 7), r.uniform(0.7, 1.1)), r.uniform(-0.8, 0.8)), at + 0.03, 0.22)
    m.add(whoosh(stop, 180, 5600, 0.985, 1.2, 633), 0, 0.6)
    m.add(shimmer(stop - 0.2, notes('D5 E5 F#5 A5 D6'), 26, 635), 0.1, 0.2)
    m.x *= env(n_of(s), [(0, 0.6), (stop - 0.01, 1), (stop, 0), (s, 0)])[:, None]
    return finish(drive(m.x, 1.2), -1.5, -11.5, 0.004)


@sound
def str_boom():
    """Дуб выстрелил: пушка, ствол с хрустом тянется вверх, крона распахнулась."""
    m = Mix(4.0)
    m.add(hp(noise(0.012) * decay(n_of(0.012), 0.008)[:, None], 1200, 2), 0, 1.2)
    for nm, q, g in [('bang/cannon_04.ogg', 0.72, 0.9), ('bang/bang_01.ogg', 0.76, 0.7), ('brk/bfh1_wood_breaking_01.ogg', 0.55, 1.1), ('brk/bfh1_wood_breaking_03.ogg', 0.65, 0.9)]:
        m.add(rec(nm, q), 0, g)
    m.add(sub(1.8, 210, 34, 1.1, 2.4, 0.04), 0, 1.4)
    r = np.random.default_rng(641)
    # Блоки встают один за другим: дробь вверх по высоте.
    for j in range(26):
        at = 0.05 + 0.62 * (j / 26) ** 0.8
        m.add(pan(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + j % 3), 0.7 + j * 0.035), r.uniform(-0.7, 0.7)), at, 0.32)
    m.add(whoosh(1.1, 260, 4200, 0.55, 0.9, 643), 0.02, 0.9)
    m.add(whoosh(1.8, 1400, 7000, 0.3, 0.7, 645), 0.5, 0.6)
    m.add(shimmer(1.4, notes('D5 F#5 A5 B5 D6 F#6'), 44, 647), 0.2, 0.26)
    for j, hz in enumerate(notes('D3 A3 D4 F#4')):
        m.add(F.brass(hz, 1.7, [(0, 0), (0.05, 1), (0.5, 0.7), (1.7, 0)], 649 + j), 0.34, 0.24)
    x = wet(drive(m.x, 1.5), HALL, 0.28)
    x *= env(len(x), [(0, 1), (0.35, 1), (0.8, 0.62), (1.9, 0.34), (len(x) / SR, 0)])[:, None]
    return finish(x, -0.2, -6.5, 0.7)


@sound
def str_land():
    m = Mix(2.2)
    m.add(sub(0.5, 130, 42, 0.34, 2.0, 0.035), 0, 1.1)
    m.add(lp(noise(0.3), 2600, 2) * decay(n_of(0.3), 0.18)[:, None], 0, 0.6)
    m.add(rec('imp/qubodupImpact/qubodupImpactStone.flac', 0.8), 0, 0.3)
    m.add(whoosh(0.8, 1200, 5600, 0.2, 0.8, 651), 0.02, 0.4)
    m.add(shimmer(0.9, notes('D6 F#6 A6 D7'), 26, 653), 0.05, 0.24)
    return finish(wet(m.x, HALL, 0.25), -2, -13, 0.4)


if __name__ == '__main__':
    F.run()
