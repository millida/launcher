# таблица весов в docs/CHEST-REEL.md: python3 doc.py
import json, os, re
S = '/private/tmp/claude-501/s/840622282928/scratchpad/reel/out/'
p = os.path.expanduser('~/dev/millida-launcher-chestfx/docs/CHEST-REEL.md')
NAME = [('end', 'Мифический', 'mythic'), ('newyear', 'Новогодний', 'newyear'), ('wings', 'Крылья', 'wings'), ('pets', 'Питомцы', 'pets'), ('effects', 'Эффекты', 'effects'), ('capes', 'Плащи', 'capes'), ('shards', 'Осколки', 'shards'), ('starter', 'Входной', 'starter'), ('emotes', 'Эмоции', 'emotes'), ('hats', 'Шапки', 'hats'), ('portal', 'Портал', 'flame'), ('wither', 'Визер', 'dark')]
rows = ['| Сундук | Код в магазине | Ролик | HEVC | AV1 | H.264 | Лёгкий | Звук |', '|---|---|---|---|---|---|---|---|']
for id, name, code in NAME:
    mb = lambda x: '%.1f' % (os.path.getsize(S + id + '/' + id + x) / 1e6) if os.path.exists(S + id + '/' + id + x) else '—'
    if mb('.mp4') == '—': continue
    rows.append(f"| {name} | `{code}` | `{id}` | {mb('-h.mp4')} | {mb('-a.mp4')} | {mb('.mp4')} | {mb('-s.mp4')} | {mb('.ogg')} |")
t = '<!-- веса -->\nВес файлов, МБ. Все ролики 2560×1600, 60 кадров; H.264 — 1856×1160, лёгкий — 1280×800.\n\n' + '\n'.join(rows) + '\n<!-- /веса -->'
s = open(p).read()
s = s.replace('@@ТАБЛИЦА@@', t) if '@@ТАБЛИЦА@@' in s else re.sub(r'<!-- веса -->.*?<!-- /веса -->', lambda _: t, s, flags=re.S)
open(p, 'w').write(s); print('\n'.join(rows))
