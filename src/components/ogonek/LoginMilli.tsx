import { useEffect, useState } from 'react'
import { reducedMotion } from '../milli/motion/reduced'
import { Ogonek } from './Ogonek'
import { FRAME_MS, ogonekFrames, type OgonekState } from './ogonekArt'

type Act = 'run' | 'wave' | 'dance' | 'joy' | 'ride' | 'trick' | 'cool'
/** Сколько раз проиграть кадры позы — по показу, одобренному владельцем 06.12 (показ-край.html). */
const times = (s: OgonekState, n: number) => ogonekFrames(s).length * FRAME_MS[s] * n
/** Круг: вбегает → машет ×3 → танцует ×3 → радуется ×2 → через раз проезд на скейте с трюком, иначе «крутой». */
function loop(lap: number): readonly { act: Act; ms: number }[] {
  const head = [
    { act: 'run' as const, ms: 2000 },
    { act: 'wave' as const, ms: times('wave', 3) },
    { act: 'dance' as const, ms: times('dance', 3) },
    { act: 'joy' as const, ms: times('joy', 2) },
  ]
  if (lap % 2) return [...head, { act: 'cool', ms: times('cool', 3) }]
  return [...head, { act: 'ride', ms: 1200 }, { act: 'trick', ms: 1100 }, { act: 'ride', ms: 1200 }]
}
const TRICKS: readonly OgonekState[] = ['kickflip', 'whirl', 'ollie']
const POSE: Record<Exclude<Act, 'trick'>, OgonekState> = { run: 'run', wave: 'wave', dance: 'dance', joy: 'joy', ride: 'skate', cool: 'cool' }

/**
 * Экран входа (владелец 06.12, третий круг): вместо персонажа с копьём — большой Милли, клетка 7.
 * Вбегает, машет, танцует, радуется; через круг проезжает на скейте с трюком, в остальные — позирует «крутым». «Уменьшить движение» — просто стоит и машет без смены кадров.
 */
export function LoginMilli() {
  const still = reducedMotion()
  const [{ lap, k }, setAt] = useState({ lap: 0, k: 0 })
  const plan = loop(lap)
  const step = plan[k]!
  useEffect(() => {
    if (still) return
    const id = window.setTimeout(() => setAt((p) => (p.k + 1 < loop(p.lap).length ? { lap: p.lap, k: p.k + 1 } : { lap: p.lap + 1, k: 0 })), step.ms)
    return () => clearTimeout(id)
  }, [lap, k, still, step.ms])
  const act: Act = still ? 'wave' : step.act
  const pose = act === 'trick' ? TRICKS[(lap / 2) % TRICKS.length]! : POSE[act]
  // Проезд (ride → trick → ride) — одна CSS-анимация на весь отрезок: ключ держится, пока он не кончится.
  const leg = act === 'ride' || act === 'trick' ? 'ride' + lap : act + lap + '-' + k
  return (
    <span className={'login-milli-big is-' + (act === 'trick' ? 'ride' : act)} key={leg} aria-hidden>
      <Ogonek state={pose} cell={7} />
    </span>
  )
}
