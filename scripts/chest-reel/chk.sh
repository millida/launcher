#!/bin/bash
# chk.sh <ролик> <Название> — готовый ролик в показ: звук в двух открытиях подряд и лист кадров
S=/private/tmp/claude-501/s/840622282928/scratchpad; cd $S; U="http://127.0.0.1:5242/vse.html?preview&sound=1"
grep -E "МБ,|кусков|HEVC|H.264" reel/$1.post.log; ./reel/accept.sh $1 2>/dev/null | grep -v "a.mp4"; ./publish-all.sh | tail -1
IDS=$2 MODE=обычный RUNS=2 node shoot/ears.mjs "$U" 1440x900 2 shoot/ears-x 2>&1 | tail -6
cd shoot; rm -rf look-$1; IDS=$2 node look.mjs "$U" 1440x900 2 look-$1 2>&1 | tail -4; python3 sheet2.py look-$1 $2 look-$1/лист.jpg
