/**
 * Что под курсором и как давно он ожил. Одно на окно: сколько бы героев ни стояло на экранах, слушатель один,
 * вёрстку он не спрашивает — место кнопки читает взгляд, четыре раза в секунду.
 */
export type Mood = 'ready' | 'want' | 'see'
export interface Interest {
  el: Element
  mood: Mood
}

/** На «Играть» герой подбирается, к плиткам и бонусу тянется, на вещь в сетке просто смотрит. */
const DRAWS: readonly (readonly [string, Mood])[] = [
  ['#playBtn, [data-hero="ready"]', 'ready'],
  ['.ht, .dk-chest, .reco, [data-hero="want"]', 'want'],
  ['.sic, [data-hero="see"]', 'see'],
]

/** `at` — курсор двинулся, `acted` — игрок что-то сделал: нажал или навёл на вещь. */
export const pointer = { x: 0, y: 0, at: -Infinity, acted: -Infinity, inside: false, over: null as Interest | null }

/** Курсор забыли на кнопке: столько герой ещё держится, потом живёт сам. */
const PATIENCE_MS = 12_000
/** Что сейчас зовёт героя. */
export const calling = (): Interest | null => (pointer.inside && pointer.over && performance.now() - pointer.at < PATIENCE_MS ? pointer.over : null)

let listening = false
export function listenPointer(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  const quiet = { passive: true, capture: true } as const
  window.addEventListener(
    'pointermove',
    (e) => {
      pointer.x = e.clientX
      pointer.y = e.clientY
      pointer.at = performance.now()
      pointer.inside = true
    },
    quiet,
  )
  window.addEventListener(
    'pointerover',
    (e) => {
      pointer.over = drawn(e.target instanceof Element ? e.target : null)
      if (pointer.over?.mood === 'see') pointer.acted = performance.now()
    },
    quiet,
  )
  for (const act of ['pointerdown', 'keydown'] as const) window.addEventListener(act, () => void (pointer.acted = performance.now()), quiet)
  document.documentElement.addEventListener('pointerleave', () => {
    pointer.inside = false
    pointer.over = null
  })
}

export function drawn(at: Element | null): Interest | null {
  if (!at) return null
  for (const [sel, mood] of DRAWS) {
    const el = at.closest(sel)
    if (el) return { el, mood }
  }
  return null
}
