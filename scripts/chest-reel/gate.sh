#!/bin/bash
# gate.sh <pid задачи> [paused] [замок] — съёмка и сжатие идут, только когда ничто не мешает; иначе встают между кадрами и отдают место в очереди.
# Мешает: владелец за Маком (простой меньше 10 минут), Мак на батарее, файл HOLD рядом (чужие замеры).
# Останавливаем процессы (SIGSTOP), поэтому снятое не теряется. Замок трогаем только свой и берём назад тот же.
JOB=$1; STATE=${2:-run}; NEED=${GATE_IDLE:-600}; HERE=$(dirname "$0")
idle() { ioreg -c IOHIDSystem 2>/dev/null | awk '/HIDIdleTime/{print int($NF/1000000000); exit}'; }
why() {
  [ -e "$HERE/HOLD" ] && { echo "чужие замеры"; return; }
  pmset -g batt 2>/dev/null | grep -q "AC Power" || { echo "Мак на батарее"; return; }
  # Файл IDLE — другой порог простоя, секунды: первые минуты без владельца отданы чужим замерам.
  local i n; i=$(idle); n=$(cat "$HERE/IDLE" 2>/dev/null); [ "${i:-0}" -lt "${n:-$NEED}" ] && echo "владелец за Маком"
}
tree() { local c; for c in $(pgrep -P "$1"); do [ "$c" = "$$" ] || { echo "$c"; tree "$c"; }; done; }
OWNER=$(ps -o ppid= -p "$JOB" | tr -d ' '); LOCK="${3:-}"
for l in /tmp/mac-heavy.lock /tmp/mac-heavy.lock.2; do [ "$(cat $l/pid 2>/dev/null)" = "$OWNER" ] && LOCK=$l; done
echo "сторож: задача $JOB, замок ${LOCK:-нет}, простой $(idle) с"
stop_() { kill -STOP $(tree "$JOB") 2>/dev/null; [ -n "$LOCK" ] && [ "$(cat $LOCK/pid 2>/dev/null)" = "$OWNER" ] && rm -rf "$LOCK"; STATE=paused; echo "$(date +%H:%M:%S) пауза: $1"; }
[ "$STATE" = paused ] && stop_ "${W:=$(why)}"
while kill -0 "$JOB" 2>/dev/null; do
  W=$(why)
  if [ "$STATE" = run ]; then
    [ -n "$W" ] && stop_ "$W"
  elif [ -z "$W" ]; then
    if [ -z "$LOCK" ] || mkdir "$LOCK" 2>/dev/null; then
      [ -n "$LOCK" ] && echo "$OWNER" > "$LOCK/pid"
      kill -CONT $(tree "$JOB") 2>/dev/null; STATE=run; echo "$(date +%H:%M:%S) дальше"
    fi
  fi
  sleep 3
done
