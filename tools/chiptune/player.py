#!/usr/bin/env python3
"""python3 player.py <папка с треками> — пишет index.html: кнопка play у каждого трека."""
import os, sys, html
from songs import SONGS

d = sys.argv[1]
rows = []
for s in SONGS.values():
    f = s['file'] + ('.ogg' if s['file'].endswith('bells') else '.mp3')
    if not os.path.exists(os.path.join(d, f)):
        continue
    rows.append('<li><button data-f="%s" aria-label="play">&#9654;</button><b>%s</b><i>%s</i><audio src="%s" preload="none" loop></audio></li>'
                % (f, html.escape(s['title']), html.escape(s['theme']), f))
open(os.path.join(d, 'index.html'), 'w', encoding='utf-8').write("""<!doctype html><meta charset=utf-8><title>Музыка Millida</title>
<style>body{background:#14161c;color:#eee;font:16px system-ui;margin:0;padding:32px;max-width:560px}
ul{list-style:none;padding:0;margin:0}li{display:flex;align-items:center;gap:14px;padding:10px 0;border-bottom:1px solid #262a33}
button{width:44px;height:44px;border:0;background:#5bd16a;color:#10131a;font-size:18px;cursor:pointer;clip-path:polygon(5px 0,calc(100% - 5px) 0,calc(100% - 5px) 5px,100% 5px,100% calc(100% - 5px),calc(100% - 5px) calc(100% - 5px),calc(100% - 5px) 100%,5px 100%,5px calc(100% - 5px),0 calc(100% - 5px),0 5px,5px 5px)}
button.on{background:#ffd45c}b{flex:1}i{color:#8b93a3;font-style:normal}</style>
<ul>@@</ul>
<script>const bs=[...document.querySelectorAll('button')];bs.forEach(b=>b.onclick=()=>{const a=b.parentNode.querySelector('audio');
const was=!a.paused;document.querySelectorAll('audio').forEach(x=>x.pause());bs.forEach(x=>{x.className='';x.textContent='\\u25B6'});
if(!was){a.play();b.className='on';b.textContent='\\u275A\\u275A'}})</script>""".replace('@@', '\n'.join(rows)))
