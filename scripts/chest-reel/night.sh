#!/bin/bash
# night.sh <ролик…> — ночная съёмка подряд. Снимаем по одному, пока владельца нет и Мак в розетке (gate.sh);
# снятое тут же уходит на сервер, жмётся там и возвращается готовым (post.sh) — это видеокарту не занимает.
S=/private/tmp/claude-501/s/840622282928/scratchpad; cd "$S/reel" || exit 1
free_mac() {
  local i n; i=$(ioreg -c IOHIDSystem | awk '/HIDIdleTime/{print int($NF/1000000000); exit}'); n=$(cat IDLE 2>/dev/null)
  [ ! -e HOLD ] && pmset -g batt | grep -q "AC Power" && [ "${i:-0}" -ge "${n:-600}" ]
}
for id in "$@"; do
  for try in 1 2; do
    until free_mac; do sleep 5; done
    echo "$(date +%H:%M:%S) снимаю $id, попытка $try"
    MAC_HEAVY_FIRST=1 MAC_HEAVY_WAIT_MAX=36000 ~/.claude/bin/mac-heavy "$S/reel/shoot.sh" "$id" > "$id.log" 2>&1
    grep -q "^готово" "$id.log" && ! grep -q "EXC" "$id.log" && break
    echo "$(date +%H:%M:%S) СБОЙ съёмки $id: $(tail -1 "$id.log")"
  done
  grep -q "^готово" "$id.log" || continue
  echo "$(date +%H:%M:%S) снят $id: $(tail -1 "$id.log")"
  nohup "$S/reel/post.sh" "$id" > "$id.post.log" 2>&1 &
done
wait
echo "$(date +%H:%M:%S) ночь закончена"
