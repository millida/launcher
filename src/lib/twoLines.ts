/**
 * Имя вещи всегда в две строки и целиком: многоточие прятало самое важное слово («Голова аниматронного…»).
 * Возвращает длину более длинной строки при лучшем переносе по словам; карточка по ней уменьшает кегль (shop-card.css).
 * 0 — имя короткое, кегль обычный.
 */
export function twoLineWidth(name: string, roomy = 15): number {
  const words = name.trim().split(/\s+/)
  const size = (from: number, to: number) => words.slice(from, to).join(' ').length
  let best = size(0, words.length)
  for (let i = 1; i < words.length; i++) best = Math.min(best, Math.max(size(0, i), size(i, words.length)))
  return best > roomy ? best : 0
}
