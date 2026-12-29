#!/bin/bash
# post.sh <ролик> — отправить запись на сервер, сжать там, забрать готовое, собрать указатель
S=/private/tmp/claude-501/s/840622282928/scratchpad; cd "$S/reel" || exit 1
id=$1; R=/root/chests/$id; V="$S/reel/vds.sh"; OUT=$S/reel/out/$id; mkdir -p "$OUT"
python3 - "$id" <<'E'
import json, sys
d = json.load(open(sys.argv[1] + '/info.json')); fps = d['fps']
open(sys.argv[1] + '/keys.txt', 'w').write(','.join('%.5f' % (max(0, s['from'] - 0.4) / fps) for s in d['segs']))
open(sys.argv[1] + '/rest.txt', 'w').write('%.3f' % (d['segs'][-1]['from'] / fps))
E
# На диске сервера мало места: больше тринадцати записей разом там не держим.
until [ "$($V "ls /root/chests/*/joined.mkv 2>/dev/null | wc -l")" -lt 13 ]; do sleep 30; done
$V "rm -rf $R; mkdir -p $R"
for n in 1 2 3; do $V "cat > $R/joined.part" < "$id/joined.mkv" && [ "$($V "stat -c %s $R/joined.part")" = "$(stat -f %z "$id/joined.mkv")" ] && break; sleep 20; done
$V "mv $R/joined.part $R/joined.mkv"
for f in keys.txt rest.txt; do $V "cat > $R/$f" < "$id/$f"; done
# Не поверх: сжатие прошлого ролика ещё читает этот файл.
$V "cat > /root/chests/enc.new; chmod +x /root/chests/enc.new; mv /root/chests/enc.new /root/chests/enc.sh" < enc.sh
$V "cat > /root/chests/cmp.new; mv /root/chests/cmp.new /root/chests/cmp.py" < cmp.py
$V "setsid nohup /root/chests/enc.sh $id > /dev/null 2>&1 < /dev/null &"
echo "$(date +%H:%M:%S) на сервере"
until $V "grep -q ГОТОВО $R/enc.log" 2>/dev/null; do sleep 20; done
$V "cat $R/enc.log"
$V "cd $R && tar -cf - $id*.mp4 $id*.jpg *.packets.json cmp-*.jpg enc.log 2>/dev/null" | tar -xf - -C "$OUT"
node index.mjs "$id" "$OUT" && "$S/snd/venv/bin/python" ~/dev/millida-launcher-chestfx/scripts/chest-sound/reel.py "$OUT/$id.json" ~/dev/millida-launcher-chestfx/public/sounds/chest "$OUT/$id" && echo "$(date +%H:%M:%S) собран $id"
