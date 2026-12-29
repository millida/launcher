"""Вторая половина scripts/item-art-pack.mjs: PNG из рабочей папки в один файл картинок магазина (формат — src/lib/itemPackFile.ts).

python3 scripts/item-art-pack.py <папка с rows.json> <items.bin> <замеры.json>
Превью каталога сжимаются без потерь, снимки — с качеством SHOT_Q.
Замеры картинок пишутся рядом с хешем самих байт: подменить картинку без замера нельзя (src/lib/itemPackCheck.test.ts).
"""
import hashlib
import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image

SHOT_Q = 76
# Порядок полей — PictureStats в src/lib/pictureCheck.ts.
STATS = ('cover', 'size', 'rim', 'mean', 'high', 'black', 'contrast')

work, out = Path(sys.argv[1]), Path(sys.argv[2])
plan = json.loads((work / 'rows.json').read_text())
rows, parts, total, last, checks = [], [], {'p': 0, 'a': 0}, None, {}
for r in plan['rows']:
    if r.get('check'):
        # Картинка прежней пачки (REUSE): байты и замер как были.
        data = (work / r['file']).read_bytes()
        checks[r['kind'] + r['key']] = r['check']
    else:
        im = Image.open(work / r['file'])
        if max(im.size) > plan['maxSide']:
            continue
        raw = io.BytesIO()
        if r['kind'] == 'p' and not r['own']:
            im.convert('RGBA').save(raw, 'WEBP', lossless=True, quality=75, method=4)
        else:
            im.convert('RGBA').save(raw, 'WEBP', quality=SHOT_Q, method=4)
        data = raw.getvalue()
        s = r['stats']
        checks[r['kind'] + r['key']] = [r['code'], hashlib.sha1(data).hexdigest()[:12]] + [s[k] for k in STATS]
    # Ноль байт — картинка та же, что строкой выше (вещь и её первая расцветка).
    same = data == last
    rows.append([r['key'], 0 if same else len(data), r['kind']] + ([r['of']] if r.get('of') else []))
    if not same:
        parts.append(data)
        total[r['kind']] += len(data)
        last = data
head = json.dumps({'v': 1, 'art': plan['art'], 'rows': rows}, separators=(',', ':'), ensure_ascii=False).encode()
out.write_bytes(b'MIP1' + struct.pack('<I', len(head)) + head + b''.join(parts))
lines = ',\n'.join(json.dumps(k, ensure_ascii=False) + ':' + json.dumps(v, separators=(',', ':')) for k, v in checks.items())
Path(sys.argv[3]).write_text('{\n' + lines + '\n}\n')
print(f"previews {total['p']} B, shots {total['a']} B, head {len(head)} B, rows {len(rows)}")
