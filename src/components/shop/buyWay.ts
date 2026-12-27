/**
 * Чем покупается товар с карточки. Один список на все виды: 18.12.2026 эффекты убийства попали в общую сетку вещей,
 * а покупки за их кнопкой не оказалось — цена стояла, нажатие только выбирало карточку.
 */
export type BuyWay = 'item' | 'effect' | 'chest' | 'sub'

export interface Sellable {
  price: number
  owned: boolean
  /** Вещь каталога: покупается витриной (`/rubies/shop/buy`). */
  item?: unknown
  /** Эффект мода — убийство, серия: своя ручка (`/cosmetics/effects/buy`). */
  fx?: unknown
  /** Только из сундука. */
  chest?: string | null
  /** Вещь Лавки, а подписки нет: служба её не продаст, кнопка ведёт к подписке. */
  locked?: boolean
}

/** null — покупать нечего: своё, бесплатное. У всего, что с ценой, способ обязан быть. */
export function buyWay(e: Sellable): BuyWay | null {
  if (e.owned) return null
  if (e.chest != null) return 'chest'
  if (e.price <= 0) return null
  if (e.locked) return 'sub'
  if (e.fx) return 'effect'
  return e.item ? 'item' : null
}
