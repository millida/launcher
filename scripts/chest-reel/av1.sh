#!/bin/bash
# av1.sh <ролики…> — когда основные ролики собраны: дожать AV1 на сервере по одному и дособрать указатели
S=/private/tmp/claude-501/s/840622282928/scratchpad; cd "$S/reel" || exit 1; V="$S/reel/vds.sh"
for id in "$@"; do
  R=/root/chests/$id; OUT=$S/reel/out/$id
  until grep -q "собран $id" "$id.post.log" 2>/dev/null; do sleep 20; done
  $V "setsid nohup /root/chests/enc.sh $id av1 > /dev/null 2>&1 < /dev/null &"
  until $V "grep -q 'AV1ГОТОВ\|СБОЙ $id-a' $R/enc.log" 2>/dev/null; do sleep 20; done
  $V "grep -a 'a.mp4\|AV1' $R/enc.log | tail -8"
  $V "cd $R && tar -cf - $id-a.mp4 $id-a.mp4.packets.json cmp-*.jpg enc.log 2>/dev/null" | tar -xf - -C "$OUT"
  node index.mjs "$id" "$OUT" && "$S/snd/venv/bin/python" ~/dev/millida-launcher-chestfx/scripts/chest-sound/reel.py "$OUT/$id.json" ~/dev/millida-launcher-chestfx/public/sounds/chest "$OUT/$id" && $V "rm -f $R/joined.mkv" && echo "$(date +%H:%M:%S) AV1 собран $id"
done
