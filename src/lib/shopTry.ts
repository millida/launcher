/**
 * Нажатие на вещь в ленте магазина просит примерить её. Слушает гардероб, где рядом с
 * лентой стоит фигура игрока. Экран гардероба живёт и скрытым, поэтому слушатель берётся
 * за дело, только пока гардероб на виду: иначе на экране рубинов нажатие уходило в пустоту.
 */
/** Вернул true — вещь примерили, окно покупки не нужно; false — слушатель не взялся (экран не виден, вещи нет в каталоге). */
type Listener = (code: string) => boolean
const listeners = new Set<Listener>()

export function onTryRequest(fn: Listener): () => void {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

/** Истина, если гардероб взялся примерить: тогда окно покупки открывать не нужно. */
export function requestTry(code: string): boolean {
  let handled = false
  for (const fn of listeners) if (fn(code)) handled = true
  return handled
}
