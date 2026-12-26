/**
 * Нажимают быстрее, чем отвечает сервер: дела идут по одному, а из накопившихся остаётся последнее. `more()` внутри дела —
 * ждёт ли уже следующее. Ответ `true` — очередь пуста; тому, кто встал за идущим делом, — сразу `false`.
 */
export function lastWins<T>(run: (value: T, more: () => boolean) => Promise<void>): (value: T) => Promise<boolean> {
  let next: { value: T } | null = null
  let busy = false
  return async (value) => {
    next = { value }
    if (busy) return false
    busy = true
    try {
      while (next) {
        const now: T = (next as { value: T }).value
        next = null
        await run(now, () => next !== null)
      }
      return true
    } finally {
      busy = false
    }
  }
}
