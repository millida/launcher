/**
 * Сколько ждать до следующего вопроса; null — не ждать вовсе. `hiddenMs: 0` раньше уходило в setTimeout как есть:
 * спрятанное окно с открытым «Хостингом» просыпалось каждую секунду, чтобы ничего не спросить, и чаще не выходило
 * только потому, что таймеры спрятанной страницы придерживает сам браузер.
 */
export function pollWait(pace: number | null, hidden: boolean, hiddenMs: number): number | null {
  if (pace === null) return null
  if (!hidden) return pace
  return hiddenMs > 0 ? hiddenMs : null
}
