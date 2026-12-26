import { Activity, startTransition, useEffect, useState, type ReactNode } from 'react'
import { whenIdle } from '../lib/idle'

/**
 * Экран, который после первого захода не снимается, а прячется: место в прокрутке, картинки и разметка целы, возврат не
 * рисует его заново. Эффекты скрытого экрана React снимает сам — он не опрашивает сеть и не слушает клавиши.
 * warm — экран собирается заранее, в простое и кусками: первый заход тоже только показывает готовое.
 */
export function Keep({ on, warm = false, children }: { on: boolean; warm?: boolean; children: ReactNode }) {
  const [met, setMet] = useState(on)
  if (on && !met) setMet(true)
  useEffect(() => {
    if (met || !warm) return
    return whenIdle(() => startTransition(() => setMet(true)), 1200, 20000)
  }, [met, warm])
  return met || on ? <Activity mode={on ? 'visible' : 'hidden'}>{children}</Activity> : null
}
