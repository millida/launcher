import { startTransition, useEffect, useState } from 'react'
import { festiveNow } from '../../lib/festive'
import { liveInterval } from '../../lib/liveInterval'

/**
 * Сколько миллисекунд осталось до `target`. Тикает раз в секунду и только
 * пока нужен (`on`); на нуле зовёт `onZero` один раз — окно само узнаёт,
 * что сундук снова готов. Время — службы (`festiveNow`): у сотрудника со
 * сдвинутыми часами события служба шлёт сроки по сдвинутым часам.
 */
export function useCountdown(target: number, on: boolean, onZero?: () => void): number {
  const [now, setNow] = useState(festiveNow)
  useEffect(() => {
    if (!on) return
    setNow(festiveNow())
    let fired = false
    return liveInterval(() => {
      const t = festiveNow()
      // A transition: an urgent tick every second restarted the background render of the shop feed from scratch.
      startTransition(() => setNow(t))
      if (!fired && t >= target) {
        fired = true
        onZero?.()
      }
    }, 1000)
  }, [target, on])
  return Math.max(0, target - now)
}
