import type { CosmeticItem } from '../../lib/gameProfile'
import type { ShopDay } from '../../lib/rubies'
import { dayOffers } from './shelfPicks'
import LIST from './shop-showcase.json'

/** Вещь → цвет, который берут чаще первого в каталоге. Тот же список у сайта: millida-web, launcher-shop/shop-showcase.json. */
const SHOWCASE: Readonly<Record<string, string>> = LIST
const NONE: ReadonlySet<string> = new Set()

/** Вещи со скидкой дня и ночного рынка: скидка привязана к основному цвету, он и остаётся на карточке. */
export const offerBases = (day: Pick<ShopDay, 'day' | 'nightMarket'> | null | undefined): ReadonlySet<string> =>
  day ? new Set(dayOffers(day).map(([c]) => c.item.code.split('~')[0]!)) : NONE

/**
 * Каталог, где у вещи первым стоит цвет для карточки: свой (полученный последним), иначе ходовой. Порядок самих вещей прежний,
 * исходный список не меняется: первым цветом каталога служба выдаёт подарки.
 */
export function faceFirst<C extends Pick<CosmeticItem, 'id' | 'baseId'>>(items: readonly C[], owned: ReadonlySet<string>, offers: ReadonlySet<string> = NONE, since: Readonly<Record<string, number>> = {}): C[] {
  const when = (i: number) => since[items[i]!.id] ?? 0
  const kin = new Map<string, number[]>()
  items.forEach((c, i) => {
    if (!c.baseId) return
    const at = kin.get(c.baseId)
    if (at) at.push(i)
    else kin.set(c.baseId, [i])
  })
  const out = items.slice()
  for (const [base, at] of kin) {
    let own = -1
    at.forEach((i, n) => {
      if (owned.has(items[i]!.id) && (own < 0 || when(i) > when(at[own]!))) own = n
    })
    const face = own >= 0 ? own : owned.has(base) || offers.has(base) || !SHOWCASE[base] ? 0 : at.findIndex((i) => items[i]!.id === base + '~' + SHOWCASE[base])
    if (face < 1) continue
    const order = [at[face]!, ...at.filter((_, n) => n !== face)]
    at.forEach((to, n) => (out[to] = items[order[n]!]!))
  }
  return out
}
