import { useSyncExternalStore } from 'react'

/**
 * Таблица пиксельных рисунков (`pxArt.ts`, ~48 КБ) грузится отдельным чанком:
 * в стартовый бандл она не входит. Пока чанк не пришёл, значки рисуются
 * пустыми той же коробкой; после загрузки все подписчики перерисовываются.
 */
type PxArt = typeof import('./pxArt')

let mod: PxArt | null = null
let started = false
const subs = new Set<() => void>()

function start() {
  if (started) return
  started = true
  import('./pxArt').then((m) => {
    mod = m
    subs.forEach((f) => f())
  })
}

const subscribe = (f: () => void) => {
  subs.add(f)
  return () => {
    subs.delete(f)
  }
}

// Грузим сразу после старта в простое: к первому показу значков чанк уже на месте.
if (typeof window !== 'undefined') {
  const ric = (window as unknown as { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback
  if (ric) ric(start, { timeout: 1500 })
  else setTimeout(start, 200)
}

export function usePxArt(): PxArt | null {
  start()
  // При серверном рендере пропуска модуль ещё не загружен: как и на первом кадре, резервируем место.
  return useSyncExternalStore(subscribe, () => mod, () => null)
}
