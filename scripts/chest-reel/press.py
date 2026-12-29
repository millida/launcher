#!/usr/bin/env python3
"""press.py <ролик> <шаг…> — сжать запись на Маке, пока владельца нет: только через mac-heavy и сторожа, по одному заданию.

Рядом лежат <ролик>/joined.mkv, keys.txt, rest.txt, info.json; готовое — в out/<ролик>/. Шаги: h, a, m, s, full, pics.
Пределы те же, что у остальных сундуков: большие 19,5 МБ, лёгкий 9 МБ, самый лёгкий 2,5 МБ и вход до 0,5 МБ.
Готовый файл не пережимается: прервали — продолжит с того же шага.
"""
import json
import math
import os
import subprocess
import sys

id, steps = sys.argv[1], sys.argv[2:]
IN, OUT = id + '/joined.mkv', f'out/{id}/{id}'
os.makedirs('out/' + id, exist_ok=True)
KEYS = open(id + '/keys.txt').read().strip()
SEGS = json.load(open(id + '/info.json'))['segs']
CLR = '-color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv'.split()
X264 = ['-c:v', 'libx264', '-profile:v', 'high', '-bf', '2', '-g', '100000', '-keyint_min', '1', '-sc_threshold', '0', '-x264-params', 'open-gop=0:aq-mode=3']
SRC = ['-i', IN, '-an']


def run(*a):
    subprocess.run(['ffmpeg', '-nostdin', '-y', '-hide_banner', '-loglevel', 'error', *a], check=True)


def packets(f):
    p = subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_packets', '-show_entries', 'packet=pts_time,pos,size,flags', '-of', 'json', f], capture_output=True, text=True, check=True).stdout
    open(f + '.packets.json', 'w').write(p)
    return json.loads(p)['packets']


def fit(name, src, args, crf, limit, intro=0, half=6, enough=0.88, tries=5):
    """Самое чистое, что влезает в предел: каждый следующий проход целит в него по весу прежнего."""
    out = f'{OUT}{name}.mp4'
    if os.path.exists(out) and os.path.exists(out + '.packets.json'):
        return print(name or 'full', 'уже готов', flush=True)
    done, tmp = {}, f'{id}/p'
    while crf not in done and len(done) < tries:
        f = f'{tmp}{name}{crf}.mp4'
        run(*src, *args, '-force_key_frames', KEYS, *CLR, '-crf', str(crf), '-movflags', '+faststart', f)
        p, size = packets(f), os.path.getsize(f)
        first = max(int(x['pos']) + int(x['size']) for x in p[: SEGS[0]['count']])
        done[crf] = (size, first, f)
        print(f'{name or "full"} crf {crf}: {size / 1e6:.2f} МБ, вход {first / 1e6:.2f}', flush=True)
        over = max(size / limit, first / intro if intro else 0)
        if enough <= over <= 1:
            break
        d = half * math.log2(over / 0.95)
        crf += math.ceil(d) if d > 0 else min(-1, math.ceil(d))
    good = [c for c, (s, i, _) in done.items() if s <= limit and (not intro or i <= intro)]
    assert good, name + ' не влез'
    best = min(good)
    for c, (_, _, f) in done.items():
        if c == best:
            os.replace(f, out), os.replace(f + '.packets.json', out + '.packets.json')
        else:
            os.remove(f), os.remove(f + '.packets.json')
    print(f'ГОТОВО {name or "full"} crf {best}', flush=True)


def mini():
    """848×530, каждый второй кадр — повтор: почти ничего не весит, а указатель и куски у всех версий одни."""
    if os.path.exists(OUT + '-m.mp4'):
        return
    w, h, raw = 848, 530, id + '/mini.yuv'
    size, begin = w * h * 3 // 2, {s['from'] for s in SEGS}
    dec = subprocess.Popen(['ffmpeg', '-nostdin', '-loglevel', 'error', *SRC, '-vf', f'scale={w}:{h}:flags=area:sws_dither=ed,format=yuv420p', '-f', 'rawvideo', '-'], stdout=subprocess.PIPE)
    n = at = 0
    with open(raw, 'wb') as f:
        while len(b := dec.stdout.read(size)) == size:
            at = n if n in begin else at
            kept = b if (n - at) % 2 == 0 else kept
            f.write(kept)
            n += 1
    fit('-m', ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', f'{w}x{h}', '-r', '60', '-i', raw], [*X264, '-level', '4.0', '-preset', 'veryslow'], 30, 2_500_000, 500_000)
    os.remove(raw)


for s in steps:
    if s == 'h':
        fit('-h', SRC, ['-vf', 'format=yuv420p10le', '-c:v', 'libx265', '-preset', 'slow', '-tag:v', 'hvc1', '-x265-params', 'log-level=error:open-gop=0:scenecut=0:keyint=100000:min-keyint=1:bframes=3:aq-mode=3:no-strong-intra-smoothing=1:limit-sao=1'], 24, 19_500_000)
    elif s == 'a':
        fit('-a', SRC, ['-vf', 'format=yuv420p10le', '-c:v', 'libsvtav1', '-preset', '5', '-g', '9999', '-svtav1-params', 'tune=0:scd=0:lookahead=24:hierarchical-levels=4:enable-overlays=0'], 34, 19_500_000, half=11, enough=0.7)
    elif s == 'full':
        fit('', SRC, ['-vf', 'scale=1856:1160:flags=lanczos:sws_dither=ed,format=yuv420p', *X264, '-level', '4.2', '-preset', 'slow'], 22, 19_500_000)
    elif s == 's':
        fit('-s', SRC, ['-vf', 'scale=1280:800:flags=lanczos:sws_dither=ed,format=yuv420p', *X264, '-level', '4.2', '-preset', 'slow'], 22, 9_000_000)
    elif s == 'm':
        mini()
    elif s == 'pics':
        for t, x in (('0.62', '-0.jpg'), (open(id + '/rest.txt').read().strip(), '.jpg')):
            run('-ss', t, '-i', IN, '-frames:v', '1', '-vf', 'scale=1600:-2', '-q:v', '3', OUT + x)
