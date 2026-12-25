#!/bin/bash
# Выполняется НА СЕРВЕРЕ: из почти несжатой записи ролики трёх видов, лёгкий и обложки.
# enc.sh <ролик> — H.264, HEVC, лёгкий и обложки; enc.sh <ролик> av1 — только AV1, когда остальные ролики уже готовы.
# Рамки Штаба 25.12: вперёд очереди до 09:00, по одному заданию за раз, до 3500 МБ, не больше четырёх потоков.
set -u
export VDS_FIRST=${VDS_FIRST-1}; id=$1; what=${2-main}
[ "$what" = av1 ] && while pgrep -f "[e]nc.sh [a-z]*( main)?$" > /dev/null; do sleep 15; done
# Место в очереди сервера берём одно на весь ролик, а не на каждый проход заново.
if [ -z "${IN_HEAVY-}" ]; then
  exec 5>>/root/chests/one.lock; flock 5
  /usr/local/bin/vds-heavy -m 3500M env IN_HEAVY=1 /bin/bash "$0" "$id" "$what" 5>&- 2>> /root/chests/queue.log; exit
fi
D=/root/chests/$id; cd "$D" || exit 1
# sed -i заводит новый файл, поэтому чистим журнал до того, как открыть его на запись.
[ "$what" = main ] && [ -f enc.log ] && sed -i "/СБОЙ/d" enc.log
exec >> enc.log 2>&1
KEYS=$(cat keys.txt)
CLR="-color_primaries bt709 -color_trc bt709 -colorspace bt709 -color_range tv"
IN="-y -hide_banner -loglevel error -i joined.mkv -an"

# fit <файл> <качество> <предел, байт> <команда…>: ищем лучшее качество, что влезает в предел, — не больше трёх проходов
fit() {
  local out=$1 q=$2 max=$3 n=0 sz best=0; shift 3
  [ -s "$out" ] && return 0   # уже готов: сжатие продолжает с того места, где прервалось
  while :; do
    # shellcheck disable=SC2068
    "$@" -crf "$q" -threads 4 -movflags +faststart "$out.part.mp4" 2> >(grep -v Svt >&2) || { echo "СБОЙ $out"; return 1; }
    sz=$(stat -c %s "$out.part.mp4"); echo "$(date +%T) $out crf $q = $sz"; n=$((n + 1))
    # Влез и больше прежнего — берём; не влез — остаётся прежний или жмём дальше.
    if [ "$sz" -le "$max" ] && [ "$sz" -gt "$best" ]; then mv "$out.part.mp4" "$out"; best=$sz; fi
    [ "$best" -gt $((max * ${ENOUGH-8} / 10)) ] && return 0
    [ $n -ge 3 ] && [ "$best" -gt 0 ] && return 0
    [ $n -ge 6 ] && { echo "СБОЙ $out не влез"; return 1; }
    # Шесть единиц качества — примерно вдвое меньше; у AV1 шкала вдвое длиннее. Целим в 92 % предела.
    q=$(python3 -c "
import math
k = 11 if '$out'.endswith('-a.mp4') else 6
d = k * math.log2($sz / ($max * .92))
print($q + (max(1, math.ceil(d)) if $sz > $max else min(-1, math.ceil(d))))")
  done
}
packets() { ffprobe -v error -select_streams v -show_packets -show_entries packet=pts_time,pos,size,flags -of json "$1" > "$1.packets.json"; }

# С чего начинать: чем тяжелее запись, тем грубее первый проход (по «Питомцам»: 268 МБ — это 27 у H.264 и 30 у HEVC).
B=$(python3 -c "import math, os; print(round(4 * math.log2(os.path.getsize('joined.mkv') / 268e6)))")
echo "$(date +%T) начало $id $what, поправка $B"
if [ "$what" = main ]; then
  fit "$id.mp4" $((27 + B)) 19500000 ffmpeg $IN -vf "scale=1856:1160:flags=lanczos:sws_dither=ed,format=yuv420p" -c:v libx264 -profile:v high -level 4.2 -preset slow -bf 2 -g 100000 -keyint_min 1 -sc_threshold 0 -x264-params open-gop=0:aq-mode=3 -force_key_frames "$KEYS" $CLR
  fit "$id-h.mp4" $((30 + B)) 19500000 ffmpeg $IN -vf format=yuv420p10le -c:v libx265 -preset slow -tag:v hvc1 -force_key_frames "$KEYS" -x265-params "log-level=error:open-gop=0:scenecut=0:keyint=100000:min-keyint=1:bframes=3:aq-mode=3:no-strong-intra-smoothing=1:limit-sao=1:pools=4:frame-threads=2" $CLR
  fit "$id-s.mp4" $((28 + B)) 9000000 ffmpeg $IN -vf "scale=1280:800:flags=lanczos:sws_dither=ed,format=yuv420p" -c:v libx264 -profile:v high -level 4.2 -preset slow -bf 2 -g 100000 -keyint_min 1 -sc_threshold 0 -x264-params open-gop=0:aq-mode=3 -force_key_frames "$KEYS" $CLR
  ffmpeg -y -loglevel error -ss 0.62 -i joined.mkv -frames:v 1 -threads 4 -vf scale=1600:-2 -q:v 3 "$id-0.jpg"
  ffmpeg -y -loglevel error -ss "$(cat rest.txt)" -i joined.mkv -frames:v 1 -threads 4 -vf scale=1600:-2 -q:v 3 "$id.jpg"
  for f in "$id.mp4" "$id-h.mp4" "$id-s.mp4"; do packets "$f"; done
  python3 /root/chests/cmp.py "$id" || echo "сравнение не вышло"
  echo "$(date +%T) ГОТОВО $id"
else
  # AV1 жмётся дольше всех и при том же весе чище остальных: берём первый проход, что занял хотя бы 60 % предела.
  ENOUGH=6
  fit "$id-a.mp4" $((38 + B * 3 / 2)) 19500000 ffmpeg $IN -vf format=yuv420p10le -c:v libsvtav1 -preset 6 -g 9999 -force_key_frames "$KEYS" -svtav1-params "tune=0:scd=0:lp=3:lookahead=24:hierarchical-levels=4:enable-overlays=0" $CLR
  packets "$id-a.mp4"
  python3 /root/chests/cmp.py "$id" || echo "сравнение не вышло"
  echo "$(date +%T) AV1ГОТОВ $id"
fi
