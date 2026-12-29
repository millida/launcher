import { track } from './telemetry'

/**
 * За сколько герой в магазине стал объёмным и чего ждал. Пока 3D не пришло, на пьедестале плоская картинка: 29.12.2026
 * её приняли за поломку (десять секунд на RTX 5060), а сказать, у скольких так, было нечем.
 * Шаги — миллисекунды от открытия: `worn` — узнали, что надето, `idle` — разрешили собирать сцену, `dressed` — вещи встали.
 */
export type HeroStep = 'worn' | 'idle' | 'dressed'
export type HeroEnd = 'shown' | 'nogl' | 'left' | 'late'

/** Дольше не ждём: столько смотреть на плоскую картинку — уже сбой, а не загрузка. */
export const LATE_MS = 20_000
/** Заглянул и ушёл: о загрузке это ничего не говорит. */
const GLANCE_MS = 1500

interface Clock {
  at: number
  steps: Partial<Record<HeroStep, number>>
  late: ReturnType<typeof setTimeout>
}
let clock: Clock | null = null
/** Дальше в этом запуске герой уже стоит: второй раз «показан» — это ноль, а не загрузка. */
let shown = false
const since = (c: Clock) => Math.round(performance.now() - c.at)

export function heroOpened(): void {
  if (clock) return
  clock = { at: performance.now(), steps: {}, late: setTimeout(() => heroEnd('late'), LATE_MS) }
}

export function heroStep(step: HeroStep): void {
  if (clock) clock.steps[step] ??= since(clock)
}

/** Итог пишется один раз на открытие. */
export function heroEnd(how: HeroEnd): void {
  const c = clock
  if (!c) return
  clock = null
  clearTimeout(c.late)
  const ms = since(c)
  if (how === 'left' && ms < GLANCE_MS) return
  if (how === 'shown') {
    if (shown) return
    shown = true
  }
  track('perf', { what: 'hero3d', screen: 'shop', how, ...c.steps }, { durationMs: ms, ok: how === 'shown' })
}
