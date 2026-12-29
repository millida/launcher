#!/bin/bash
# accept.sh <ролик…> — готовое в показ: новые файлы вместо старых того же сундука
S=/private/tmp/claude-501/s/840622282928/scratchpad; F=~/Documents/Claude/Работа/Проекты/millida/cache/2026-12/launcher-preview/kino-dev/reel
for i in "$@"; do
  [ -s $S/reel/out/$i/$i.json ] && [ -s $S/reel/out/$i/$i.ogg ] || { echo "нет готового $i"; continue; }
  for x in .mp4 -h.mp4 -a.mp4 -s.mp4 .jpg -0.jpg .json .ogg .flac; do rm -f "$F/$i$x"; cp -c "$S/reel/out/$i/$i$x" "$F/$i$x" || echo "нет $i$x"; done
  echo "в показе $i"
done
