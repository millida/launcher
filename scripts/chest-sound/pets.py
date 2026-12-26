"""Звуки «Питомцев»: ночная поляна, возня в ящике, нос, лапы, глаза, стая, прыжок. Инструменты — forge.py.

  uv run --with numpy --with scipy --with soundfile scripts/chest-sound/pets.py <папка с записями> [имена…]
"""
import numpy as np

import forge as F
from forge import HALL, ROOM, SR, Mix, bell, bp, decay, drive, env, finish, hp, lp, n_of, noise, notes, pan, rec, shimmer, sound, sub, whoosh, wet

F.SOUNDS.clear()


def yip(hz, sec, up=1.35, rough=0.0, seed=0):
    """Тявканье: короткий голос с дугой вверх-вниз и зубами на конце."""
    n = n_of(sec)
    t = np.arange(n) / SR
    k = t / sec
    f = hz * (1 + (up - 1) * np.sin(np.pi * np.clip(k * 1.25, 0, 1)))
    ph = np.cumsum(f) / SR
    x = sum(np.sin(2 * np.pi * h * ph) / h ** 1.1 for h in range(1, 10))
    if rough:
        x *= 1 - rough * 0.5 + rough * 0.5 * np.sign(np.sin(2 * np.pi * 63 * t))
    x = bp(x, 480, 1500, 1) + 0.5 * bp(x, 1900, 3600, 1) + 0.12 * bp(np.random.default_rng(seed).standard_normal(n), 2500, 6000, 1)
    return x * env(n, [(0, 0), (0.008, 1), (sec * 0.55, 0.8), (sec, 0)])


def scratch(count, step, seed, gain=1.0):
    """Когти по доске."""
    r = np.random.default_rng(seed)
    m = Mix(count * step + 0.2)
    for j in range(count):
        n = n_of(r.uniform(0.03, 0.06))
        x = bp(r.standard_normal((n, 2)), 1400, 5200, 1) * env(n, [(0, 0), (0.004, 1), (n / SR, 0)])[:, None]
        m.add(x, j * step + r.uniform(0, 0.012), gain * r.uniform(0.6, 1))
        m.add(lp(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + j % 3), 1.7 + r.uniform(0, 0.3), sec=0.08), 2600), j * step, 0.22 * gain)
    return m.x


@sound
def pet_night():
    """Поляна, 9 с по кругу: сверчки, лёгкий ветер в листве, сова вдали."""
    s = 9.0
    n = n_of(s)
    t = np.arange(n) / SR
    f = np.fft.rfftfreq(n, 1 / SR)
    r = np.random.default_rng(501)

    def band(mid, wide, seed):
        x = np.random.default_rng(seed).standard_normal((n, 2))
        y = np.fft.irfft(np.fft.rfft(x, axis=0) * np.exp(-(((np.log(np.maximum(f, 1)) - np.log(mid)) / wide) ** 2))[:, None], n, axis=0)
        return y / np.sqrt((y ** 2).mean())

    out = band(260, 0.7, 1) * 0.16 * (0.7 + 0.3 * np.sin(2 * np.pi * t / s))[:, None] + band(3800, 0.5, 2) * 0.03

    def put(x, at, p, g):
        idx = (n_of(at) + np.arange(len(x))) % n
        a = (p + 1) * np.pi / 4
        np.add.at(out, (idx, 0), x * np.cos(a) * g)
        np.add.at(out, (idx, 1), x * np.sin(a) * g)

    for hz, p, every, ph in [(4300, -0.7, 0.75, 0.0), (4750, 0.6, 1.0, 0.33), (3900, 0.1, 1.5, 0.6)]:
        for j in range(int(s / every)):
            for q in range(4):
                m = n_of(0.028)
                put(np.sin(2 * np.pi * hz * np.arange(m) / SR) * np.hanning(m), ph + j * every + q * 0.045, p, 0.075)
    for at, hz in ((2.2, 392), (2.62, 349), (6.9, 392)):
        m = n_of(0.34)
        tt = np.arange(m) / SR
        put(np.sin(2 * np.pi * hz * tt + 0.4 * np.sin(2 * np.pi * 5 * tt)) * np.hanning(m), at, 0.75, 0.07)
    del r
    return out / np.abs(out).max() * F.db(-10)


@sound
def pet_scratch():
    """Кто-то скребётся, пауза, шмыгнул носом, ещё раз."""
    m = Mix(1.7)
    m.add(scratch(5, 0.062, 511), 0.1, 0.6)
    m.add(scratch(4, 0.055, 513), 0.72, 0.8)
    for at in (0.5, 0.58):
        m.add(bp(noise(0.06), 900, 3200, 1) * env(n_of(0.06), [(0, 0), (0.02, 1), (0.06, 0)])[:, None], at, 0.5)
    m.add(pan(yip(620, 0.16, 1.5, seed=515), 0.1), 1.08, 0.3)
    return finish(wet(m.x, ROOM, 0.45), -5, -19, 0.1)


def knock(i):
    """Удар по ящику и ответ изнутри: фыркнул — заворчал — и дюжина голосов разом."""
    m = Mix(2.6)
    m.add(hp(noise(0.008) * decay(n_of(0.008), 0.006)[:, None], 1600), 0, 0.9)
    m.add(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + i), 0.72), 0, 1.1)
    m.add(rec('brk/bfh1_wood_breaking_0%d.ogg' % (1 + i), 0.95, sec=0.4), 0.004, 0.4 + i * 0.1)
    m.add(sub(0.6, 170, 48, 0.42, 2.0, 0.03), 0, 1.0 + i * 0.1)
    # Крышка: петли скрипят вверх.
    n = n_of(0.24)
    t = np.arange(n) / SR
    creak = np.sign(np.sin(2 * np.pi * np.cumsum(70 + 120 * t / 0.24) / SR)) * np.hanning(n)
    m.add(F.stereo(bp(creak, 700, 2600, 1), 0.6), 0.14, 0.3)
    for j, hz in enumerate(notes(['D4 A4 D5', 'F#4 A4 D5', 'A4 D5 F#5 A5'][i])):
        m.add(pan(bell(hz, 2.0, 0.9), (j - 1) * 0.5), 0.004 + j * 0.02, 0.32)
    if i == 0:
        for at in (0.42, 0.5, 0.72):
            m.add(bp(noise(0.055), 1000, 3400, 1) * env(n_of(0.055), [(0, 0), (0.02, 1), (0.055, 0)])[:, None], at, 0.55)
        m.add(yip(700, 0.15, 1.6, seed=521), 0.86, 0.42)
    elif i == 1:
        m.add(scratch(5, 0.05, 523), 0.3, 0.7)
        m.add(yip(330, 0.42, 1.12, 0.8, 525), 0.52, 0.42)
        m.add(yip(820, 0.13, 1.5, seed=527), 0.98, 0.4)
    else:
        for j, (hz, at) in enumerate([(640, 0.2), (900, 0.27), (430, 0.33), (1150, 0.38), (760, 0.46), (520, 0.52)]):
            m.add(pan(yip(hz, 0.13, 1.45, 0.3 * (j % 2), 530 + j), (-1) ** j * 0.6), at, 0.34)
    return finish(wet(drive(m.x, 1.2), HALL, 0.22), -1.0, [-12, -11.2, -10.4][i], 0.5)


for _i in range(3):
    F.SOUNDS['pet-hit-%d' % (_i + 1)] = (lambda i: lambda: knock(i))(_i)


@sound
def pet_rattle():
    """Крышка захлопнулась — и ящик заходил ходуном, всё быстрее. 1,5 с."""
    s = 1.48
    stop = s - 0.08
    m = Mix(s)
    m.add(rec('sfx1/door_close_01.ogg', 0.8), 0, 0.9)
    at, step, j = 0.26, 0.17, 0
    while at < stop - 0.04:
        k = at / stop
        m.add(pan(rec('brk/bfh1_wood_hit_0%d.ogg' % (1 + j % 3), 0.75 + k * 0.5), (-1) ** j * 0.35), at, 0.45 + k * 0.6)
        m.add(sub(0.14, 120 + 90 * k, 52 + 20 * k, 0.1, 1.8, 0.02), at, 0.4 + 0.5 * k)
        if j % 2:
            m.add(pan(yip(500 + (j * 173) % 700, 0.11, 1.5, 0.3, 540 + j), np.sin(j)), at + 0.03, 0.2 + k * 0.2)
        at += step
        step = max(0.055, step * 0.87)
        j += 1
    m.add(whoosh(stop, 200, 5200, 0.985, 1.2, 551), 0, 0.7)
    m.x *= env(n_of(s), [(0, 1), (stop - 0.01, 1), (stop, 0), (s, 0)])[:, None]
    return finish(drive(m.x, 1.2), -1.5, -11.5, 0.004)


@sound
def pet_boom():
    """Крышку вышибло: доски, хлопок, лепестки."""
    m = Mix(3.6)
    m.add(hp(noise(0.012) * decay(n_of(0.012), 0.008)[:, None], 1200, 2), 0, 1.2)
    for nm, r, g in [('bang/cannon_04.ogg', 0.8, 0.8), ('bang/bang_01.ogg', 0.8, 0.7), ('brk/bfh1_wood_breaking_01.ogg', 0.62, 1.1), ('brk/bfh1_wood_breaking_03.ogg', 0.75, 0.9), ('sfx1/slam_02.ogg', 0.7, 0.5)]:
        m.add(rec(nm, r), 0, g)
    m.add(sub(1.6, 200, 36, 1.0, 2.4, 0.04), 0, 1.4)
    r = np.random.default_rng(561)
    for j in range(16):
        m.add(pan(rec('brk/bfh1_wood_falling_0%d.ogg' % (1 + j % 2), r.uniform(0.7, 1.2)), r.uniform(-0.9, 0.9)), 0.2 + r.gamma(2, 0.25), r.uniform(0.1, 0.3))
    m.add(shimmer(1.2, notes('D5 F#5 A5 D6 F#6'), 40, 563), 0.05, 0.24)
    x = wet(drive(m.x, 1.6), HALL, 0.28)
    x *= env(len(x), [(0, 1), (0.3, 1), (0.6, 0.55), (1.5, 0.3), (len(x) / SR, 0)])[:, None]
    return finish(x, -0.2, -6.5, 0.7)


@sound
def pet_run():
    """Стая мимо камеры: топот лап слева и справа, голоса пролетают; время вязнет и отпускает."""
    m = Mix(2.6)
    r = np.random.default_rng(571)
    for a in range(16):
        p, start = r.uniform(-0.95, 0.95), 0.05 + a * 0.028
        for j in range(12):
            at = start + j * 0.085 * (1 + 0.9 * np.exp(-((j - 5) / 2.5) ** 2))
            x = lp(noise(0.05, 1), 420 + 500 * (a % 3), 2) * decay(n_of(0.05), 0.04)
            m.add(pan(x, p), at, 0.9 * np.exp(-((at - 0.85) / 0.6) ** 2))
    for j, (hz, at, p) in enumerate([(620, 0.12, -0.5), (980, 0.3, 0.6), (420, 0.46, -0.8), (760, 0.66, 0.8), (1200, 0.82, -0.3), (540, 1.05, 0.7), (880, 1.25, -0.7)]):
        m.add(pan(yip(hz, 0.16, 1.5, 0.2 * (j % 3), 575 + j), p), at, 0.4)
    for at, p in ((0.55, -0.8), (0.75, 0.8), (1.0, -0.5)):
        m.add(pan(whoosh(0.4, 200, 1500, 0.5, 1, int(at * 100)), p), at, 0.6)
    m.add(rec('rpgpack/cloth.wav', 0.8, soft=True), 0.7, 0.4)
    return finish(wet(m.x, HALL, 0.2), -2.5, -13, 0.4)


@sound
def pet_land():
    """Герой приземлился в траву, вокруг радостно тявкнули."""
    m = Mix(2.2)
    m.add(sub(0.5, 130, 42, 0.34, 2.0, 0.035), 0, 1.1)
    m.add(lp(noise(0.3), 2600, 2) * decay(n_of(0.3), 0.18)[:, None], 0, 0.6)
    m.add(rec('imp/qubodupImpact/qubodupImpactStone.flac', 0.8), 0, 0.35)
    for j, (hz, at, p) in enumerate([(760, 0.2, -0.6), (1050, 0.29, 0.5), (560, 0.4, 0.8), (900, 0.52, -0.8), (1300, 0.6, 0.2)]):
        m.add(pan(yip(hz, 0.13, 1.6, 0.0, 590 + j), p), at, 0.3)
    m.add(shimmer(0.9, notes('D6 F#6 A6 D7'), 26, 597), 0.05, 0.22)
    return finish(wet(m.x, HALL, 0.25), -2, -13, 0.4)


if __name__ == '__main__':
    F.run()
