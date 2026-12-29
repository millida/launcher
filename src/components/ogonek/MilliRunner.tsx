import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { liveInterval } from '../../lib/liveInterval'
import { reducedMotion } from '../milli/motion/reduced'
import { Ogonek } from './Ogonek'
import { runnerAct, RUNNER_STALL_MS, type RunnerAct } from './runnerPlan'

const TICK = 100
const WALK_PX_S = 70
const SKATE_PX_S = 260

/**
 * Запуск (владелец 06.12, второй круг): пока ставится сборка, Милли идёт по полоске загрузки
 * над «Играть» и развлекает — идёт, лупит киркой, спотыкается, садится отдохнуть, катится
 * на скейте. Полоска застряла — засыпает. Кнопка лежит в ряду с clip-path, поэтому Милли
 * стоит `position: fixed` в body (портал: предки с transform сдвигали fixed) по прямоугольнику кнопки и в клики не попадает.
 */
export function MilliRunner({ pct }: { pct: number }) {
  const still = reducedMotion()
  const [, setTick] = useState(0)
  const t0 = useRef(performance.now())
  const x = useRef<number | null>(null)
  const lastPct = useRef({ pct, at: performance.now() })
  if (lastPct.current.pct !== pct) lastPct.current = { pct, at: performance.now() }

  useEffect(() => liveInterval(() => setTick((n) => n + 1), TICK), [])

  const btn = typeof document !== 'undefined' ? document.getElementById('playBtn') : null
  const r = btn?.getBoundingClientRect()
  if (!r || r.width < 40) return null

  const now = performance.now()
  const stalled = now - lastPct.current.at > RUNNER_STALL_MS
  const act: RunnerAct = still ? { pose: 'work', move: 'edge' } : runnerAct(now - t0.current, stalled)
  const margin = 34
  const edge = Math.min(r.right - margin, Math.max(r.left + margin, r.left + (r.width * pct) / 100))
  const start = r.left + margin
  let cur = x.current ?? start
  if (act.move === 'edge') cur = edge
  else if (act.move === 'walk') cur = cur < edge ? Math.min(edge, cur + (WALK_PX_S * TICK) / 1000) : edge
  else if (act.move === 'ride') cur = act.restart ? start : Math.min(edge, cur + (SKATE_PX_S * TICK) / 1000)
  x.current = cur
  const pose = act.move === 'ride' && cur >= edge ? 'ollie' : act.pose

  return createPortal(
    <span className={'ogk-run' + (act.trip ? ' is-trip' : '')} style={{ left: Math.round(cur), top: Math.round(r.top) + 6, transform: 'translate(-50%, -100%)' }} aria-hidden>
      <Ogonek state={pose} cell={2} />
    </span>,
    document.body,
  )
}
