"""Звуки «Плащей»: тронный зал, занавесы, пустые доспехи, ветер назад, великий плащ, салют. Инструменты — forge.py.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/capes.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import CAVE, HALL, SR, Mix, N, bell, bp, brass, chord, choir, decay, drive, env, finish, hp, lp, n_of, noise, notes, pan, rec, shimmer, sound, sub, timpani, whoosh, wet

F.SOUNDS.clear()


def flap(sec, lo, hi, seed, snap=1.0):
    """Большое полотно: воздух под тканью, хлопок, шёлк по шёлку."""
    m = Mix(sec + 0.5)
    m.add(whoosh(sec, lo, hi, 0.55, 1.1, seed), 0, 1.2)
    m.add(rec('rpgpack/cloth-heavy.wav', 0.6 + (seed % 3) * 0.05, soft=True), sec * 0.35, 0.9 * snap)
    m.add(rec('rpgpack/cloth.wav', 0.55, soft=True), sec * 0.5, 0.7 * snap)
    m.add(sub(0.4, 130, 44, 0.24, 1.9, 0.04), sec * 0.42, 0.8 * snap)
    return m.x


def rip(sec, seed):
    """Ткань рвётся с колец: частый треск, всё выше."""
    r = np.random.default_rng(seed)
    n = n_of(sec)
    x = np.zeros((n, 2))
    at = 0.0
    while at < sec - 0.02:
        k = n_of(r.uniform(0.002, 0.007))
        i = n_of(at)
        k = min(k, n - i)
        x[i:i + k] += r.standard_normal((k, 2)) * decay(k, 0.006)[:, None] * r.uniform(0.4, 1)
        at += r.exponential(0.0062)
    return bp(x, 900, 6500, 1) * env(n, [(0, 0.2), (0.05, 1), (sec * 0.7, 0.8), (sec, 0)])[:, None]


def march(seed, soft=1.0):
    """Доспех поднялся: пластина о пластину, каблук в мрамор, клинок из ножен."""
    r = np.random.default_rng(seed)
    m = Mix(1.4)
    m.add(rec('rpgpack/chainmail%d.wav' % (1 + seed % 2), 0.72 + r.uniform(0, 0.1), soft=True), 0, 0.7)
    m.add(rec('rpgpack/armor-light.wav', 0.7 + r.uniform(0, 0.12), soft=True), 0.04, 0.6)
    m.add(rec('sfx1/metal_%02d.ogg' % (1 + seed % 6), 0.7, sec=0.6), 0.14, 0.3)
    m.add(rec('metal/thud2.wav', 0.72), 0.2, 0.7)
    m.add(sub(0.3, 120, 50, 0.14, 1.8, 0.025), 0.2, 0.6)
    return m.x * soft


@sound
def cap_hall():
    """Пустой зал ночью, 9 с по кругу: низкий орган, сквозняк, свечи, далёкий отзвук."""
    s = 9.0
    n = n_of(s)
    t = np.arange(n) / SR
    f = np.fft.rfftfreq(n, 1 / SR)

    def band(mid, wide, seed):
        x = np.random.default_rng(seed).standard_normal((n, 2))
        y = np.fft.irfft(np.fft.rfft(x, axis=0) * np.exp(-(((np.log(np.maximum(f, 1)) - np.log(mid)) / wide) ** 2))[:, None], n, axis=0)
        return y / np.sqrt((y ** 2).mean())

    slow = (0.6 + 0.4 * np.sin(2 * np.pi * t / s * 2))[:, None]
    out = band(150, 0.5, 1) * 0.24 * slow + band(700, 0.35, 2) * 0.05 * (1.4 - slow) + band(3600, 0.4, 3) * 0.012
    for hz, a in [(36.71, 0.7), (73.42, 0.8), (110.0, 0.4), (146.83, 0.3), (174.61, 0.2), (220.0, 0.12)]:
        hz = round(hz * s) / s
        w = round((0.4 + hz / 300) * s) / s
        out += pan(sum(np.sin(2 * np.pi * hz * h * t + h) / h ** 1.7 for h in range(1, 7)) * (0.75 + 0.25 * np.sin(2 * np.pi * w * t)), np.sin(hz) * 0.5) * a * 0.2
    r = np.random.default_rng(9)
    for _ in range(90):
        k = n_of(r.uniform(0.002, 0.01))
        x = pan(hp(r.standard_normal(k), 1800) * decay(k, 0.005), r.uniform(-0.9, 0.9)) * r.uniform(0.03, 0.12)
        idx = (n_of(r.uniform(0, s)) + np.arange(k)) % n
        for c in (0, 1):
            np.add.at(out, (idx, c), x[:, c])
    for i, k in enumerate(notes('D4 A3 F4 E4')):
        x = lp(F.stereo(bell(k, 3.6, 0.3, 0.2)), 1600) * 0.1
        idx = (n_of(i * s / 4 + 0.7) + np.arange(len(x))) % n
        for c in (0, 1):
            np.add.at(out, (idx, c), x[:, c])
    return out / np.abs(out).max() * F.db(-10)


@sound
def cap_wake():
    """Страж открыл глаза: металл повёл головой, вдох; камера уходит к замку, замок дёрнулся. Старт на 0,25 с."""
    m = Mix(3.0)
    m.add(rec('rpgpack/chainmail1.wav', 0.66, soft=True), 0.12, 0.5)
    m.add(rec('sfx1/metal_03.ogg', 0.5, sec=0.7), 0.2, 0.22)
    m.add(shimmer(0.4, notes('D5 E5 A5'), 12, 701), 0.2, 0.3)
    m.add(sub(0.8, 90, 45, 0.5, 1.6, 0.05), 0.22, 0.6)
    m.add(whoosh(0.8, 160, 1500, 0.6, 1, 702), 0.75, 0.5)
    for at in (1.42, 1.84):
        m.add(rec('rpg/lock_01.ogg', 0.8), at, 0.6)
        m.add(rec('brk/bfh1_wood_hit_01.ogg', 0.7), at + 0.01, 0.4)
    return finish(wet(m.x, HALL, 0.5), -3, -18, 0.6)


def tear(i):
    """Удар: крышка выстрелила ветром, занавес надулся и рвётся, доспехи встают строем, медь берёт следующую ступень."""
    m = Mix(3.8)
    m.add(hp(noise(0.008) * decay(n_of(0.008), 0.006)[:, None], 1800), 0, 1.1)
    m.add(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + i), 0.9), 0, 0.8)
    m.add(rec('bang/bang_0%d.ogg' % (3 + i), 0.9 - i * 0.07), 0, 0.6 + i * 0.16)
    m.add(sub(0.8, 185, 42 - i * 3, 0.5 + i * 0.12, 2.2, 0.035), 0, 1.0 + i * 0.2)
    m.add(whoosh(0.42, 240, 2600, 0.35, 1.2, 711 + i), 0.03, 1.0)
    m.add(flap(0.36, 90, 900, 715 + i, 1.0), 0.08, 1.0)
    m.add(rip(0.62, 721 + i), 0.27, 0.55)
    for s_ in (-1, 1):
        m.add(pan(flap(0.6, 110, 760, 725 + i + s_, 0.7), 0.6 * s_), 0.42 + 0.05 * s_, 0.7)
    r = np.random.default_rng(731 + i)
    for j in range(12):
        m.add(pan(rec(['metal/clink1_0.wav', 'metal/clink2.wav', 'rpgpack/coin.wav'][j % 3], r.uniform(1.2, 2.0), sec=0.4), r.uniform(-0.8, 0.8)), 0.42 + r.uniform(0, 0.7), r.uniform(0.06, 0.16))
    for j in range(3 + i):
        m.add(pan(march(j + i * 4), (j % 2 * 2 - 1) * 0.7), 0.5 + j * 0.075, 0.42)
    # Ступени: ре — фа — ля, вместе три удара складываются в аккорд трона.
    names = ['D2 A2 D3', 'F2 C3 F3 A3', 'A2 E3 A3 C#4 E4'][i]
    chord(m, names, 0.3, 2.6, brass_g=0.5 + i * 0.16, choir_g=0.2 + i * 0.12, seed=741 + i, swell=[(0, 0), (0.5, 0.75), (0.8, 1), (1.5, 0.4), (2.6, 0)])
    m.add(F.stereo(timpani(73.4 if i != 1 else 87.3, 1.4)), 0.5, 0.7)
    return finish(wet(drive(m.x, 1.3), HALL, 0.36), -0.8, [-12, -11, -10][i], 0.8)


for _i in range(3):
    F.SOUNDS['cap-hit-%d' % (_i + 1)] = (lambda i: lambda: tear(i))(_i)


@sound
def cap_suck():
    """Ветер повернул назад: свечи гаснут одна за другой всё ближе, потом сердце — и вдох. 1,65 с."""
    s = 1.66
    n = n_of(s)
    t = np.arange(n) / SR
    m = Mix(s)
    w = whoosh(1.5, 180, 3200, 0.9, 1.2, 751)
    m.add(w, 0, 1.1)
    m.add(lp(noise(1.5), 170, 2) * (np.linspace(0, 1, n_of(1.5)) ** 1.6)[:, None] * 5, 0, 0.7)
    for j in range(13):
        at = 0.06 + j * 0.076
        m.add(pan(whoosh(0.07, 900, 260, 0.3, 0.9, 761 + j), (j % 2 * 2 - 1) * (0.2 + j * 0.055)), at, 0.2 + j * 0.05)
        m.add(pan(rec('rpgpack/cloth.wav', 1.4, soft=True, sec=0.12), (j % 2 * 2 - 1) * 0.6), at, 0.05 + j * 0.02)
    for b in (1.08, 1.2, 1.44, 1.55):
        m.add(sub(0.2, 74, 44, 0.12, 1.6, 0.03), b, 1.0)
    hz = 220 * 2 ** (t / s * 1.0)
    m.add(F.stereo(np.sin(2 * np.pi * np.cumsum(hz) / SR) * (t / s) ** 2, 1), 0, 0.1)
    m.x *= env(n, [(0, 0.3), (0.2, 0.7), (1.05, 1), (1.14, 0.5), (1.5, 0.9), (1.63, 1), (1.645, 0), (s, 0)])[:, None]
    return finish(drive(m.x, 1.2), -1.5, -13, 0.004)


@sound
def cap_boom():
    """Сундук лопнул, из него вырвался великий плащ: взрыв тонет в ткани, полотно хлопает у самого лица."""
    m = Mix(3.0)
    m.add(hp(noise(0.012) * decay(n_of(0.012), 0.008)[:, None], 1000, 2), 0, 1.2)
    for nm, r, g in [('bang/cannon_01.ogg', 0.6, 0.9), ('bang/bang_01.ogg', 0.72, 0.7), ('sfx1/slam_02.ogg', 0.62, 0.5), ('brk/bfh1_wood_breaking_01.ogg', 0.75, 0.7)]:
        m.add(rec(nm, r), 0, g)
    m.add(sub(1.8, 200, 30, 1.1, 2.6, 0.05), 0, 1.5)
    m.add(whoosh(0.42, 120, 3400, 0.85, 1.3, 781), 0.02, 2.0)
    x = lp(m.x, 9000)
    y = Mix(3.0)
    y.add(x, 0, 1)
    # Накрыло: всё глохнет, слышно только полотно.
    y.x *= env(len(y.x), [(0, 1), (0.34, 1), (0.42, 0.36), (1.2, 0.1), (3.0, 0)])[:, None]
    for j, at in enumerate((0.34, 0.52, 0.7)):
        y.add(pan(flap(0.24, 100, 1200, 785 + j, 1.4), [-0.5, 0.5, 0][j]), at, 1.1 - j * 0.2)
    return finish(wet(drive(y.x, 1.6), HALL, 0.26), -0.3, -7, 0.7)


@sound
def cap_throne():
    """Плащ сдёрнули одним рывком: свист, хлопок — и на 0,26 с зал салютует: клинки, литавра, медь."""
    m = Mix(4.6)
    m.add(whoosh(0.4, 200, 5200, 0.5, 1.3, 791), 0, 1.7)
    m.add(flap(0.34, 130, 1500, 792, 1.5), 0.0, 1.1)
    d = 0.27
    for j in range(8):
        m.add(pan(rec('rpgpack/sword-unsheathe%s.wav' % ['', '2', '3', '4', '5'][j % 5], 0.92 + j * 0.03, soft=True), -0.9 + j * 0.26), d - 0.05 + j * 0.012, 0.3)
        m.add(pan(rec('metal/clink%s.wav' % ['1_0', '2', '3'][j % 3], 0.8 + j * 0.04), -0.8 + j * 0.23), d + 0.04 + j * 0.01, 0.1)
    m.add(F.stereo(timpani(73.4, 2.0)), d, 1.2)
    m.add(F.stereo(timpani(110.0, 1.4)), d + 0.36, 0.6)
    m.add(F.stereo(timpani(73.4, 2.0)), d + 0.54, 0.9)
    m.add(sub(1.2, 150, 36, 0.8, 2.0, 0.04), d, 1.0)
    chord(m, 'D2 A2 D3 F#3', d, 3.6, brass_g=0.8, seed=795, swell=[(0, 0), (0.05, 0.9), (0.34, 0.7), (0.6, 1), (2.4, 0.5), (3.6, 0)])
    chord(m, 'A3 D4 F#4', d + 0.54, 3.0, brass_g=0.7, choir_g=0.5, seed=797, swell=[(0, 0), (0.05, 1), (1.6, 0.6), (3.0, 0)])
    m.add(flap(0.7, 80, 520, 799, 0.6), 1.3, 0.5)
    return finish(wet(drive(m.x, 1.3), HALL, 0.42), -0.8, -11, 1.0)


if __name__ == '__main__':
    F.run()
