#!/bin/bash
# wait.sh <ролик> — вторая половина post.sh: дождаться сервера и собрать
S=/private/tmp/claude-501/s/840622282928/scratchpad; cd "$S/reel" || exit 1; id=$1; R=/root/chests/$id; V="$S/reel/vds.sh"; OUT=$S/reel/out/$id; mkdir -p "$OUT"
until $V "grep -q ГОТОВО $R/enc.log" 2>/dev/null; do sleep 20; done
$V "cat $R/enc.log"
$V "cd $R && tar -cf - $id*.mp4 $id*.jpg *.packets.json cmp-*.jpg enc.log 2>/dev/null" | tar -xf - -C "$OUT"
node index.mjs "$id" "$OUT" && "$S/snd/venv/bin/python" ~/dev/millida-launcher-chestfx/scripts/chest-sound/reel.py "$OUT/$id.json" ~/dev/millida-launcher-chestfx/public/sounds/chest "$OUT/$id" && echo "$(date +%H:%M:%S) собран $id"
