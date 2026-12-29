import { startTransition, useEffect, useLayoutEffect, useState } from 'react'
import { useUi, type ScreenId } from '../state/ui'
import { screenReady } from '../lib/screenReady'
import { bus } from './bus'

/**
 * Какой экран нарисован. Меню и шапка меняются на нажатии, а сам экран React собирает переходом, кусками по 5 мс:
 * раньше весь экран рисовался одним куском, и на слабом ПК окно замирало на 0,3–0,8 с. Кода экрана ещё нет — меняем сразу,
 * чтобы вместо ожидания стоял скелетон.
 */
export function useShown(): ScreenId {
  const [shown, setShown] = useState(() => useUi.getState().screen)
  useEffect(() => {
    const go = (s: ScreenId) => (screenReady(s) ? startTransition(() => setShown(s)) : setShown(s))
    go(useUi.getState().screen)
    return useUi.subscribe((s, p) => {
      if (s.screen !== p.screen) go(s.screen)
    })
  }, [])
  useLayoutEffect(() => bus.enter?.(shown), [shown])
  return shown
}
