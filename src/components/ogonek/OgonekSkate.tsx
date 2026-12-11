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
  // The pose is state (the sprite changes), the position is not: it moves the layer's transform directly, 25 times a second,
  // without a React render on every step. Rendering the whole ride per step made the sprite blink while the page under it
  // scrolled (owner 09.12.2026).
  const [pose, setPose] = useState<OgonekState | null>(null)
  const layer = useRef<HTMLDivElement>(null)
  const idleSince = useRef(Date.now())
  const abort = useRef<(() => void) | null>(null)

  useEffect(() => {
    const bump = () => {
      idleSince.current = Date.now()
    }
    // Someone is working with the launcher: a ride that is on stops at once instead of crossing the settings they scroll.
    const act = () => {
      bump()
      abort.current?.()
    }
    window.addEventListener('pointermove', bump, { passive: true })
    for (const e of ['pointerdown', 'keydown', 'wheel'] as const) window.addEventListener(e, act, { passive: true })
    return () => {
      window.removeEventListener('pointermove', bump)
      for (const e of ['pointerdown', 'keydown', 'wheel'] as const) window.removeEventListener(e, act)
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
      const finish = () => {
        stopTick?.()
        stopTick = null
        abort.current = null
        setPose(null)
        arm()
      }
      abort.current = finish
      stopTick = liveInterval(() => {
        const at = plan(performance.now() - t0)
        if (!at) return finish()
        const x = Math.round(at.x / CELL) * CELL
        if (layer.current) layer.current.style.transform = `translate3d(${x}px, 0, 0)`
        const next: OgonekState = at.trick ? trick : 'skate'
        setPose((cur) => (cur === next ? cur : next))
      }, TICK)
    }
    arm(true)
    return () => {
      dead = true
      clearTimeout(wait)
      stopTick?.()
      abort.current = null
      setPose(null)
    }
  }, [playing])

  if (!pose || playing) return null
  return (
    <div className="ogk-skate" ref={layer} aria-hidden style={{ transform: 'translate3d(-200px, 0, 0)' }}>
      <Ogonek state={pose} cell={CELL} />
    </div>
  )
}
