import { useEffect, useRef } from 'react'
import { noted } from '../../lib/noted'
import type { SkinViewEngine } from '../../vendor/mine3d'
import type { Plinth } from './plinth'

const FONT = 'Unbounded'

/**
 * Пьедестал под героем лобби: появляется, когда известен номер, и выезжает из пола вместе с ним. `onChange` — он встал или
 * убран: кадр и тень под подошвами подгоняются заново. `seen` — героя уже видно; иначе пьедестал сразу стоит.
 */
export function usePlinth(engine: SkinViewEngine | null, ready: number, number: number | null, seen: () => boolean, onChange: () => void) {
  const plinth = useRef<Plinth | null>(null)
  const change = useRef(onChange)
  change.current = onChange
  useEffect(() => {
    if (!engine || !ready || !number) return
    let alive = true
    void Promise.all([import('./plinth'), document.fonts.load(`800 100px ${FONT}`).catch(() => null)]).then(([m]) => {
      if (!alive) return
      plinth.current = new m.Plinth(engine, number, FONT, !seen())
      change.current()
    }, noted('plinth'))
    return () => {
      alive = false
      if (!plinth.current) return
      plinth.current.dispose()
      plinth.current = null
      change.current()
    }
  }, [engine, ready, number])
  return plinth
}
