import type { ItemRef, SetColorwayView } from '../../lib/rubies'
import { rarityRank } from './rarity'

/** Места, которые закрывает костюм целиком: верх, штаны и юбка при нём не надеваются. */
const COVERED_BY_BODY = ['TOP', 'PANTS', 'SKIRT']

/**
 * Что из набора встаёт на фигуру. В «Новогоднем наборе» полсотни вещей на одни и те же места: на персонаже
 * из каждого места одна вещь, самая дорогая, при ничьей — редкая. Остальные у игрока появляются при покупке.
 */
export function fitSlots(way: SetColorwayView): ItemRef[] {
  const best = new Map<string, SetColorwayView['items'][number]>()
  for (const x of way.items) {
    const cur = best.get(x.item.slot)
    if (!cur || x.price > cur.price || (x.price === cur.price && rarityRank(x.item.rarity) > rarityRank(cur.item.rarity))) best.set(x.item.slot, x)
  }
  const body = best.has('FULL_BODY')
  return way.items.filter((x) => best.get(x.item.slot) === x && !(body && COVERED_BY_BODY.includes(x.item.slot))).map((x) => x.item)
}
