/**
 * Что под курсором и как давно он ожил. Одно на окно: сколько бы героев ни стояло на экранах, слушатель один,
 * вёрстку он не спрашивает — место кнопки читает взгляд, четыре раза в секунду.
 */
export type Mood = 'ready' | 'want'
export interface Interest {
  el: Element
  mood: Mood
}

/** На «Играть» герой подбирается, к магазину, бонусу и вещам — тянется. */
const DRAWS: readonly (readonly [string, Mood])[] = [
  ['#playBtn, [data-hero="ready"]', 'ready'],
  ['.ht, .dk-chest, .reco, [data-hero="want"]', 'want'],
]

export const pointer = { x: 0, y: 0, at: -Infinity, inside: false, over: null as Interest | null }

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
    },
    quiet,
  )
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
