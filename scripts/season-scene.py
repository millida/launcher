#!/usr/bin/env python3
"""Сцена батл-паса: пиксельный зимний закат слоями (27.12.2026, «обнови его, в таком же стиле»).

Слои 360x190 «крупных» пикселей в public/season/pass/: небо с солнцем и лучами, облака, снежные пики, холмы с замком,
лес, передний снег, два полотна снегопада. На экране их увеличивает image-rendering: pixelated, двигается только фон.

Запуск: python3 scripts/season-scene.py
"""
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw

W, H = 360, 190
OUT = Path(__file__).resolve().parent.parent / 'public' / 'season' / 'pass'
OUT.mkdir(parents=True, exist_ok=True)
SUN = (287, 92)
BAYER = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]]


def rgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def dither(x, y):
    return (BAYER[y % 4][x % 4] + 0.5) / 16


def quiet(x, y):
    return y < 46 and x < 206


SKY = [rgb(c) for c in ['#0d0a2b', '#150f3d', '#22154f', '#341b60', '#4d226c', '#6d2b72', '#913a70', '#b84e67', '#dc6d5b', '#f39254', '#fdb95e', '#ffd985']]


def sky():
    rnd = random.Random(7)
    im = Image.new('RGB', (W, H))
    px = im.load()
    for y in range(H):
        for x in range(W):
            f = min(1, y / 128) ** 1.05 * (len(SKY) - 1)
            i = min(len(SKY) - 1, int(f) + (1 if f - int(f) > dither(x, y) else 0))
            c = SKY[i]
            d = math.hypot(x - SUN[0], (y - SUN[1]) * 1.25)
            # Ореол ступенями: плотный у солнца, к краю тает.
            g = max(0, 1 - d / 150) * 6
            g = (int(g) + (1 if g - int(g) > dither(x, y) else 0)) / 6
            c = mix(c, (255, 206, 120), g * 0.55)
            a = math.atan2(SUN[1] - y, x - SUN[0])
            # Под заголовком и счётом дней небо чистое: ни лучей, ни звёзд, ни облаков.
            if not quiet(x, y) and a > 0.05 and int((a + 0.06) / 0.19) % 2 == 0 and dither(x, y) < 0.5 * max(0, 1 - d / 210):
                c = mix(c, (255, 226, 160), 0.38)
            px[x, y] = c
    for _ in range(150):
        x, y = rnd.randrange(W), int(rnd.random() ** 1.6 * 78)
        if quiet(x, y) or math.hypot(x - SUN[0], y - SUN[1]) < 58:
            continue
        px[x, y] = mix(px[x, y], (255, 255, 255), 0.35 + rnd.random() * 0.6)
    for _ in range(9):
        x, y = rnd.randrange(214, W - 6), rnd.randrange(4, 44)
        for dx, dy, k in [(0, 0, 1), (1, 0, .55), (-1, 0, .55), (0, 1, .55), (0, -1, .55)]:
            px[x + dx, y + dy] = mix(px[x + dx, y + dy], (255, 246, 224), k)
    d = ImageDraw.Draw(im)
    for r, col in [(11, '#ffe39a'), (9, '#fff0c2'), (6, '#fffbe8')]:
        d.rectangle([SUN[0] - r, SUN[1] - r + 2, SUN[0] + r, SUN[1] + r - 2], fill=col)
        d.rectangle([SUN[0] - r + 2, SUN[1] - r, SUN[0] + r - 2, SUN[1] + r], fill=col)
    im.save(OUT / 'sky.png', optimize=True)


def clouds():
    """Длинные облака, низ подсвечен солнцем. Полотно замкнуто по ширине: едет по кругу без шва."""
    rnd = random.Random(19)
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    px = im.load()
    for cx, cy, n in [(40, 56, 58), (150, 66, 44), (214, 78, 70), (318, 52, 52), (100, 84, 40), (286, 92, 46)]:
        for row in range(5):
            w = n * [0.35, 0.7, 1, 0.86, 0.5][row]
            x0 = cx - w / 2 + rnd.randint(-5, 5)
            for k in range(int(w)):
                x, y = int(x0 + k) % W, cy + row
                lit = row >= 3
                c = rgb('#ffb27a') if lit else rgb(['#5a2f78', '#6b3780', '#84437f'][row])
                edge = min(k, w - k) / 9
                if edge < 1 and edge < dither(x, y):
                    continue
                px[x, y] = c + (210 if lit else 190,)
    im.save(OUT / 'clouds.png', optimize=True)


def heights(seed, base, amp, peaks):
    """Острые пики: сумма треугольников разной высоты, край ступеньками."""
    rnd = random.Random(seed)
    pts = [(rnd.randrange(-20, W + 20), amp * (0.45 + rnd.random() * 0.55), 26 + rnd.random() * 46) for _ in range(peaks)]
    out = []
    jag = 0
    for x in range(W):
        if x % 2 == 0:
            jag = rnd.choice([-1, 0, 0, 1])
        out.append(int(base - max([h * (1 - abs(x - p) / w) for p, h, w in pts if abs(x - p) < w] or [0]) + jag))
    return out, pts


def mountains(name, seed, base, amp, peaks, body, shade, snow, snow_lit, cap):
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    px = im.load()
    ys, _ = heights(seed, base, amp, peaks)
    for x in range(W):
        slope = ys[min(W - 1, x + 3)] - ys[max(0, x - 3)]
        # Солнце справа: правые склоны светлые, левые в тени.
        lit = slope > 0 if x < SUN[0] + 30 else slope < 0
        depth = max(0, (base - ys[x]) * cap)
        for y in range(ys[x], H):
            k = y - ys[x]
            if k < depth * (0.72 + 0.4 * ((x * 5 + y * 3) % 7) / 7):
                c = snow_lit if lit else snow
            else:
                c = body if lit else shade
                c = mix(c, rgb('#ffab6b'), 0.16 * max(0, 1 - (H - y) / 70)) if dither(x, y) < 0.5 else c
            px[x, y] = c + (255,)
    im.save(OUT / name, optimize=True)
    return ys


def castle(d, x0, g):
    wall, dark, lit, roof = '#2b1a45', '#1f1236', '#ffcf6b', '#e9d9f4'
    d.rectangle([x0, g - 14, x0 + 44, g + 6], fill=wall)
    d.rectangle([x0, g - 14, x0 + 12, g + 6], fill=dark)
    for tx, tw, th in [(x0 - 4, 10, 27), (x0 + 15, 12, 38), (x0 + 38, 10, 24)]:
        d.rectangle([tx, g - th, tx + tw, g + 6], fill=wall)
        d.rectangle([tx, g - th, tx + 3, g + 6], fill=dark)
        for k in range(tw // 2 + 2):
            d.rectangle([tx - 1 + k, g - th - 1 - k * 2, tx + tw + 1 - k, g - th - k * 2], fill=roof if k < 4 else '#bfa6dc')
    for k in range(x0 + 7, x0 + 38, 4):
        d.rectangle([k, g - 16, k + 1, g - 15], fill=roof)
    for wx, wy in [(x0 + 20, g - 30), (x0 + 24, g - 30), (x0, g - 19), (x0 + 42, g - 17), (x0 + 30, g - 8), (x0 + 11, g - 8), (x0 + 21, g - 18)]:
        d.rectangle([wx, wy, wx + 1, wy + 2], fill=lit)
    d.rectangle([x0 + 19, g - 5, x0 + 24, g + 6], fill='#ffb24d')
    d.rectangle([x0 + 21, g - 57, x0 + 21, g - 50], fill=wall)
    d.rectangle([x0 + 22, g - 57, x0 + 27, g - 54], fill='#ff6b5a')


def fir(d, x, g, h, dark, mid, snow):
    d.rectangle([x, g - 3, x + 1, g + 2], fill=dark)
    tiers = max(3, h // 6)
    for k in range(tiers):
        top = g - h + round(k * (h - 3) / tiers)
        rows = max(3, (h - 3) // tiers + 2)
        for r in range(rows):
            w = round((k * 0.75 + r / rows * 1.6) * h / (tiers * 3.4))
            y = top + r
            d.rectangle([x - w, y, x + 1 + w, y], fill=dark)
            d.rectangle([x + 1, y, x + 1 + w, y], fill=mid)
            # Снег шапкой на ярусе: слева гуще, справа ветка видна.
            if r < 2:
                d.rectangle([x - w, y, x + (1 + w if r == 0 else w // 3), y], fill=snow)


def hills():
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    px = im.load()
    ys = [int(132 + 7 * math.sin(x / 33 + 1.2) + 4 * math.sin(x / 11)) for x in range(W)]
    d = ImageDraw.Draw(im)
    castle(d, 108, min(ys[108:152]) + 2)
    for x in range(W):
        for y in range(ys[x], H):
            k = y - ys[x]
            px[x, y] = (rgb('#e6b7c9') if k < 1 else rgb('#a983b8') if k < 3 + x % 2 else mix(rgb('#5b3f7e'), rgb('#3f2a63'), min(1, k / 30))) + (255,)
    rnd = random.Random(4)
    for _ in range(46):
        x = rnd.randrange(3, W - 4)
        if 98 < x < 160:
            continue
        fir(d, x, ys[x] + 3, rnd.randint(9, 17), '#2a1b48', '#3b2760', '#cbb2dd')
    im.save(OUT / 'hills.png', optimize=True)


def near():
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    px = im.load()
    d = ImageDraw.Draw(im)
    ys = [int(170 + 5 * math.sin(x / 47) + 3 * math.sin(x / 17 + 2)) for x in range(W)]
    rnd = random.Random(23)
    spots = [(6, 58), (20, 42), (33, 30), (52, 22), (88, 18), (150, 20), (206, 17), (262, 24), (292, 34), (312, 26), (330, 50), (346, 66), (357, 40)]
    for x, h in spots:
        fir(d, min(W - 2, x), ys[min(W - 1, x)] + 3, h + rnd.randint(-2, 2), '#150d2c', '#231643', '#f3dfe9')
    for x in range(W):
        for y in range(ys[x], H):
            k = y - ys[x]
            c = rgb('#fff0ea') if k < 1 else rgb('#e3c9e2') if k < 4 + x % 3 else mix(rgb('#a48cc6'), rgb('#6a55a0'), min(1, k / 20))
            if k > 3 and rnd.random() < 0.014:
                c = rgb('#f7e8f6')
            px[x, y] = c + (255,)
    im.save(OUT / 'near.png', optimize=True)


def snow(name, seed, n, big):
    rnd = random.Random(seed)
    im = Image.new('RGBA', (120, 120), (0, 0, 0, 0))
    px = im.load()
    for _ in range(n):
        x, y, a = rnd.randrange(119), rnd.randrange(119), rnd.randint(130, 235)
        for dx in range(2 if big and rnd.random() < 0.6 else 1):
            for dy in range(2 if dx or big and rnd.random() < 0.6 else 1):
                px[x + dx, y + dy] = (255, 247, 250, a)
    im.save(OUT / name, optimize=True)


def rays():
    """Подложка главной награды: золотые лучи из середины карточки."""
    n = 96
    im = Image.new('RGB', (n, n))
    px = im.load()
    for y in range(n):
        for x in range(n):
            dx, dy = x - n / 2 + 0.5, y - n * 0.46
            on = int((math.atan2(dy, dx) + math.pi) / (math.pi / 9)) % 2 == 0
            d = math.hypot(dx, dy) / 62
            c = rgb('#f3b52c') if on else rgb('#d6921a')
            if dither(x, y) > 0.35 + d * 0.9:
                c = mix(c, rgb('#ffe79a'), 0.75)
            elif d > 0.8 and dither(x, y) < (d - 0.8) * 1.6:
                c = mix(c, rgb('#8f5a0c'), 0.45)
            px[x, y] = c
    im.save(OUT / 'rays.png', optimize=True)


sky()
clouds()
rays()
mountains('peaks.png', 8, 132, 92, 13, rgb('#6a4691'), rgb('#4b3176'), rgb('#b79fd6'), rgb('#ffd9cf'), 0.42)
hills()
near()
snow('snow-far.png', 2, 34, False)
snow('snow-near.png', 5, 15, True)

if __name__ == '__main__':
    import sys
    if len(sys.argv) > 1:
        base = Image.open(OUT / 'sky.png').convert('RGBA')
        for n in ('clouds', 'peaks', 'hills', 'near'):
            base.alpha_composite(Image.open(OUT / f'{n}.png'))
        base.resize((W * 3, H * 3), Image.NEAREST).convert('RGB').save(sys.argv[1])
    print('season scene ->', OUT, sum(p.stat().st_size for p in OUT.iterdir()) // 1024, 'КБ')
