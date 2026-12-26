#!/bin/bash
# shoot.sh <ролик> — одна съёмка под сторожем: владелец вернулся или Мак на батарее — пауза между кадрами
S=/private/tmp/claude-501/s/840622282928/scratchpad; cd "$S/reel" || exit 1
nohup "$S/reel/gate.sh" $$ >> "$1.gate.log" 2>&1 &
GATE=$!; trap 'kill $GATE 2>/dev/null' EXIT
rm -rf "$1"; node rec.mjs "$1" "$1" page=snap-night
