#!/usr/bin/env python3
"""finish.py <ролики…> — последние штрихи перед выкладкой: кадр развязки до 200 КБ, звук .m4a для Safari, что не знает ogg."""
import io
import os
import subprocess
import sys

import numpy as np
import soundfile as sf
from PIL import Image

HERE = (os.environ.get('REELS_OUT') or os.path.dirname(os.path.abspath(__file__)) + '/out') + '/'
for i in sys.argv[1:]:
    d = HERE + i + '/' + i
    im = Image.open(d + '.jpg').convert('RGB')
    if os.path.getsize(d + '.jpg') > 200_000:
        for q in range(88, 40, -3):
            b = io.BytesIO()
            im.save(b, 'JPEG', quality=q, optimize=True, progressive=True)
            if b.tell() <= 200_000:
                break
        open(d + '.jpg', 'wb').write(b.getvalue())
    subprocess.run(['afconvert', '-f', 'm4af', '-d', 'aac', '-b', '128000', '-q', '127', d + '.flac', d + '.m4a'], check=True)
    subprocess.run(['afconvert', '-f', 'WAVE', '-d', 'LEI16', d + '.m4a', '/tmp/claude-501/back.wav'], check=True)
    a, sr = sf.read(d + '.flac', always_2d=True)
    b, _ = sf.read('/tmp/claude-501/back.wav', always_2d=True)
    n = min(len(a), len(b), sr * 6)
    c = np.fft.irfft(np.fft.rfft(b[:n, 0], 2 * n) * np.conj(np.fft.rfft(a[:n, 0], 2 * n)))
    k = int(np.argmax(c))
    k = k - 2 * n if k > n else k
    print(i, 'кадр', os.path.getsize(d + '.jpg') // 1000, 'КБ, m4a', os.path.getsize(d + '.m4a') // 1000, 'КБ, сдвиг', k, 'отсчётов, длина', len(b) - len(a))
    os.remove('/tmp/claude-501/back.wav')
