/**
 * Нажатие на вещь в ленте магазина просит примерить её. Слушает гардероб, где рядом с
 * лентой стоит фигура игрока; на отдельном экране рубинов слушателя нет, и нажатие
 * ничего не делает.
 */
type Listener = (code: string) => void
const listeners = new Set<Listener>()

export function onTryRequest(fn: Listener): () => void {
  listeners.add(fn)
  return () => void listeners.delete(fn)
}

/** Истина, если гардероб взялся примерить: тогда окно покупки открывать не нужно. */
export function requestTry(code: string): boolean {
  for (const fn of listeners) fn(code)
  return listeners.size > 0
}
