import type { CosmeticItem } from '../../lib/gameProfile'
import type { ItemRef, ShopCard, ShopDay, ShopSource } from '../../lib/rubies'
import { priceCut } from '../../lib/shopSale'
import { chestOf } from './chestOnly'
import { normRarity } from './rarity'

/** Верхние полки магазина (24.12.2026): предложения дня, затем то, что чаще всего берут за 30 дней. */
export type Offer = [ShopCard, ShopSource]

/** Вещь дня и скидки, затем ночной рынок. Своё и без скидки на полку не попадает; одна вещь стоит один раз, где дешевле. */
export function dayOffers(day: Pick<ShopDay, 'day' | 'nightMarket'>): Offer[] {
  const d = day.day
  const all: Offer[] = [
    ...(d.featured ? [[d.featured, 'featured'] as Offer] : []),
    ...(d.deal ? [[d.deal, 'deal'] as Offer] : []),
    ...d.items.map((c): Offer => [c, 'day']),
    ...(day.nightMarket?.cards ?? []).map((c): Offer => [c, 'night']),
  ]
  const best = new Map<string, number>()
  for (const [c] of all) best.set(c.item.code, Math.min(best.get(c.item.code) ?? Infinity, c.price))
  const seen = new Set<string>()
  return all.filter(([c]) => {
    if (c.owned || c.discountPct <= 0 || c.price <= 0 || c.price !== best.get(c.item.code) || seen.has(c.item.code)) return false
    seen.add(c.item.code)
    return true
  })
}

/** Карточка полки дня, по которой вещь продаётся сейчас. Гардероб — не полка: его цену даёт служба. */
export const liveOffer = (day: Pick<ShopDay, 'day' | 'nightMarket'> | null, code: string, source: ShopSource | undefined): Offer | null =>
  !day || !source || source === 'wardrobe' ? null : (dayOffers(day).find(([c, s]) => c.item.code === code && s === source) ?? null)

const sold = (c: CosmeticItem) => c.sold30d ?? c.sales30d ?? 0

/** Самые продаваемые: только то, что можно купить любому, без своего и без вещей полки выше. */
export function bestsellers(items: readonly CosmeticItem[], owned: ReadonlySet<string>, skip: ReadonlySet<string>, limit: number): CosmeticItem[] {
  const seen = new Set<string>()
  return items
    .filter((c) => (c.priceRubies ?? 0) > 0 && sold(c) > 0 && !c.subShop && !c.staffOnly && !owned.has(c.id) && !skip.has(c.id) && chestOf({ rarity: normRarity(c.rarity), caseOnly: c.caseOnly, caseCode: c.caseCode, channel: c.channel, access: c.access }) === null)
    .sort((a, b) => sold(b) - sold(a) || (b.priceRubies ?? 0) - (a.priceRubies ?? 0))
    .filter((c) => {
      const base = c.baseId ?? c.id
      if (seen.has(base)) return false
      seen.add(base)
      return true
    })
    .slice(0, limit)
}

export const itemCard = (c: CosmeticItem): ShopCard => {
  const item: ItemRef = { code: c.id, name: c.name, slot: c.slot, rarity: normRarity(c.rarity) ?? 'COMMON', preview: c.preview ?? null }
  const cut = priceCut(c)
  return { item, price: c.priceRubies ?? 0, basePrice: cut?.was ?? c.priceRubies ?? 0, discountPct: cut?.pct ?? 0, owned: false, leavesAt: '' }
}

/** Опыт с порядком полок: контрольной группе остаётся прежний порядок, без опыта полки видят все. */
export const shelvesOn = (experiments?: Record<string, string>): boolean => (experiments?.shelves_v2 ?? 'on') === 'on'
