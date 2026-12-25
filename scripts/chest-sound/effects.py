"""Звуки «Эффектов»: арена, трибуны, дождь мечей, встречный удар, буря, пауза, молния. Инструменты — forge.py.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/effects.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import CAVE, HALL, SR, Mix, bell, bp, chord, choir, decay, drive, env, finish, hp, lp, n_of, noise, notes, pan, rec, shimmer, sound, sub, thunder, timpani, whoosh, wet

F.SOUNDS.clear()
BEASTS = ['rpg/creature_monster_0%d.ogg' % i for i in (1, 2, 3, 4)] + ['rpg/creature_roar_0%d.ogg' % i for i in (1, 2, 3)] + ['rpgpack/ogre%d.wav' % i for i in (1, 2, 3, 4, 5)] + ['rpgpack/mnstr%d.wav' % i for i in (2, 5, 8, 11, 14)] + ['rpgpack/giant%d.wav' % i for i in (1, 3, 5)]


def crowd(sec, swell, count, seed, spread=0.5):
    """Трибуны: сотня глоток. Гул — голоса на «а» и «о» вразнобой, поверх — настоящие рыки, каждый со своего места."""
    r = np.random.default_rng(seed)
    n = n_of(sec)
    m = Mix(sec)
    for j, hz in enumerate((98, 123, 147, 175, 208, 247, 294)):
        m.add(choir(hz * r.uniform(0.96, 1.04), sec, 'a' if j % 2 else 'o', 5, seed + j) * r.uniform(0.6, 1), 0, 0.16)
    m.add(bp(noise(sec), 420, 2300, 1), 0, 0.36)
    m.x *= env(n, swell)[:, None]
    e = env(n, swell)
    for _ in range(count):
        at = r.uniform(0, sec * 0.8) * r.uniform(0.2, 1) if spread else 0
        k = e[min(n - 1, n_of(at) + n_of(0.08))]
        if k < 0.05:
            continue
        m.add(pan(lp(rec(BEASTS[r.integers(len(BEASTS))], r.uniform(0.7, 1.45), soft=True, sec=1.1), 3600), r.uniform(-0.95, 0.95)), at, 0.34 * k * r.uniform(0.4, 1))
    # Далеко: зал шире, верх мягче.
    x = wet(lp(m.x, 5200, 2), HALL, 0.5, tail=False)[:n]
    return x / (np.abs(x).max() + 1e-9)


def clang(i, k=1.0):
    """Сталь о сталь: сухой щелчок, звон лезвия, нота."""
    m = Mix(2.2)
    m.add(hp(noise(0.006) * decay(n_of(0.006), 0.004)[:, None], 2500), 0, 1.3)
    m.add(rec('metal/clink%s.wav' % ['1_0', '2', '3'][i % 3], [1.0, 0.92, 0.7][i % 3]), 0, 0.8)
    m.add(rec('sfx2/sfx100v2_metal_hit_0%d.ogg' % (1 + i % 2), 1.3 - 0.12 * i), 0, 0.7)
    m.add(rec('rpgpack/metal-ringing.wav', [1.25, 1.1, 0.8][i % 3], soft=True), 0.004, 0.5)
    m.add(rec('rpg/blade_0%d.ogg' % (1 + i % 3), 1.0), 0, 0.5)
    m.add(sub(0.3, 240, 80, 0.16, 2, 0.02), 0, 0.7)
    return m.x * k


def thunk(i, deep=1.0):
    """Клинок входит: в дерево и медь или в песок."""
    m = Mix(1.6)
    m.add(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + i % 3), 0.86), 0, 0.9)
    m.add(rec('rpg/blade_0%d.ogg' % (1 + i % 3), 0.72), 0, 0.6)
    m.add(rec('metal/thud%d.wav' % (2 + i % 2), 0.9), 0, 0.6)
    m.add(sub(0.5, 170, 44, 0.3 * deep, 2.2, 0.03), 0, 1.0 * deep)
    # Лезвие ещё дрожит.
    t = np.arange(n_of(0.6)) / SR
    m.add(np.sin(2 * np.pi * (210 + 30 * i) * t) * np.sin(2 * np.pi * 27 * t) * decay(len(t), 0.3), 0.01, 0.22)
    return m.x


@sound
def fx_arena():
    """Арена ждёт, 9 с по кругу: гул трибун, огонь жаровен, барабан раз в такт, ветер перед грозой."""
    s = 9.0
    n = n_of(s)
    t = np.arange(n) / SR
    f = np.fft.rfftfreq(n, 1 / SR)

    def band(mid, wide, seed):
        x = np.random.default_rng(seed).standard_normal((n, 2))
        y = np.fft.irfft(np.fft.rfft(x, axis=0) * np.exp(-(((np.log(np.maximum(f, 1)) - np.log(mid)) / wide) ** 2))[:, None], n, axis=0)
        return y / np.sqrt((y ** 2).mean())

    slow = (0.65 + 0.35 * np.sin(2 * np.pi * t / s * 2))[:, None]
    out = band(110, 0.5, 1) * 0.3 + band(620, 0.45, 2) * 0.16 * slow + band(1150, 0.35, 3) * 0.07 * (1.3 - slow)
    r = np.random.default_rng(5)

    def put(x, at, g):
        idx = (n_of(at % s) + np.arange(len(x))) % n
        for c in (0, 1):
            np.add.at(out, (idx, c), x[:, c] * g)

    # Треск огня.
    for _ in range(210):
        k = n_of(r.uniform(0.002, 0.012))
        put(pan(hp(r.standard_normal((k, 2)), 1500)[:, 0] * decay(k, 0.006), r.uniform(-0.9, 0.9)), r.uniform(0, s), r.uniform(0.04, 0.22))
    for i in range(8):
        put(F.stereo(lp(timpani(73.4 if i % 4 else 55.0, 1.4), 420)), i * s / 8 + 0.02, 0.8 if i % 4 == 0 else 0.42)
        if i % 4 == 3:
            put(F.stereo(lp(timpani(73.4, 0.8), 500)), i * s / 8 + s / 16, 0.34)
    for _ in range(16):
        put(pan(lp(rec(BEASTS[r.integers(len(BEASTS))], r.uniform(0.7, 1.2), soft=True, sec=1.0), 1500), r.uniform(-1, 1)), r.uniform(0, s), r.uniform(0.05, 0.13))
    return out / np.abs(out).max() * F.db(-9)


DROPS = [0.62 + k * 0.075 for k in range(14)]


@sound
def fx_rain():
    """Мечи падают с неба: свист, удар, свист, удар — всё ниже. Потом разом выходят из песка. Старт на 0,3 с."""
    m = Mix(3.4)
    m.add(crowd(2.2, [(0, 0), (0.35, 0.6), (0.9, 1), (1.6, 0.4), (2.2, 0)], 34, 511), 0, 0.5)
    r = np.random.default_rng(512)
    for k, d in enumerate(DROPS):
        at, p = d - 0.3, r.uniform(-0.8, 0.8)
        m.add(pan(whoosh(0.13, 5200, 900, 0.9, 0.7, 513 + k), p), max(0, at - 0.12), 0.34)
        x = thunk(k, 0.7)
        m.add(pan(F.rate(x, 1.18 - k * 0.018), p * 0.7), at, 0.42 + (k % 4 == 0) * 0.3)
        m.add(pan(rec('brk/bfh1_rock_falling_0%d.ogg' % (1 + k % 8), 1.5, sec=0.35), p), at, 0.18)
    # Ожили: четырнадцать клинков тянет вверх.
    for k in range(7):
        m.add(pan(rec('rpgpack/sword-unsheathe%s.wav' % ['', '2', '3', '4', '5'][k % 5], 0.9 + 0.06 * k, soft=True), -0.8 + k * 0.26), 1.62 + k * 0.06, 0.26)
    m.add(shimmer(0.7, notes('D5 A5 D6 F#6'), 26, 531), 1.7, 0.16)
    return finish(wet(drive(m.x, 1.2), HALL, 0.28), -1.2, -13, 0.7)


def parry(i):
    """Встречный удар: сталь, миг, меч кувыркается, входит в сундук — и трибуны ревут."""
    m = Mix(3.2)
    m.add(clang(i), 0, 1.15)
    m.add(whoosh(0.1, 900, 6500, 0.35, 1, 541 + i), 0, 0.7)
    for j in range(3):
        m.add(pan(whoosh(0.075, 700, 3600, 0.5, 0.8, 551 + i * 5 + j), [-0.5, 0.5, 0][i] * (1 - j / 3)), 0.05 + j * 0.055, 0.55)
    d = 0.222 + i * 0.012
    m.add(thunk(i, 1.0 + i * 0.25), d, 1.15)
    m.add(rec('bang/bang_0%d.ogg' % (2 + i), 0.95 - i * 0.08), d, 0.5 + i * 0.16)
    m.add(sub(0.8, 180, 40 - i * 3, 0.5 + i * 0.12, 2.2, 0.035), d, 0.9 + i * 0.2)
    m.add(crowd(2.2, [(0, 0), (0.12, 0.7), (0.4, 1), (0.9, 0.5), (2.2, 0)], 40 + i * 14, 561 + i), d + 0.05, 0.42 + i * 0.1)
    for j, k in enumerate([('D4', 'A4'), ('F#4', 'D5'), ('A4', 'F#5')][i]):
        m.add(pan(bell(F.N[k], 2.4, 1.0), j - 0.5), d + j * 0.014, 0.4)
    return finish(wet(drive(m.x, 1.35), HALL, 0.28), -0.8, [-11.5, -10.5, -9.5][i], 0.7)


for _i in range(3):
    F.SOUNDS['fx-hit-%d' % (_i + 1)] = (lambda i: lambda: parry(i))(_i)


@sound
def fx_storm():
    """Буря клинков секунду набирает обороты, встаёт как вкопанная; сердце, тонкий звон; все клинки разом — и обрыв. 2,2 с."""
    s = 2.2
    n = n_of(s)
    m = Mix(s)
    at, step, k = 0.0, 0.17, 0
    while at < 1.0:
        g = 0.35 + at * 0.7
        m.add(pan(whoosh(max(0.06, step * 1.25), 420 + 500 * at, 2600 + 3600 * at, 0.5, 0.8, 571 + k), np.sin(k * 1.9)), at, g)
        if k % 3 == 2:
            m.add(pan(clang(k % 3, 0.5), np.cos(k * 1.3)), at, 0.16 + 0.24 * at)
        at += step
        step, k = max(0.045, step * 0.87), k + 1
    m.add(lp(noise(1.05), 210, 2) * (np.linspace(0, 1, n_of(1.05)) ** 2)[:, None] * 5, 0, 0.6)
    # Стоп.
    m.add(clang(1, 0.8), 1.04, 0.5)
    m.add(sub(0.35, 120, 40, 0.2, 2, 0.03), 1.04, 0.8)
    t = np.arange(n_of(0.92)) / SR
    m.add(pan((np.sin(2 * np.pi * 1760 * t) + 0.6 * np.sin(2 * np.pi * 1864.7 * t) + 0.4 * np.sin(2 * np.pi * 3520 * t)) * (t / 0.92) ** 1.5, 0), 1.04, 0.1)
    for b in (1.24, 1.38, 1.66, 1.8):
        m.add(sub(0.2, 72, 44, 0.13, 1.6, 0.03), b, 0.9)
    # Удар в одну точку.
    m.add(whoosh(0.24, 700, 9500, 0.96, 1, 599), 1.95, 1.7)
    for j in range(5):
        m.add(pan(rec('rpgpack/sword-unsheathe%s.wav' % ['', '2', '3', '4', '5'][j], 1.5, soft=True, sec=0.22), -0.8 + j * 0.4), 1.96, 0.5)
    m.x *= env(n, [(0, 0.4), (0.3, 0.8), (1.04, 1), (2.185, 1), (2.195, 0), (s, 0)])[:, None]
    return finish(drive(m.x, 1.3), -1.2, -11, 0.004)


@sound
def fx_boom():
    """Все клинки в одной точке: удар по стали, пушка, помост разлетается, осколки звенят о песок."""
    m = Mix(5)
    m.add(hp(noise(0.012) * decay(n_of(0.012), 0.008)[:, None], 1000, 2), 0, 1.2)
    for nm, r, g in [('bang/cannon_02.ogg', 0.58, 1.0), ('bang/bang_01.ogg', 0.7, 0.8), ('sfx1/gong_01.ogg', 0.62, 0.55), ('sfx1/slam_02.ogg', 0.6, 0.6), ('brk/bfh1_wood_breaking_02.ogg', 0.72, 0.8), ('brk/bfh1_rock_breaking_01.ogg', 0.66, 0.9)]:
        m.add(rec(nm, r), 0, g)
    m.add(clang(0), 0, 0.9), m.add(clang(2), 0.01, 0.9)
    m.add(sub(2.4, 200, 30, 1.4, 2.6, 0.05), 0, 1.6)
    r = np.random.default_rng(601)
    for j in range(22):
        nm = ['metal/clink1_0.wav', 'metal/clink2.wav', 'brk/bfh1_metal_falling_0%d.ogg' % (1 + j % 5), 'brk/bfh1_rock_falling_0%d.ogg' % (1 + j % 8), 'brk/bfh1_wood_falling_0%d.ogg' % (1 + j % 2)][j % 5]
        m.add(pan(rec(nm, r.uniform(0.8, 1.5), sec=0.8), r.uniform(-0.9, 0.9)), 0.24 + r.gamma(2.2, 0.24), r.uniform(0.08, 0.26))
    m.add(crowd(2.0, [(0, 0), (0.12, 1), (0.5, 0.6), (2.0, 0)], 30, 602), 0.05, 0.35)
    x = wet(drive(m.x, 1.7), HALL, 0.32)
    x *= env(len(x), [(0, 1), (0.28, 1), (0.6, 0.48), (1.5, 0.24), (len(x) / SR, 0)])[:, None]
    return finish(x, -0.2, -6, 0.9)


@sound
def fx_plant():
    """Мечи вонзаются в песок дробью, навстречу падает свист. Герой приземлится на 0,66 с."""
    m = Mix(1.5)
    r = np.random.default_rng(611)
    for k in range(14):
        p = (k % 2 * 2 - 1) * (0.9 - k * 0.05)
        m.add(pan(F.rate(thunk(k, 0.8), 1.25 - k * 0.03), p), 0.04 + k * 0.034, 0.5 + 0.02 * k)
        m.add(pan(rec('rpg/blade_0%d.ogg' % (1 + k % 3), 1.3 + r.uniform(-0.1, 0.1)), p), 0.04 + k * 0.034, 0.16)
    m.add(whoosh(0.64, 260, 5200, 0.98, 0.9, 612), 0.02, 0.8)
    m.x *= env(len(m.x), [(0, 1), (0.655, 1), (0.8, 0.5), (1.5, 0)])[:, None]
    return finish(wet(m.x, HALL, 0.2), -2, -13, 0.3)


@sound
def fx_land():
    """Приземлился: молния, удар, ток бежит по мечам, арена взрывается рёвом."""
    m = Mix(4.6)
    m.add(thunder(2.6, 1.0, 621), 0, 0.95)
    m.add(rec('sfx1/slam_02.ogg', 0.62), 0, 0.9)
    m.add(rec('bang/bang_01.ogg', 0.75), 0, 0.7)
    m.add(sub(1.6, 190, 32, 1.0, 2.5, 0.045), 0, 1.5)
    n = n_of(1.7)
    t = np.arange(n) / SR
    r = np.random.default_rng(622)
    # Ток: пила 100 Гц, рвётся случайными разрядами.
    gate = np.interp(t, np.linspace(0, 1.7, 60), (r.uniform(0, 1, 60) > 0.42) * r.uniform(0.3, 1, 60))
    buzz = hp(sum(np.sin(2 * np.pi * 98 * h * t + h * h) / h ** 0.6 for h in range(1, 60)), 600) * gate * np.exp(-t * 1.5)
    m.add(F.stereo(buzz / np.abs(buzz).max(), 0.6), 0.03, 0.3)
    for k in range(9):
        m.add(pan(rec('rpgpack/metal-ringing.wav', r.uniform(1.2, 1.9), soft=True, sec=0.7), r.uniform(-0.9, 0.9)), 0.05 + k * 0.05, 0.12)
    m.add(crowd(3.6, [(0, 0), (0.2, 0.5), (0.6, 1), (1.7, 0.8), (3.6, 0)], 110, 623), 0.12, 0.62)
    x = wet(drive(m.x, 1.5), HALL, 0.3)
    return finish(x, -0.4, -9, 1.0)


if __name__ == '__main__':
    F.run()
