import type { Reward, ShopCard, ShopSource } from '../../lib/rubies'
import { lookSlotOf } from '../../state/shopLook'
import { byWorth } from '../daily/bonusReward'
import { passCols, seasonOf, type DailyView } from '../daily/track'
import { rarityRank } from './rarity'

export interface BonusNext {
  card: ShopCard
  source: ShopSource
  /** Сколько рубинов не хватает; 0 — хватает. */
  short: number
}

/**
 * Что герой примеряет сразу после «Забрать» (владелец 26.12.2026: бонус — «чтобы люди в магазин заходили и хотели покупать»):
 * вещь со скидкой, которую видно на теле. Хватает рубинов — самая редкая из доступных; не хватает ни на одну — ближайшая по цене.
 */
export function bonusNext(offers: readonly (readonly [ShopCard, ShopSource])[], balance: number): BonusNext | null {
  const list = offers
    .filter(([c]) => !c.owned && c.price > 0 && !!c.item.preview && !!lookSlotOf(c.item.slot, c.item.name))
    .map(([card, source]) => ({ card, source, short: Math.max(0, card.price - balance) }))
  const rank = (x: BonusNext) => rarityRank(x.card.item.rarity)
  return (
    list.filter((x) => !x.short).sort((a, b) => rank(b) - rank(a) || b.card.discountPct - a.card.discountPct || b.card.price - a.card.price)[0] ??
    list.sort((a, b) => a.short - b.short || rank(b) - rank(a))[0] ??
    null
  )
}

/** Лучший приз завтрашнего дня; в новогоднем календаре он есть не каждый день. */
export function tomorrowPrize(status: DailyView | null, own: boolean): Reward | null {
  if (!status) return null
  const day = seasonOf(status).day + 1
  const col = passCols(status, own).find((c) => c.n === day)
  return col ? ([...col.free, ...(own ? col.plus : [])].filter((r): r is Reward => r.kind !== 'MYSTERY').sort(byWorth)[0] ?? null) : null
}
