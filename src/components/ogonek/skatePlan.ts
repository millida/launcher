/**
 * Путь проезда: въезд из-за левого края, трюк на месте у левого края (там в лобби пустой снег,
 * а не карточка «Играть»), выезд за правый край.
 * Возвращает функцию времени: `{x, trick}` или null, когда проезд кончился.
 */
export const SKATE_PX_PER_S = 260
/** Где трюк: доля ширины окна от левого края. */
export const SKATE_TRICK_AT = 0.06

export function skatePlan(viewW: number, spriteW: number, trickMs: number) {
  const from = -spriteW
  const mid = Math.round(viewW * SKATE_TRICK_AT)
  const to = viewW
  const inMs = ((mid - from) / SKATE_PX_PER_S) * 1000
  const outMs = ((to - mid) / SKATE_PX_PER_S) * 1000
  return (t: number): { x: number; trick: boolean } | null => {
    if (t < inMs) return { x: from + (t / 1000) * SKATE_PX_PER_S, trick: false }
    if (t < inMs + trickMs) return { x: mid, trick: true }
    const u = t - inMs - trickMs
    if (u < outMs) return { x: mid + (u / 1000) * SKATE_PX_PER_S, trick: false }
    return null
  }
}
