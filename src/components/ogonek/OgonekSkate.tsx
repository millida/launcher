import { useEffect, useRef, useState } from 'react'
import { useGame } from '../../state/game'
import { liveInterval } from '../../lib/liveInterval'
import { liteOn } from '../../lib/liteMode'
import { reducedMotion } from '../milli/motion/reduced'
import { Ogonek } from './Ogonek'
import { FRAME_MS, ogonekFrames, type OgonekState } from './ogonekArt'
import { skatePlan } from './skatePlan'

/**
 * Огонёк на скейте (штаб 06.12.2026): раз в 4–7 мин простоя (владелец 06.12: «очень редко», внимание не перетягивать) проезжает по низу окна,
 * у левого края — случайный трюк (кикфлип, вертушка, олли), и уезжает. Не мешает: клики
 * проходят сквозь него. Нет при «уменьшить движение», в лёгком режиме и пока идёт игра.
 * «Гриндит» — только у перил, в простое не используется.
 */
const CELL = 2
const TICK = 40

export function OgonekSkate() {
  const playing = useGame((s) => s.list.length > 0)
  const [ride, setRide] = useState<{ x: number; pose: OgonekState } | null>(null)
  const idleSince = useRef(Date.now())

  useEffect(() => {
    const bump = () => {
      idleSince.current = Date.now()
    }
    const evs = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const
    for (const e of evs) window.addEventListener(e, bump, { passive: true })
    return () => {
      for (const e of evs) window.removeEventListener(e, bump)
    }
  }, [])

  useEffect(() => {
    if (playing) return
    let dead = false
    let wait = 0
    let stopTick: (() => void) | null = null
    // DEV: `?skate=1` — проезд через 1,5 с, без ожидания простоя (снимки).
    const demo = import.meta.env.DEV && new URLSearchParams(location.search).get('skate') === '1'
    const arm = (first = false) => {
      wait = window.setTimeout(go, demo && first ? 1500 : 240_000 + Math.random() * 180_000)
    }
    const go = () => {
      if (dead) return
      const quiet = Date.now() - idleSince.current
      if (reducedMotion() || (!demo && (liteOn() || document.hidden || quiet < 240_000))) return arm()
      const trick = (['kickflip', 'whirl', 'ollie'] as const)[Math.floor(Math.random() * 3)]!
      const plan = skatePlan(window.innerWidth, 41 * CELL, ogonekFrames(trick).length * FRAME_MS[trick])
      const t0 = performance.now()
      stopTick = liveInterval(() => {
        const at = plan(performance.now() - t0)
        if (!at) {
          stopTick?.()
          stopTick = null
          setRide(null)
          return arm()
        }
        setRide({ x: Math.round(at.x / CELL) * CELL, pose: at.trick ? trick : 'skate' })
      }, TICK)
    }
    arm(true)
    return () => {
      dead = true
      clearTimeout(wait)
      stopTick?.()
      setRide(null)
    }
  }, [playing])

  if (!ride || playing) return null
  return (
    <div className="ogk-skate" aria-hidden style={{ transform: `translateX(${ride.x}px)` }}>
      <Ogonek state={ride.pose} cell={CELL} />
    </div>
  )
}
