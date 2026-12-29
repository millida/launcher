let current: HTMLMediaElement | null = null

/** Звучит одно: голосовое и кружок одновременно не играют никогда. */
export function takeSound(el: HTMLMediaElement): void {
  if (current && current !== el) current.pause()
  current = el
}

export function dropSound(el: HTMLMediaElement): void {
  el.pause()
  if (current === el) current = null
}

const RATE_KEY = 'm-voice-rate'
export const RATES = [1, 1.5, 2] as const

export const savedRate = (): number => {
  const v = Number(localStorage.getItem(RATE_KEY))
  return (RATES as readonly number[]).includes(v) ? v : 1
}

export function nextRate(now: number): number {
  const next = RATES[(RATES.indexOf(now as (typeof RATES)[number]) + 1) % RATES.length]!
  localStorage.setItem(RATE_KEY, String(next))
  return next
}
