import type { OgonekState } from './ogonekArt'

/** Что Милли делает на полоске загрузки в момент `t` от начала. */
export interface RunnerAct {
  pose: OgonekState
  /** edge — стоит у края заливки, walk — идёт к нему, ride — катится от начала кнопки. */
  move: 'edge' | 'walk' | 'ride'
  /** Споткнулся: короткий клевок вперёд (CSS). */
  trip?: boolean
  /** Первый тик проезда: вернуться к началу кнопки. */
  restart?: boolean
}

/** Полоска не двигается дольше — Милли засыпает у края. */
export const RUNNER_STALL_MS = 12000

/** Круг сценок, мс: идёт → лупит киркой → идёт → спотыкается → отдыхает → катится на скейте. */
export const RUNNER_LOOP: readonly { ms: number; act: RunnerAct }[] = [
  { ms: 3500, act: { pose: 'walk', move: 'walk' } },
  { ms: 2600, act: { pose: 'work', move: 'edge' } },
  { ms: 1800, act: { pose: 'walk', move: 'walk' } },
  { ms: 900, act: { pose: 'surprise', move: 'edge', trip: true } },
  { ms: 3000, act: { pose: 'sit', move: 'edge' } },
  { ms: 3200, act: { pose: 'skate', move: 'ride' } },
]

const LOOP_MS = RUNNER_LOOP.reduce((s, a) => s + a.ms, 0)

export function runnerAct(t: number, stalled: boolean): RunnerAct {
  if (stalled) return { pose: 'sleep', move: 'edge' }
  let k = ((t % LOOP_MS) + LOOP_MS) % LOOP_MS
  for (const a of RUNNER_LOOP) {
    if (k < a.ms) return a.act.move === 'ride' && k < 120 ? { ...a.act, restart: true } : a.act
    k -= a.ms
  }
  return RUNNER_LOOP[0]!.act
}
