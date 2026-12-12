#!/usr/bin/env python3
"""python3 render.py <outdir> [slug ...]  — рендер WAV, громкость -14 LUFS, MP3 (OGG для новогоднего).
Тяжёлое: запускать только через ~/.claude/bin/mac-heavy."""
import json, re, subprocess, sys, wave, os
import numpy as np
from synth import SR, render
from songs import SONGS

TARGET = -14.0


def write_wav(path, x):
    pcm = (np.clip(x.T, -1, 1) * 32767).astype('<i2')
    with wave.open(path, 'wb') as w:
        w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes(pcm.tobytes())


def lufs(path):
    r = subprocess.run(['ffmpeg', '-hide_banner', '-nostats', '-i', path, '-af', 'loudnorm=I=-14:TP=-1:print_format=json', '-f', 'null', '-'], capture_output=True, text=True)
    return float(json.loads(re.search(r'\{[^{}]*\}', r.stderr, re.S).group(0))['input_i'])


def main():
    out = sys.argv[1]
    only = sys.argv[2:] or list(SONGS)
    os.makedirs(out, exist_ok=True)
    for slug in only:
        s = SONGS[slug]
        x = render(s)
        wav = os.path.join(out, s['file'] + '.wav')
        write_wav(wav, x)
        gain = TARGET - lufs(wav)
        ext = 'ogg' if slug == 'bells' else 'mp3'
        codec = ['-c:a', 'libvorbis', '-q:a', '5'] if ext == 'ogg' else ['-c:a', 'libmp3lame', '-q:a', '3']
        dst = os.path.join(out, s['file'] + '.' + ext)
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', wav, '-af', 'volume=%.2fdB,alimiter=limit=0.89:level=disabled' % gain, '-ar', '44100'] + codec + [dst], check=True)
        os.remove(wav)
        print(slug, '%.1fs' % (x.shape[1] / SR), 'gain %.1f dB' % gain, dst, flush=True)


main()
