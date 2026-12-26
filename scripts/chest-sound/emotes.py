"""Звуки «Эмоций»: клуб. До взрыва 109 ударов в минуту (доля 0,55 с), после — 120 (доля 0,5 с): так смыкаются петли ролика.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/emotes.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import HALL, ROOM, SR, Mix, bp, decay, drive, env, finish, hp, lp, n_of, noise, notes, pan, rec, saws, shimmer, sub, wet, whoosh

F.SOUNDS.clear()
F.N.update({'F5': 698.46, 'Bb5': 932.33, 'C6': 1046.5, 'F6': 1396.91})
sound = F.sound


def ring(sec):
    n = n_of(sec)
    out = np.zeros((n, 2))

    def put(x, at, gain=1.0):
        x = F.stereo(x) * gain
        np.add.at(out, (n_of(at) + np.arange(len(x))) % n, x)

    return out, put


def kick(k=1.0):
    x = sub(0.34, 190, 45, 0.24, 2.2, 0.022)
    x = F.stereo(x)
    x[:n_of(0.006)] += noise(0.006) * decay(n_of(0.006), 0.004)[:, None] * 0.8
    return drive(x * k, 1.6)


def hat(sec=0.05, seed=1):
    return hp(np.random.default_rng(seed).standard_normal((n_of(sec), 2)), 7600, 3) * decay(n_of(sec), sec * 0.8)[:, None]


def clap(seed=1):
    r = np.random.default_rng(seed)
    m = Mix(0.3)
    for j, at in enumerate((0, 0.011, 0.024, 0.036)):
        n = n_of(0.16 if j == 3 else 0.012)
        m.add(bp(r.standard_normal((n, 2)), 900, 3400, 1) * decay(n, 0.11 if j == 3 else 0.01)[:, None], at, 1.0)
    return m.x


def stab(names, sec=0.42, cut=3800, seed=0):
    m = Mix(sec)
    ns = notes(names)
    for i, hz in enumerate(ns):
        m.add(saws(hz, sec, 5, 0.006, 0.0, seed + i), 0, 1 / len(ns) ** 0.6)
    n = len(m.x)
    return lp(m.x, cut, 2) * (env(n, [(0, 0), (0.004, 1), (sec * 0.5, 0.5), (sec, 0)]))[:, None]


def bass(hz, sec):
    n = n_of(sec)
    t = np.arange(n) / SR
    x = np.sign(np.sin(2 * np.pi * hz * t)) * 0.5 + np.sin(2 * np.pi * hz * t)
    return lp(x, 520, 2) * env(n, [(0, 0), (0.008, 1), (sec * 0.8, 0.8), (sec, 0)])


@sound
def emo_bed():
    """За стеной играет клуб: 8 долей по 0,55 с, верх срезан."""
    b = 0.55
    out, put = ring(8 * b)
    for i in range(8):
        put(kick(), i * b, 1.0)
        put(hat(0.05, i), (i + 0.5) * b, 0.35)
        if i % 2:
            put(clap(i), i * b, 0.35)
        put(bass(notes('D2 D2 F2 F2 G2 G2 C2 C2')[i], b * 0.42), (i + 0.5) * b, 0.4)
    for i, c in enumerate(('D3 F3 A3', 'F3 A3 C4', 'G3 Bb3 D4', 'C3 E3 G3')):
        put(stab(c, b * 1.7, 1500, 700 + i), i * 2 * b, 0.2)
    k = len(out)
    x = lp(np.concatenate([out, out, out]), 900, 2)[k:2 * k] + 0.14 * out
    return x / np.abs(x).max() * F.db(-8)


def drop_hit(i):
    m = Mix(2.0)
    m.add(kick(1.3), 0, 1.3)
    m.add(clap(710 + i), 0, 0.8)
    m.add(sub(0.8, 160, 40, 0.5, 2.2, 0.04), 0, 0.9)
    m.add(stab(['D4 F4 A4', 'F4 A4 C5', 'G4 Bb4 D5 F4'][i], 0.7, 5200, 720 + i), 0, 0.62)
    m.add(rec('sfx1/slam_02.ogg', 0.9), 0, 0.3)
    # Питч уходит вниз — как лента под пальцем диджея.
    n = n_of(0.5)
    t = np.arange(n) / SR
    m.add(pan(np.sin(2 * np.pi * np.cumsum(1500 * np.exp(-t * 5) + 120) / SR) * decay(n, 0.3), 0.3 - i * 0.3), 0.02, 0.22)
    m.add(shimmer(0.6, notes('D5 F5 A5 D6'), 16, 730 + i), 0.06, 0.24)
    m.add(whoosh(0.6, 500, 6000, 0.2, 0.9, 735 + i), 0.02, 0.35)
    return finish(wet(drive(m.x, 1.3), HALL, 0.2), -1.0, [-11.6, -10.8, -10][i], 0.4)


for _i in range(3):
    F.SOUNDS['emo-hit-%d' % (_i + 1)] = (lambda i: lambda: drop_hit(i))(_i)


@sound
def emo_build():
    """Разгон перед дропом: дробь частит, пила лезет вверх. 1,72 с — и тишина."""
    s = 1.74
    stop = 1.72
    m = Mix(s)
    at, step, j = 0.0, 0.275, 0
    while at < stop - 0.02:
        k = at / stop
        m.add(clap(750 + j), at, 0.35 + 0.5 * k)
        m.add(kick(0.8), at, 0.5 * (1 - k * 0.6))
        at += step
        step = max(0.034, step * 0.86)
        j += 1
    n = n_of(stop)
    t = np.arange(n) / SR
    k = t / stop
    ph = np.cumsum(146.8 * 2 ** (k * 2.0)) / SR
    x = sum(np.sin(2 * np.pi * h * ph) / h for h in range(1, 14))
    m.add(F.stereo(hp(x, 300, 2) * k ** 1.4, 0.5), 0, 0.42)
    m.add(whoosh(stop, 300, 9000, 0.985, 1.1, 760), 0, 0.85)
    m.x *= env(n_of(s), [(0, 1), (stop - 0.008, 1), (stop, 0), (s, 0)])[:, None]
    return finish(drive(m.x, 1.3), -1.5, -11, 0.004)


@sound
def emo_boom():
    """Дроп: бас, пушка с конфетти, аккорд во всю стену."""
    m = Mix(3.6)
    m.add(hp(noise(0.012) * decay(n_of(0.012), 0.008)[:, None], 1200, 2), 0, 1.2)
    for nm, q, g in [('bang/cannon_04.ogg', 0.8, 0.8), ('bang/bang_01.ogg', 0.8, 0.8), ('sfx1/slam_02.ogg', 0.7, 0.6)]:
        m.add(rec(nm, q), 0, g)
    m.add(sub(2.0, 220, 34, 1.3, 2.8, 0.05), 0, 1.7)
    m.add(stab('D3 A3 D4 F4 A4 D5', 1.9, 6500, 770), 0, 0.85)
    m.add(clap(771), 0, 0.9)
    r = np.random.default_rng(773)
    for j in range(60):
        m.add(pan(hp(noise(0.02, 1), 3000, 2) * decay(n_of(0.02), 0.012), r.uniform(-0.95, 0.95)), 0.08 + r.gamma(2, 0.26), r.uniform(0.05, 0.16))
    m.add(shimmer(1.4, notes('D5 F5 A5 D6 F#6'), 50, 775), 0.04, 0.28)
    m.add(whoosh(1.4, 6000, 500, 0.05, 0.9, 777), 0, 0.7)
    x = wet(drive(m.x, 1.6), HALL, 0.26)
    x *= env(len(x), [(0, 1), (0.35, 1), (0.7, 0.55), (1.6, 0.3), (len(x) / SR, 0)])[:, None]
    return finish(x, -0.2, -6.3, 0.7)


@sound
def emo_drop():
    """Танцпол, 8 долей по 0,5 с: бочка, хлопок, хэт, бас и короткие аккорды."""
    b = 0.5
    out, put = ring(8 * b)
    for i in range(8):
        put(kick(), i * b, 1.0)
        put(hat(0.06, i), (i + 0.5) * b, 0.5)
        for q in (0.25, 0.75):
            put(hat(0.03, 20 + i), (i + q) * b, 0.2)
        if i % 2:
            put(clap(i), i * b, 0.6)
        hz = notes('D2 D2 F2 F2 G2 G2 C2 C2')[i]
        for q in (0.25, 0.5, 0.75):
            put(bass(hz * (2 if q == 0.75 else 1), b * 0.23), (i + q) * b, 0.42)
    for i, c in enumerate(('D4 F4 A4', 'F4 A4 C5', 'G4 Bb4 D5', 'E4 G4 C5')):
        for q in (0, 0.75, 1.5):
            put(stab(c, 0.26, 4200, 780 + i), (i * 2 + q) * b, 0.36)
    for j, hz in enumerate(notes('D5 A5 F5 A5 C5 A5 F5 C5 D5 B5 G5 B5 C5 G5 E5 G5')):
        n = n_of(0.16)
        t = np.arange(n) / SR
        put(pan(np.sin(2 * np.pi * hz * t + 1.4 * np.sin(2 * np.pi * hz * 2 * t)) * decay(n, 0.12), 0.5 * (-1) ** j), j * b / 2, 0.13)
    x = drive(out, 1.15)
    return x / np.abs(x).max() * F.db(-5)


@sound
def emo_land():
    m = Mix(1.8)
    m.add(kick(1.3), 0, 1.2)
    m.add(clap(790), 0, 0.7)
    m.add(rec('imp/qubodupImpact/qubodupImpactStone.flac', 0.9), 0, 0.3)
    # Толпа выдохнула: короткое «у-у».
    crowd = sum(bp(np.random.default_rng(791 + i).standard_normal((n_of(1.3), 2)), f - 90, f + 90, 1) * a for i, (f, a) in enumerate([(420, 1), (880, 0.6), (1500, 0.25)]))
    m.add(crowd * env(n_of(1.3), [(0, 0), (0.12, 1), (0.6, 0.6), (1.3, 0)])[:, None], 0.03, 0.55)
    m.add(shimmer(0.8, notes('D6 F6 A6 D7'), 24, 795), 0.03, 0.22)
    return finish(wet(m.x, ROOM, 0.3), -2, -12.5, 0.4)


if __name__ == '__main__':
    F.run()
