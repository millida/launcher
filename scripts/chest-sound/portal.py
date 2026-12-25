"""Звуки «Портала»: зимняя ночь, плёнка, рваные удары, тяга, гаст, переход, Незер, приземление. Инструменты — forge.py.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/portal.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import CAVE, HALL, SR, Mix, N, bell, bp, brass, chord, decay, drive, env, finish, growl, hp, lp, n_of, noise, notes, pan, rec, shimmer, sound, sub, whoosh, wet

F.SOUNDS.clear()


def ring(s, bands, seed=0):
    """Петля без шва: шум полосами, собранный прямо в частотах."""
    n = n_of(s)
    f = np.fft.rfftfreq(n, 1 / SR)
    out = np.zeros((n, 2))
    for j, (mid, wide, a) in enumerate(bands):
        x = np.random.default_rng(seed + j).standard_normal((n, 2))
        y = np.fft.irfft(np.fft.rfft(x, axis=0) * np.exp(-(((np.log(np.maximum(f, 1)) - np.log(mid)) / wide) ** 2))[:, None], n, axis=0)
        out += y / np.sqrt((y ** 2).mean()) * a
    return out


def tones(s, list_, seed=0):
    t = np.arange(n_of(s)) / SR
    out = np.zeros((len(t), 2))
    for j, (hz, a, w) in enumerate(list_):
        hz = round(hz * s) / s
        out += pan(sum(np.sin(2 * np.pi * hz * h * t + h * j) / h ** 1.8 for h in range(1, 6)) * (0.65 + 0.35 * np.sin(2 * np.pi * t / s * w + j)), np.sin(j * 2.3 + seed) * 0.6) * a
    return out


@sound
def por_night():
    """Зимняя ночь у руин, 9 с по кругу: ветер в елях, снег, далёкий гул портала."""
    s = 9.0
    t = np.arange(n_of(s)) / SR
    slow = (0.6 + 0.4 * np.sin(2 * np.pi * t / s * 2))[:, None]
    out = ring(s, [(210, 0.6, 0.32), (980, 0.4, 0.1)], 1) * slow + ring(s, [(6200, 0.4, 0.02)], 7) + tones(s, [(55, 0.16, 1), (82.4, 0.1, 2), (110, 0.07, 3)])
    return out / np.abs(out).max() * F.db(-10)


@sound
def por_hum():
    """Плёнка портала: шёпот по кругу, пульс, камера подходит вплотную и отъезжает."""
    s = 3.2
    n = n_of(s)
    t = np.arange(n) / SR
    m = Mix(s)
    x = sum(np.sin(2 * np.pi * hz * t + 2.2 * np.sin(2 * np.pi * 0.9 * t + j)) / (1 + j * 0.4) for j, hz in enumerate((73.4, 110.0, 146.8, 220.0, 293.7)))
    m.add(F.stereo(x, 0.7), 0, 0.16)
    m.add(bp(noise(s), 500, 2600, 1) * (0.5 + 0.5 * np.sin(2 * np.pi * 1.7 * t))[:, None], 0, 0.22)
    for at in (0.86, 1.28):
        m.add(rec('rpg/lock_02.ogg', 0.8), at, 0.5)
    m.x *= env(n, [(0, 0), (0.5, 0.6), (1.1, 1), (1.7, 0.7), (s, 0)])[:, None]
    return finish(wet(m.x, HALL, 0.4), -4, -18, 0.5)


def tear(i):
    """Удар рвёт плёнку: стекло наоборот, треск, жар рвётся наружу, с каждым разом шире."""
    m = Mix(3.4)
    m.add(hp(noise(0.008) * decay(n_of(0.008), 0.006)[:, None], 1800), 0, 1.2)
    m.add(rec('bang/bang_0%d.ogg' % (3 + i), 0.86 - i * 0.07), 0, 0.8 + i * 0.12)
    m.add(rec('brk/bfh1_glass_breaking_0%d.ogg' % (2 + i), 0.72), 0.01, 0.7)
    m.add(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + i), 0.8), 0, 0.6)
    m.add(sub(0.9, 190, 40 - i * 3, 0.55 + i * 0.12, 2.3, 0.035), 0, 1.1 + i * 0.2)
    k = n_of(0.5)
    t = np.arange(k) / SR
    # Плёнка воет, расползаясь.
    m.add(F.stereo(np.sin(2 * np.pi * np.cumsum(620 * 2 ** (-t * 3.4) * (1 + 0.05 * np.sin(2 * np.pi * 31 * t))) / SR) * decay(k, 0.34), 1), 0.03, 0.3)
    m.add(rec('rpg/spell_fire_0%d.ogg' % (2 + i), 0.72, soft=True), 0.06, 0.5 + i * 0.22)
    m.add(whoosh(0.9, 200, 1700 + i * 700, 0.25, 1.2, 921 + i), 0.05, 0.5 + i * 0.2)
    for j, q in enumerate([('D4', 'A4'), ('Eb4', 'Bb4'), ('F#4', 'C#5')][i]):
        m.add(pan(bell(N[q], 2.4, 0.8), j - 0.5), 0.006 + j * 0.014, 0.4)
    return finish(wet(drive(m.x, 1.45), HALL, 0.32), -0.8, [-11.5, -10.5, -9.5][i], 0.7)


for _i in range(3):
    F.SOUNDS['por-hit-%d' % (_i + 1)] = (lambda i: lambda: tear(i))(_i)


@sound
def por_pull():
    """Тяга: поляна по блоку уходит внутрь — ветер растёт, глыбы отрываются всё чаще. 2,5 с."""
    s = 2.6
    n = n_of(s)
    m = Mix(s)
    m.add(whoosh(2.5, 150, 2600, 0.94, 1.3, 931), 0, 1.0)
    m.add(lp(noise(2.5), 160, 2) * (np.linspace(0, 1, n_of(2.5)) ** 1.6)[:, None] * 5, 0, 0.7)
    r = np.random.default_rng(932)
    at = 0.12
    while at < 2.3:
        m.add(pan(rec(['brk/bfh1_rock_falling_0%d.ogg' % r.integers(1, 9), 'brk/bfh1_wood_hit_0%d.ogg' % r.integers(1, 4), 'rpg/stones_0%d.ogg' % r.integers(1, 5)][r.integers(3)], r.uniform(0.6, 1.0), sec=0.4), r.uniform(-0.9, 0.9)), at, r.uniform(0.15, 0.4) * (0.5 + at / 2.4))
        at += r.uniform(0.1, 0.2) * (1.3 - at / 2.6)
    m.x *= env(n, [(0, 0.2), (0.3, 0.6), (2.4, 1), (2.52, 0.8), (s, 0)])[:, None]
    return finish(m.x, -1.8, -13, 0.03)


@sound
def por_ghast():
    """Гаст просыпается: детский плач, растянутый в вой, эхо из-за рамы."""
    s = 1.7
    n = n_of(s)
    t = np.arange(n) / SR
    hz = np.interp(t, [0, 0.12, 0.5, 0.95, 1.7], [420, 760, 640, 820, 380]) * (1 + 0.035 * np.sin(2 * np.pi * 7.3 * t))
    ph = np.cumsum(hz) / SR
    x = sum(np.sin(2 * np.pi * h * ph) / h ** 1.25 for h in range(1, 12)) * env(n, [(0, 0), (0.1, 1), (0.5, 0.6), (0.8, 1), (1.3, 0.6), (s, 0)])
    x = bp(x, 500, 1500, 1) * 1.2 + bp(x, 2300, 3300, 1) * 0.4
    m = Mix(s + 0.4)
    m.add(F.stereo(x / np.abs(x).max(), 0.6), 0, 0.8)
    m.add(growl(1.3, 120, 70, 18, 941), 0.15, 0.4)
    return finish(wet(m.x, CAVE, 0.7), -2, -13, 0.6)


@sound
def por_fire():
    """Шар летит из пасти: хлопок, рёв растёт прямо в лицо и обрывается. 1 с."""
    s = 1.12
    n = n_of(s)
    m = Mix(s)
    m.add(rec('rpg/spell_fire_05.ogg', 0.6, soft=True), 0, 0.8)
    m.add(whoosh(1.05, 170, 4200, 0.98, 1.4, 951), 0, 1.7)
    m.add(growl(1.05, 60, 130, 34, 952), 0, 0.4)
    m.x *= env(n, [(0, 0.5), (0.3, 0.6), (1.06, 1), (1.075, 0), (s, 0)])[:, None]
    return finish(drive(m.x, 1.4), -0.8, -10.5, 0.004)


@sound
def por_boom():
    """Шар в сундуке: удар, пушка, обсидиан крошится."""
    m = Mix(4.4)
    m.add(hp(noise(0.012) * decay(n_of(0.012), 0.008)[:, None], 1000, 2), 0, 1.2)
    for nm, r, g in [('bang/cannon_03.ogg', 0.56, 1.0), ('bang/bang_02.ogg', 0.66, 0.9), ('sfx1/explosion.ogg', 0.66, 0.7), ('brk/bfh1_rock_breaking_02.ogg', 0.62, 0.9), ('brk/bfh1_glass_breaking_05.ogg', 0.6, 0.5)]:
        m.add(rec(nm, r), 0, g)
    m.add(sub(2.4, 210, 30, 1.4, 2.7, 0.05), 0, 1.7)
    x = wet(drive(m.x, 1.8), HALL, 0.3)
    x *= env(len(x), [(0, 1), (0.25, 1), (0.6, 0.42), (1.6, 0.16), (len(x) / SR, 0)])[:, None]
    return finish(x, -0.2, -6, 0.9)


@sound
def por_fall():
    """Затянуло: воронка за полсекунды сжимается в точку, хлопок — и с той стороны падение в жар."""
    m = Mix(2.4)
    m.add(whoosh(0.52, 260, 7200, 0.98, 1.2, 961), 0, 1.7)
    n = n_of(0.5)
    t = np.arange(n) / SR
    m.add(F.stereo(np.sin(2 * np.pi * np.cumsum(180 * 2 ** (t * 5.2)) / SR) * (t / 0.5) ** 1.5, 1), 0, 0.3)
    m.add(sub(0.5, 240, 40, 0.3, 2.4, 0.03), 0.5, 1.4)
    m.add(rec('bang/bang_04.ogg', 0.7), 0.5, 0.5)
    m.add(whoosh(1.4, 1900, 160, 0.12, 1.3, 962), 0.52, 1.1)
    m.add(lp(rec('rpg/spell_fire_06.ogg', 0.5, soft=True), 2200), 0.6, 0.5)
    return finish(wet(drive(m.x, 1.3), CAVE, 0.35), -1, -11, 0.7)


@sound
def por_hell():
    """Незер, 9 с по кругу: лава ворочается, пузыри, лавопад гудит, низкий хор камня."""
    s = 9.0
    n = n_of(s)
    out = ring(s, [(70, 0.5, 0.5), (260, 0.5, 0.26), (1400, 0.5, 0.05)], 11) + tones(s, [(41.2, 0.3, 1), (55, 0.2, 2), (61.7, 0.16, 3), (82.4, 0.1, 1)], 2)
    r = np.random.default_rng(971)
    for _ in range(26):
        k = n_of(r.uniform(0.08, 0.22))
        q = np.arange(k) / SR
        x = pan(np.sin(2 * np.pi * r.uniform(70, 190) * q * (1 + 5 * q)) * np.sin(np.pi * np.arange(k) / k) ** 2, r.uniform(-0.9, 0.9)) * r.uniform(0.2, 0.6)
        idx = (n_of(r.uniform(0, s)) + np.arange(k)) % n
        for c in (0, 1):
            np.add.at(out, (idx, c), x[:, c])
    return out / np.abs(out).max() * F.db(-9)


@sound
def por_land():
    """Герой вспыхнул перед лавопадом: столб пламени, крылья, глубокий удар."""
    m = Mix(4.0)
    m.add(hp(noise(0.008) * decay(n_of(0.008), 0.006)[:, None], 1600), 0, 1.0)
    m.add(rec('rpg/spell_fire_03.ogg', 0.6, soft=True), 0, 1.0)
    m.add(rec('bang/bang_01.ogg', 0.7), 0, 0.8)
    m.add(sub(1.6, 190, 32, 1.0, 2.5, 0.045), 0, 1.5)
    m.add(whoosh(0.46, 100, 1500, 0.6, 1.1, 981), 0.05, 1.3)
    m.add(rec('rpgpack/cloth-heavy.wav', 0.6, soft=True), 0.2, 0.9)
    m.add(whoosh(1.5, 240, 1400, 0.3, 1.3, 982), 0.05, 0.7)
    m.add(shimmer(0.8, notes('D5 F#5 A5 D6'), 26, 983), 0.12, 0.16)
    return finish(wet(drive(m.x, 1.5), CAVE, 0.34), -0.5, -9.5, 0.8)


if __name__ == '__main__':
    F.run()
