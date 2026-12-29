/** Какой пьедестал положен номеру: первый, красивый, обычный. */
export type Rank = 'first' | 'fine' | 'plain'

/** Сами по себе дорогие: по продажам номеров в Telegram (analysis/2026-12-26_номера/ПРОЕКТ.md). */
const LUCKY = new Set([69, 77, 100, 1000, 1337, 2027])
/** Золото должно быть редким: первая десятка, счастливые, одинаковые цифры и лесенка вверх от трёх знаков. */
export function rankOf(n: number): Rank {
  if (n === 1) return 'first'
  if (n <= 10 || LUCKY.has(n)) return 'fine'
  const s = String(n)
  if (s.length < 3) return 'plain'
  const step = s.charCodeAt(1) - s.charCodeAt(0)
  return (step === 0 || step === 1) && [...s].every((c, i) => !i || c.charCodeAt(0) - s.charCodeAt(i - 1) === step) ? 'fine' : 'plain'
}

const ORDER: Record<Rank, number> = { first: 0, fine: 1, plain: 2 }
/** Чем похвастаться: первый, потом красивый, потом самый ранний. */
export const bestNumber = (all: readonly number[]): number | null => [...all].filter((n) => n > 0).sort((a, b) => ORDER[rankOf(a)] - ORDER[rankOf(b)] || a - b)[0] ?? null
