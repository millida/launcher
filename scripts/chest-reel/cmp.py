#!/usr/bin/env python3
"""cmp.py <ролик> — на сервере: три самых тяжёлых мгновения, исходник рядом с каждым сжатием, 1:1, и числа похожести."""
import json
import os
import re
import subprocess
import sys

id = sys.argv[1]
fps = 60
pk = json.load(open(f'{id}.mp4.packets.json'))['packets']
first = min(float(p['pts_time']) for p in pk)
rows = sorted(((int(p['size']), round((float(p['pts_time']) - first) * fps)) for p in pk if not p['flags'].startswith('K')), reverse=True)
pick = []
for size, n in rows:
    if all(abs(n - m) > 45 for m in pick):
        pick.append(n)
    if len(pick) == 3:
        break
W, H = [int(x) for x in subprocess.run(['ffprobe', '-v', 'error', '-select_streams', 'v', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', 'joined.mkv'], capture_output=True, text=True).stdout.strip().split(',')[:2]]
kinds = [k for k in [('исходник', 'joined.mkv'), ('HEVC', f'{id}-h.mp4'), ('AV1', f'{id}-a.mp4'), ('H.264', f'{id}.mp4')] if os.path.exists(k[1])]
N = len(kinds)


def grab(src, n, out):
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', '%.5f' % max(0, (n - 0.3) / fps), '-i', src, '-frames:v', '1', '-threads', '4', '-vf', f'scale={W}:{H}:flags=lanczos,format=rgb24', out], check=True)


for i, n in enumerate(sorted(pick)):
    for k, (_, src) in enumerate(kinds):
        grab(src, n, f'c{k}.png')
    cut = f'crop=640:900:{W // 2 - 320}:{H // 2 - 450}'
    subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', *sum((['-i', f'c{k}.png'] for k in range(N)), []), '-filter_complex', ';'.join(f'[{k}]{cut}[a{k}]' for k in range(N)) + ';' + ''.join(f'[a{k}]' for k in range(N)) + f'hstack={N}', '-q:v', '2', f'cmp-{i + 1}.jpg'], check=True)
    for k in range(1, N):
        r = subprocess.run(['ffmpeg', '-hide_banner', '-i', f'c{k}.png', '-i', 'c0.png', '-lavfi', '[0][1]ssim;[0][1]psnr', '-f', 'null', '-'], capture_output=True, text=True).stderr
        s, p = re.search(r'All:([\d.]+)', r), re.search(r'average:([\d.]+)', r)
        print(f'СРАВНЕНИЕ {id} кадр {n} ({n / fps:.2f} с) {kinds[k][0]}: SSIM {s and s.group(1)}, PSNR {p and p.group(1)}', flush=True)
for k in range(N):
    os.remove(f'c{k}.png')
