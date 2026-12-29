import { useUi } from '../state/ui'
import { motionLevel, stepDown } from './level'

/** Две рваные смены экрана подряд — уровень движения ниже: на слабом ПК игрок видит ровное, а не красивое. */
const WATCH_MS = 360
const SLOW_P95_MS = 24

let bad = 0

export function p95(list: number[]): number {
  if (!list.length) return 0
  const s = [...list].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(s.length * 0.95))]!
}

export function initMeter() {
  let raf = 0
  useUi.subscribe((s, p) => {
    if (s.screen === p.screen || motionLevel() === 'off') return
    cancelAnimationFrame(raf)
    const gaps: number[] = []
    let last = 0
    let start = 0
    const tick = (t: number) => {
      if (document.hidden) return
      start ||= t
      if (last) gaps.push(t - last)
      last = t
      if (t - start < WATCH_MS) raf = requestAnimationFrame(tick)
      else {
        // Самый долгий кадр — отрисовка самого экрана: он есть и без движения, судим по остальным.
        gaps.sort((a, b) => a - b).pop()
        bad = p95(gaps) > SLOW_P95_MS ? bad + 1 : 0
        if (bad >= 2) {
          bad = 0
          stepDown()
        }
      }
    }
    raf = requestAnimationFrame(tick)
  })
}
