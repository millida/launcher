"""Звуки идеи «Край»: дракон, кристаллы, разлом. Те же записи и инструменты, что в forge.py.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/end.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import CAVE, HALL, ROOM, SR, Mix, N, bell, bp, brass, choir, chord, decay, drive, env, finish, growl, harp, hp, lp, n_of, noise, notes, pan, rate, rec, shimmer, sound, sub, sweep_lp, tape, thunder, whoosh, wet

F.SOUNDS.clear()


@sound
def end_void():
    """Подложка бездны, 9 с по кругу: низкий ветер, стекло вдали, хор на грани слышимости."""
    s = 9.0
    n = n_of(s)
    m = Mix(s)
    r = np.random.default_rng(2)
    f = np.fft.rfftfreq(n, 1 / SR)

    def band(lo, hi, seed):
        x = np.random.default_rng(seed).standard_normal((n, 2))
        return np.fft.irfft(np.fft.rfft(x, axis=0) * np.exp(-(((np.log(np.maximum(f, 1)) - np.log((lo * hi) ** 0.5)) / (np.log(hi / lo) / 2)) ** 2))[:, None], n, axis=0)

    t = np.arange(n) / SR
    slow = (0.65 + 0.35 * np.sin(2 * np.pi * t / s * 2))[:, None]
    m.x += band(50, 160, 1) * 9 * slow + band(300, 900, 3) * 1.3 * (1.3 - slow) + band(2500, 6000, 5) * 0.16 * slow
    for hz, a in [(73.44, 0.5), (110.0, 0.3), (146.89, 0.2), (174.67, 0.12)]:
        hz = round(hz * s) / s
        m.x += pan(sum(np.sin(2 * np.pi * hz * h * t + h) / h ** 2 for h in range(1, 6)) * (0.7 + 0.3 * np.sin(2 * np.pi * t / s + hz)), np.sin(hz)) * a * 0.5
    del r
    return m.x / np.abs(m.x).max() * F.db(-9)


def wing(big, seed):
    """Взмах: воздух под перепонкой, хлопок кожи, низ."""
    m = Mix(1.2)
    m.add(whoosh(0.62, 70, 420, 0.42, 1.0, seed), 0, 1.5 * big)
    m.add(whoosh(0.5, 300, 1500, 0.4, 0.9, seed + 3), 0.03, 0.4 * big)
    m.add(lp(rec('rpgpack/cloth-heavy.wav', 0.55, soft=True), 2600), 0.14, 0.9)
    m.add(rec('rpgpack/cloth.wav', 0.42, soft=True), 0.2, 0.35)
    m.add(sub(0.5, 74, 34, 0.4, 1.5, 0.08), 0.2, 0.8 * big)
    return finish(wet(m.x, CAVE, 0.3), -2, -13, 0.25)


for _i in range(3):
    F.SOUNDS['end-wing-%d' % (_i + 1)] = (lambda i: lambda: wing([1.2, 1.0, 0.85][i], 60 + i * 7))(_i)


@sound
def end_call():
    """Далёкий зов: дракон прошёл мимо."""
    m = Mix(3)
    g = growl(1.2, 92, 58, 19, 3) * env(n_of(1.2), [(0, 0), (0.18, 1), (0.7, 0.7), (1.2, 0)])
    m.add(F.stereo(lp(g, 1500), 1), 0, 0.8)
    m.add(rate(rec('rpg/creature_roar_03.ogg', 0.7, soft=True), 0.8), 0.02, 0.5)
    return finish(wet(m.x, HALL, 0.9, 0.6), -4, -17, 0.6)


@sound
def end_roar():
    """Рёв из разлома: три горла разом, рвётся в конце, хвост уходит в бездну."""
    m = Mix(3.6)
    e = env(n_of(1.75), [(0, 0), (0.07, 1), (0.9, 0.95), (1.35, 0.7), (1.75, 0)])
    m.add(F.stereo(growl(1.75, 118, 74, 31, 7) * e, 0.8), 0, 0.9)
    m.add(F.stereo(growl(1.75, 236, 128, 43, 9) * e, 1), 0.02, 0.5)
    m.add(F.stereo(hp(growl(1.5, 420, 190, 57, 11), 500) * env(n_of(1.5), [(0, 0), (0.1, 1), (0.7, 0.8), (1.5, 0)]), 1), 0.05, 0.42)
    m.add(rec('rpg/creature_roar_02.ogg', 0.62, soft=True), 0, 0.9)
    m.add(rec('rpg/creature_roar_03.ogg', 0.8, soft=True), 0.12, 0.8)
    m.add(rec('rpgpack/giant2.wav', 0.55, soft=True), 0.05, 0.6)
    m.add(bp(noise(1.6), 900, 5200, 1) * env(n_of(1.6), [(0, 0), (0.12, 0.5), (0.8, 0.6), (1.6, 0)])[:, None], 0.04, 0.35)
    m.add(sub(1.6, 70, 36, 1.4, 1.6, 0.5), 0.0, 0.7)
    return finish(wet(drive(m.x, 1.8), HALL, 0.55), -0.8, -9, 0.8)


def zap(i):
    """Луч зажёгся: разряд бежит вниз и упирается в сундук."""
    m = Mix(1)
    n = n_of(0.3)
    t = np.arange(n) / SR
    hz = [520, 620, 780][i] * (1 + 1.6 * (t / 0.3) ** 2)
    x = np.sin(2 * np.pi * np.cumsum(hz) / SR) + 0.6 * np.sin(2 * np.pi * np.cumsum(hz * 1.51) / SR)
    m.add(F.stereo(x * env(n, [(0, 0), (0.24, 0.7), (0.3, 0)]), 1), 0, 0.22)
    m.add(whoosh(0.3, 800, 6000, 0.9, 1, 80 + i), 0, 0.5)
    m.add(bell(N['A4'] * [1, 1.122, 1.335][i], 0.6, 1.2), 0.28, 0.4)
    m.add(sub(0.3, 140, 60, 0.2, 1.6, 0.03), 0.28, 0.5)
    return finish(wet(m.x, HALL, 0.35), -5, -20, 0.2)


for _i in range(3):
    F.SOUNDS['end-zap-%d' % (_i + 1)] = (lambda i: lambda: zap(i))(_i)


@sound
def end_arrow():
    """Стрела: тетива и свист к цели, ровно десятая доля секунды."""
    m = Mix(0.3)
    m.add(harp(196, 0.2, 0.2), 0, 0.6)
    m.add(whoosh(0.13, 1500, 7000, 0.8, 1, 91), 0, 0.9)
    return finish(m.x, -4, -18, 0.05)


def crystal(i):
    """Кристалл: разрыв, стекло трёх размеров, низ, звон ноты — выше с каждым; луч гаснет вниз."""
    m = Mix(3.2)
    k = [0.8, 1.0, 1.25][i]
    m.add(hp(noise(0.012) * decay(n_of(0.012), 0.008)[:, None], 1500), 0, 1.0)
    m.add(rec('bang/bang_02.ogg', 0.8 - i * 0.07), 0, 0.8 * k)
    m.add(rec('bang/cannon_04.ogg', 0.95 - i * 0.1), 0, 0.8 * k)
    m.add(sub(0.9, 190, 40 - i * 3, 0.6 + i * 0.15, 2.2, 0.035), 0, 1.0 * k)
    for j, (nm, r) in enumerate([('brk/bfh1_glass_breaking_01.ogg', 0.8), ('brk/bfh1_glass_breaking_03.ogg', 0.95), ('sfx1/glass_01.ogg', 0.7), ('brk/bfh1_glass_breaking_05.ogg', 1.15), ('brk/bfh1_glass_falling_02.ogg', 0.9)]):
        m.add(pan(rec(nm, r), [-0.6, 0.6, 0, -0.3, 0.5][j]), [0, 0.006, 0.0, 0.05, 0.24][j], [0.6, 0.55, 0.5, 0.4, 0.3][j])
    note = [N['D5'], N['F#5'], N['A5']][i]
    for h, (f, g) in enumerate([(1, 0.6), (1.5, 0.3), (2, 0.35), (3, 0.16)]):
        m.add(pan(bell(note * f, 2.2, 1.3), (-1) ** h * 0.5), 0.004, g)
    # Луч умирает: тон падает.
    n = n_of(0.5)
    t = np.arange(n) / SR
    m.add(F.stereo(np.sin(2 * np.pi * np.cumsum(640 * np.exp(-t * 6)) / SR) * decay(n, 0.5), 1), 0.02, 0.22)
    m.add(rec('brk/bfh1_rock_breaking_01.ogg', 0.75), 0.03, 0.4)
    for j in range(5):
        m.add(pan(rec('brk/bfh1_rock_falling_0%d.ogg' % (2 + j), 0.85 + j * 0.06), (-1) ** j * 0.6), 0.35 + j * 0.16, 0.12)
    m.add(shimmer(0.9, [note, note * 1.25, note * 1.5, note * 2], 26, 90 + i, up=False), 0.05, 0.25)
    return finish(wet(drive(m.x, 1.35), HALL, 0.32), -0.8, [-11.5, -10.5, -9.5][i], 0.6)


for _i in range(3):
    F.SOUNDS['end-crystal-%d' % (_i + 1)] = (lambda i: lambda: crystal(i))(_i)


@sound
def end_rift():
    """Разлом раскрывается: земля гудит, диссонанс хора ползёт вверх. 3,2 с."""
    s = 3.2
    m = Mix(s)
    up = [(0, 0), (0.5, 0.4), (2.4, 1), (3.1, 0.7), (3.2, 0)]
    chord(m, 'D2 Eb2 A2 Bb2 D3', 0, s, choir_g=0.9, brass_g=0.5, vowel='o', seed=101, swell=up)
    m.add(lp(noise(s), 120, 2) * env(n_of(s), up)[:, None] * 5, 0, 0.9)
    m.add(whoosh(s, 90, 900, 0.85, 1.2, 103), 0, 0.8)
    m.add(thunder(2.4, 1.2, 105), 0.05, 0.35)
    return finish(sweep_lp(wet(m.x, HALL, 0.35, tail=False), 500, 7000, 1.2), -2, -14, 0.05)


@sound
def end_dive():
    """Пике: ветер в перепонках растёт и обрывается за 90 мс до удара. 1,5 с, играет с конца."""
    s = 1.5
    n = n_of(s)
    t = np.arange(n) / SR
    m = Mix(s)
    m.add(whoosh(s - 0.09, 200, 5200, 0.97, 1.1, 111), 0, 1.0)
    hz = 90 * (2 ** ((t / s) ** 2 * 2.6))
    m.add(F.stereo(sum(np.sin(2 * np.pi * np.cumsum(hz * d) / SR + d) for d in (1, 1.01, 1.5, 2.02)) * (t / s) ** 2.2, 1), 0, 0.22)
    m.add(F.stereo(growl(s, 60, 150, 24, 113) * (t / s) ** 1.6, 0.6), 0, 0.4)
    m.x *= env(n, [(0, 0.2), (s - 0.1, 1), (s - 0.088, 0), (s, 0)])[:, None]
    return finish(m.x, -2, -13, 0.004)


@sound
def end_boom():
    """Остров рвётся: взрыв, пасть захлопнулась на сундуке, земля трещит, камни уходят в пустоту."""
    m = Mix(5.4)
    c = noise(0.016) * decay(n_of(0.016), 0.01)[:, None]
    m.add(hp(c, 1000, 2), 0, 1.4)
    for nm, r, g in [('bang/shot_02.ogg', 0.8, 0.7), ('bang/cannon_04.ogg', 0.7, 1.0), ('bang/bang_01.ogg', 0.66, 0.9), ('bang/cannon_01.ogg', 0.5, 1.0), ('sfx2/sfx100v2_metal_hit_01.ogg', 0.6, 0.8), ('sfx1/slam_02.ogg', 0.6, 0.8), ('brk/bfh1_wood_breaking_01.ogg', 0.7, 0.5)]:
        m.add(rec(nm, r), 0, g)
    m.add(rec('chunky/a.mp3', 0.85, sec=4), 0, 1.0)
    m.add(sub(2.6, 230, 30, 1.6, 2.8, 0.045), 0, 1.6)
    m.add(thunder(3, 1.6, 121), 0, 0.6)
    x = wet(drive(m.x, 2.0), HALL, 0.32)
    # Время вязнет: всё уходит под воду, потом возвращается осыпью.
    x *= env(len(x), [(0, 1), (0.3, 1), (0.55, 0.4), (1.3, 0.2), (len(x) / SR, 0)])[:, None]
    q = Mix(5.4)
    q.x += np.pad(x, ((0, max(0, len(q.x) - len(x))), (0, 0)))[:len(q.x)]
    rock = Mix(1.6)
    r = np.random.default_rng(5)
    for k in range(26):
        nm = ['brk/bfh1_rock_breaking_0%d.ogg' % (1 + k % 3), 'brk/bfh1_rock_falling_0%d.ogg' % (1 + k % 9), 'rpg/stones_0%d.ogg' % (1 + k % 4)][k % 3]
        rock.add(pan(rec(nm, r.uniform(0.45, 0.8)), r.uniform(-0.9, 0.9)), r.uniform(0, 0.9) ** 1.4, r.uniform(0.25, 0.6))
    q.add(wet(sweep_lp(tape(rock.x, 1.2, 0.32), 9000, 900, 0.7), HALL, 0.35), 0.1, 1.0)
    q.add(sub(3, 46, 25, 3, 1.5, 0.6) * env(n_of(3), [(0, 0), (0.3, 1), (3, 0.3)]), 0.25, 0.6)
    q.add(wet(F.lp(rec('sfx1/gong_01.ogg', 0.36), 1800), HALL, 0.5), 0, 0.7)
    return finish(q.x, -0.1, -5.2, 0.9)


@sound
def end_after():
    """После взрыва: звон в ушах, пустота, далёкие камни. Потом столб света — чистая квинта снизу вверх."""
    s = 3.0
    n = n_of(s)
    t = np.arange(n) / SR
    m = Mix(s + 1)
    m.add(F.stereo(np.sin(2 * np.pi * 4186 * t) * env(n, [(0, 0), (0.05, 0.5), (1.2, 0.12), (2.2, 0)]), 1), 0, 0.12)
    swell = [(0, 0), (0.9, 0.15), (2.2, 1), (2.9, 0.4), (3.0, 0)]
    chord(m, 'D3 A3 D4 A4', 0, s, choir_g=0.8, vowel='o', seed=131, swell=swell)
    chord(m, 'D5 A5', 0.4, s - 0.4, choir_g=0.35, vowel='a', seed=133, swell=[(0, 0), (1.8, 1), (2.6, 0)])
    for j in range(7):
        m.add(pan(rec('brk/bfh1_rock_falling_0%d.ogg' % (3 + j % 6), 0.7), (-1) ** j * 0.8), 0.2 + j * 0.23, 0.05)
    m.add(shimmer(2.2, notes('D5 A5 D6 A6 D7'), 40, 135), 0.7, 0.14)
    return finish(wet(m.x, HALL, 0.5), -4, -18, 0.5, 0.02)


@sound
def end_unfold():
    """Крылья раскрылись: рывок ткани, удар воздуха, искры."""
    m = Mix(1.8)
    m.add(whoosh(0.34, 180, 1500, 0.75, 1, 141), 0, 1.0)
    m.add(rec('rpgpack/cloth-heavy.wav', 0.7, soft=True), 0.16, 0.8)
    m.add(rec('rpgpack/cloth.wav', 0.6, soft=True), 0.22, 0.5)
    m.add(sub(0.5, 120, 44, 0.36, 1.8, 0.04), 0.3, 0.9)
    m.add(shimmer(0.7, notes('D6 F#6 A6 D7'), 26, 143), 0.3, 0.25)
    return finish(wet(m.x, HALL, 0.3), -2, -13, 0.4)


if __name__ == '__main__':
    F.run()
