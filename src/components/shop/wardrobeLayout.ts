import type { CosmeticItem } from '../../lib/gameProfile'
import { recommend } from '../../lib/recommend'
import type { Rarity, SetColorwayView, SetView } from '../../lib/rubies'
import type { ItemSort } from '../../state/shopTab'
import { rarityRank } from './rarity'

export const ITEM_CATEGORIES = [
  { id: 'cape', label: 'Плащи' }, { id: 'wings', label: 'Крылья' },
  { id: 'hat', label: 'Шапки' }, { id: 'body', label: 'Одежда' },
  { id: 'back', label: 'Спина' }, { id: 'pet', label: 'Питомцы' },
  { id: 'emote', label: 'Эмоции' }, { id: 'fx', label: 'Эффекты' },
] as const
export type Cat = (typeof ITEM_CATEGORIES)[number]['id']

export const CAT_OF: Record<string, Cat> = {
  CAPE: 'cape', WINGS: 'wings',
  HAT: 'hat', HEAD: 'hat', FACE: 'hat', EARS: 'hat',
  TOP: 'body', PANTS: 'body', SKIRT: 'body', SHOES: 'body', FEET: 'body', FULL_BODY: 'body', WAIST: 'body', ARMS: 'body', SHOULDERS: 'body', SHOULDER: 'body', HAND: 'body',
  BACK: 'back', PET: 'pet', EMOTE: 'emote',
  ACCESSORY: 'body',
  EFFECT: 'fx',
}

/** Якорь раздела вещей в ленте. */
export const catAnchor = (id: Cat) => 'shop-cat-' + id

/** Разделы ленты сверху вниз: в этом же порядке стоят кнопки полосы, иначе она прыгала бы при прокрутке. */
export const SHOP_ANCHORS = [
  { id: 'shop-popular', icon: 'top', label: 'Популярное' },
  { id: 'shop-plus', icon: 'plus', label: 'PLUS' }, { id: 'shop-rubies', icon: 'rubies', label: 'Рубины' },
  { id: 'shop-pass', icon: 'pass', label: 'Пропуск' }, { id: 'shop-cases', icon: 'cases', label: 'Сундуки' },
  { id: 'shop-sets', icon: 'sets', label: 'Наборы' },
] as const
export const SKIN_ANCHORS = [
  { id: 'shop-skins', icon: 'mine', label: 'Мои' }, { id: 'shop-skin-catalog', icon: 'new', label: 'Новые' },
  { id: 'shop-skins-top', icon: 'top', label: 'Топ' }, { id: 'shop-skins-random', icon: 'random', label: 'Случайные' },
  { id: 'shop-skins-search', icon: 'search', label: 'Поиск' },
] as const

/** Свои и игровой занимают места в тех же трёх рядах. Свои никогда не теряются. */
export function caseShelf<T extends { id: string }>(
  shown: readonly T[], owned: ReadonlySet<string>, separate: number, play: boolean,
): T[] {
  const own = shown.filter((c) => owned.has(c.id))
  const room = Math.max(0, 12 - separate - Number(play) - own.length)
  const rest = shown.filter((c) => !owned.has(c.id))
  // При нехватке мест сохраняем единственные входы в осколочный и мифический ящики.
  if (!room) return own
  const keep = new Set(rest.filter((c) => ['wings', 'effects', 'mythic', 'shards'].includes(c.id)).slice(-room))
  for (const c of rest) {
    if (keep.size >= room) break
    keep.add(c)
  }
  return [...own, ...rest.filter((c) => keep.has(c))]
}

/** Сколько первых карточек занять вдвое шире, чтобы последний ряд из `cols` был полным. */
export const wideFill = (count: number, cols: number): number => (cols - (count % cols)) % cols

/** Самые редкие вещи, каждая — в одной расцветке. В «Мифическом» ящике больше тысячи вещей: поиск повтора перебором подвешивал окно на секунду. */
export function rarestItems<T extends { code: string; rarity: Rarity }>(items: readonly T[], n: number): T[] {
  const seen = new Set<string>()
  const out: T[] = []
  for (const item of [...items].sort((a, b) => rarityRank(b.rarity) - rarityRank(a.rarity))) {
    if (out.length === n) break
    const base = item.code.split('~')[0]!
    if (seen.has(base)) continue
    seen.add(base)
    out.push(item)
  }
  return out
}

type Stats = { sales: number; released: string }
/** В каталоге одна и та же статистика вещи повторяется у каждой расцветки. */
export function itemStats(items: readonly Pick<CosmeticItem, 'id' | 'baseId' | 'sold30d' | 'sales30d' | 'releasedAt'>[]) {
  const stats = new Map<string, Stats>()
  for (const item of items) {
    const code = item.baseId ?? item.id.split('~')[0]!
    const previous = stats.get(code)
    const released = item.releasedAt ?? ''
    stats.set(code, {
      sales: Math.max(previous?.sales ?? 0, item.sold30d ?? item.sales30d ?? 0),
      released: previous && previous.released > released ? previous.released : released,
    })
  }
  return stats
}

/** У наборов нет собственной статистики продаж и дат в API. Используем покупки
 * уникальных вещей выбранной расцветки и дату выхода самой новой из них. */
export function orderSets(
  sets: readonly SetView[], sort: ItemSort, wayOf: (set: SetView) => SetColorwayView,
  stats: ReadonlyMap<string, Stats>, rankOf: (way: SetColorwayView) => number, epicRank: number,
): SetView[] {
  const rows = sets.map((set) => {
    const way = wayOf(set)
    const codes = new Set(way.items.map(({ item }) => item.code.split('~')[0]!))
    let sales = 0
    let released = ''
    for (const code of codes) {
      const stat = stats.get(code)
      if (!stat) continue
      sales += stat.sales
      if (stat.released > released) released = stat.released
    }
    return { set, price: way.price, rank: rankOf(way), sales, released }
  })
  if (sort === 'rec') {
    return recommend(rows, { sales: (r) => r.sales, released: (r) => r.released, rank: (r) => r.rank, epicRank }).map((r) => r.set)
  }
  rows.sort((a, b) => {
    const fresh = b.released.localeCompare(a.released)
    const popular = b.sales - a.sales
    switch (sort) {
      case 'asc': return a.price - b.price || popular
      case 'desc': return b.price - a.price || popular
      case 'rar': return b.rank - a.rank || popular
      case 'new': return fresh || b.rank - a.rank
      case 'pop': return popular || fresh
    }
  })
  return rows.map((r) => r.set)
}
