#!/usr/bin/env python3
"""Фон сезона пропуска: пиксельный пейзаж слоями для параллакса.

Рисует четыре слоя 960x120 (небо с солнцем и лучами, дальние горы, холмы с
замком, передний край) в public/season/. В интерфейсе слои масштабируются
с image-rendering: pixelated. Палитра сезона — «закат углей»: фиолетовое
небо, оранжевый горизонт, золотое солнце справа (за героем). Новогодний сезон
(public/season/newyear/) — зимняя ночь: луна, снежные горы, деревня, ёлка с огнями.

Запуск: python3 scripts/season-art.py
"""
import math
import random
from pathlib import Path

from PIL import Image, ImageDraw

W, H = 960, 120
# Небо выше слоёв земли: фон тянется на весь блок пропуска.
SH = 320
OUT = Path(__file__).resolve().parent.parent / 'public' / 'season'
OUT.mkdir(parents=True, exist_ok=True)
SUN = (700, 266)

SKY = ['#140b2e', '#1d0f3d', '#2a1450', '#3d1a5c', '#562062', '#742a62', '#93385d', '#b34b52', '#d06344', '#e9843c', '#f5a63d']


def hexrgb(h):
    h = h.lstrip('#')
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))


def mix(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def sky():
    rnd = random.Random(7)
    im = Image.new('RGBA', (W, SH))
    px = im.load()
    bands = [hexrgb(c) for c in SKY]
    horizon = SH - 28
    for y in range(SH):
        t = min(1, y / horizon)
        i = min(len(bands) - 1, int(t * (len(bands) - 1) + 0.5))
        # Ступенчатые полосы с дизерингом на стыке — пиксельный закат.
        for x in range(W):
            j = i
            frac = t * (len(bands) - 1) - int(t * (len(bands) - 1))
            if 0.35 < frac < 0.65 and (x + y) % 2 == 0:
                j = min(len(bands) - 1, int(t * (len(bands) - 1)) + 1)
            c = bands[j]
            # Тёплый ореол вокруг солнца.
            d = math.hypot(x - SUN[0], (y - SUN[1]) * 1.4)
            glow = max(0, 1 - d / 300)
            glow = round(glow * 5) / 5
            c = mix(c, (255, 196, 92), glow * 0.45)
            px[x, y] = c + (255,)
    # Лучи: клинья от солнца, светлее неба через пиксель.
    for k in range(18):
        a0 = math.pi + k * (math.pi / 17) + 0.03
        a1 = a0 + 0.07
        for y in range(0, SUN[1]):
            for x in range(W):
                ang = math.atan2(y - SUN[1], x - SUN[0]) % (2 * math.pi)
                if a0 <= ang <= a1 and (x // 2 + y // 2) % 2 == 0:
                    r, g, b, _ = px[x, y]
                    d = math.hypot(x - SUN[0], y - SUN[1])
                    f = max(0, 1 - d / 640) * 0.24
                    px[x, y] = mix((r, g, b), (255, 220, 150), f) + (255,)
    # Звёзды — только в верхней холодной части.
    for _ in range(320):
        x, y = rnd.randrange(W), rnd.randrange(0, 170)
        if math.hypot(x - SUN[0], y - SUN[1]) < 120:
            continue
        c = (255, 255, 255) if rnd.random() < 0.3 else (190, 170, 255)
        px[x, y] = mix(px[x, y][:3], c, 0.55 + rnd.random() * 0.4) + (255,)
    d = ImageDraw.Draw(im)
    # Солнце: квадратный диск с кольцами — пиксельно.
    for r, col in [(19, '#ffcf6b'), (15, '#ffe08f'), (11, '#fff1c4')]:
        d.rectangle([SUN[0] - r, SUN[1] - r + 3, SUN[0] + r, SUN[1] + r - 3], fill=col)
        d.rectangle([SUN[0] - r + 3, SUN[1] - r, SUN[0] + r - 3, SUN[1] + r], fill=col)
    im.save(OUT / 'sky.png')


def ridge(seed, base, amp, step, rough):
    rnd = random.Random(seed)
    ys = []
    y = base
    for x in range(0, W + step, step):
        y += rnd.randint(-rough, rough)
        y = max(base - amp, min(base + amp // 3, y))
        ys += [y] * step
    return ys[:W]


def layer(name, seed, base, amp, step, rough, col, edge, extra=None):
    im = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    px = im.load()
    ys = ridge(seed, base, amp, step, rough)
    c = hexrgb(col)
    e = hexrgb(edge)
    for x in range(W):
        for y in range(ys[x], H):
            px[x, y] = (e if y < ys[x] + 1 else c) + (255,)
    if extra:
        extra(im, ys)
    im.save(OUT / name)


def castle(im, ys):
    d = ImageDraw.Draw(im)
    col = '#2a1238'
    x0 = 420
    g = min(ys[x0:x0 + 60])
    d.rectangle([x0, g - 16, x0 + 58, g + 2], fill=col)
    for tx, th in [(x0 - 4, 30), (x0 + 22, 40), (x0 + 50, 26)]:
        d.rectangle([tx, g - th, tx + 10, g], fill=col)
        for k in range(0, 12, 4):
            d.rectangle([tx + k, g - th - 3, tx + k + 1, g - th], fill=col)
    for k in range(x0, x0 + 58, 5):
        d.rectangle([k, g - 19, k + 2, g - 16], fill=col)
    # Окна горят.
    for wx, wy in [(x0 + 25, g - 32), (x0 + 3, g - 22), (x0 + 53, g - 18), (x0 + 40, g - 10)]:
        d.rectangle([wx, wy, wx + 1, wy + 2], fill='#ffb347')
    d.rectangle([x0 + 26, g - 46, x0 + 26, g - 40], fill=col)
    d.rectangle([x0 + 27, g - 46, x0 + 31, g - 43], fill='#f5a63d')


def trees(im, ys):
    rnd = random.Random(11)
    d = ImageDraw.Draw(im)
    col = '#120818'
    for _ in range(52):
        x = rnd.randrange(0, W)
        if 300 < x < 800 and rnd.random() < 0.6:
            continue
        g = ys[min(W - 1, x)]
        h = rnd.randint(8, 18)
        d.rectangle([x, g - h, x + 1, g], fill=col)
        for k in range(0, h - 3, 3):
            w = max(1, (h - k) // 3)
            d.rectangle([x - w, g - h + k + 2, x + 1 + w, g - h + k + 3], fill=col)


def ground(im, ys):
    px = im.load()
    for x in range(W):
        y = ys[x]
        # Кромка травы подсвечена закатом.
        if y < H:
            px[x, y] = hexrgb('#5b2a3a') + (255,)
        if y + 1 < H and x % 3 != 0:
            px[x, y + 1] = hexrgb('#3a1a30') + (255,)




# ---------- Новогодний сезон: зимняя ночь ----------
NY = OUT / 'newyear'
NY.mkdir(parents=True, exist_ok=True)
NY_SKY = ['#070d26', '#0a1230', '#0d183c', '#11204a', '#162a59', '#1c3668', '#254577', '#315686', '#416996', '#5480a6', '#6c98b6']
MOON = (560, 40)
SNOW = hexrgb('#f4f9ff')
SNOW_SHADE = hexrgb('#b9cdec')


def ny_sky():
    rnd = random.Random(21)
    im = Image.new('RGBA', (W, SH))
    px = im.load()
    bands = [hexrgb(c) for c in NY_SKY]
    horizon = SH - 28
    for y in range(SH):
        f = min(1, y / horizon) * (len(bands) - 1)
        base = int(f)
        for x in range(W):
            j = base + (1 if f - base > 0.65 or (f - base > 0.35 and (x + y) % 2 == 0) else 0)
            c = bands[min(len(bands) - 1, j)]
            glow = max(0, 1 - math.hypot(x - MOON[0], y - MOON[1]) / 150)
            px[x, y] = mix(c, (190, 214, 255), round(glow * 6) / 6 * 0.3) + (255,)
    for _ in range(360):
        x, y = rnd.randrange(W), rnd.randrange(0, 230)
        if math.hypot(x - MOON[0], y - MOON[1]) < 34:
            continue
        px[x, y] = mix(px[x, y][:3], (255, 255, 255), 0.4 + rnd.random() * 0.6) + (255,)
    d = ImageDraw.Draw(im)
    for r, col in [(19, '#cfdcf2'), (16, '#e6eefb'), (12, '#ffffff')]:
        d.rectangle([MOON[0] - r, MOON[1] - r + 4, MOON[0] + r, MOON[1] + r - 4], fill=col)
        d.rectangle([MOON[0] - r + 4, MOON[1] - r, MOON[0] + r - 4, MOON[1] + r], fill=col)
    for cx, cy, cw in [(-8, -6, 5), (5, 4, 6), (-3, 8, 4)]:
        d.rectangle([MOON[0] + cx, MOON[1] + cy, MOON[0] + cx + cw, MOON[1] + cy + cw - 2], fill='#d5e0f3')
    im.save(NY / 'sky.png')


def snowy(im, ys, depth):
    px = im.load()
    for x in range(W):
        for k in range(depth + (x * 7 % 3)):
            y = ys[x] + k
            if y < H:
                px[x, y] = (SNOW if k < depth - 1 else SNOW_SHADE) + (255,)


def fir(d, x, g, h, col, dark):
    """Ёлка ярусами, на каждом ярусе снег."""
    d.rectangle([x - 1, g - 3, x + 1, g + 2], fill='#2a1a14')
    tiers = max(3, h // 8)
    step = (h - 3) / tiers
    for k in range(tiers):
        top = g - 3 - (tiers - k) * step
        for row in range(int(step) + 1):
            w = 1 + int((k * 0.6 + row / (step + 1)) * h / (tiers * 2.2))
            y = int(top + row)
            d.rectangle([x - w, y, x + w, y], fill=dark if row >= step - 1 else col)
            if row < 2:
                d.rectangle([x - w, y, x + w, y], fill='#e6f0ff')


def ny_village(im, ys):
    d = ImageDraw.Draw(im)
    for x0, w, h in [(392, 34, 18), (436, 26, 14), (498, 30, 20), (540, 22, 13)]:
        g = max(ys[x0:x0 + w]) + 2
        d.rectangle([x0, g - h, x0 + w, g], fill='#33211f')
        for k in range(w // 2 + 4):
            y = g - h - k // 2
            d.rectangle([x0 - 3 + k, y, x0 + w + 3 - k, y], fill='#f4f9ff' if k % 7 < 5 else '#b9cdec')
        for wx in range(x0 + 4, x0 + w - 5, 10):
            d.rectangle([wx, g - h + 6, wx + 4, g - h + 10], fill='#ffc45a')
            d.rectangle([wx + 2, g - h + 6, wx + 2, g - h + 10], fill='#8a5a24')
        d.rectangle([x0 + w - 9, g - h - w // 4 - 6, x0 + w - 6, g - h - 3], fill='#4a2f2a')
        d.rectangle([x0 + w - 10, g - h - w // 4 - 7, x0 + w - 5, g - h - w // 4 - 6], fill='#f4f9ff')


def ny_near(im, ys):
    rnd = random.Random(31)
    d = ImageDraw.Draw(im)
    for _ in range(30):
        x = rnd.randrange(0, W)
        if 560 < x < 720:
            continue
        fir(d, x, ys[x], rnd.randint(14, 34), '#1d4a3c', '#143429')
    # Большая ёлка с огнями и звездой.
    x, g = 640, ys[640]
    fir(d, x, g, 84, '#1f5a45', '#143f30')
    colors = ['#ff5a5a', '#ffc933', '#5ad1ff', '#7dff8a']
    for k in range(7):
        y = g - 10 - k * 10
        half = 22 - k * 3
        for n, dx in enumerate(range(-half, half + 1, 7)):
            cx, cy = x + dx, y + (abs(dx) % 5) - 2
            if im.getpixel((cx, max(0, cy)))[3]:
                d.rectangle([cx, cy, cx + 1, cy + 1], fill=colors[(n + k) % 4])
    sx, sy = x, g - 88
    d.rectangle([sx - 1, sy - 4, sx + 1, sy + 4], fill='#ffe27a')
    d.rectangle([sx - 4, sy - 1, sx + 4, sy + 1], fill='#ffe27a')
    for gx, col, rib in [(608, '#c8323a', '#ffe27a'), (622, '#2f6fd0', '#f4f9ff'), (660, '#2f9a5a', '#ff5a5a'), (674, '#8a3fc0', '#ffe27a')]:
        gy = ys[gx] + 1
        d.rectangle([gx, gy - 9, gx + 10, gy], fill=col)
        d.rectangle([gx + 4, gy - 9, gx + 6, gy], fill=rib)
        d.rectangle([gx + 2, gy - 11, gx + 8, gy - 10], fill=rib)
    snowy(im, ys, 5)


def newyear():
    global OUT
    was, OUT = OUT, NY
    ny_sky()
    layer('far.png', 3, 80, 26, 6, 4, '#3b5684', '#f4f9ff', lambda im, ys: snowy(im, ys, 6))
    layer('mid.png', 5, 96, 16, 5, 3, '#24406c', '#e6f0ff', lambda im, ys: (snowy(im, ys, 4), ny_village(im, ys)))
    layer('near.png', 9, 110, 8, 4, 2, '#cfe0f6', '#f4f9ff', ny_near)
    OUT = was


sky()
layer('far.png', 3, 80, 26, 6, 4, '#5e2a63', '#7a3a6c')
layer('mid.png', 5, 96, 16, 5, 3, '#38173f', '#4a2050', castle)
layer('near.png', 9, 110, 8, 4, 2, '#1a0b22', '#2a1230', lambda im, ys: (trees(im, ys), ground(im, ys)))
newyear()
print('season art ->', OUT)
