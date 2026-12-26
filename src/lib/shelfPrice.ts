import { api } from './api'
import { payablePrice, quoteWardrobe, type ShopCard, type ShopDay, type ShopSource } from './rubies'

/** Цена вещи и витрина, на которой служба её по этой цене продаст. */
export interface Offer {
  price: number
  source: ShopSource
}

/** Самая дешёвая полка магазина для каждой вещи; ушедшие и купленные карточки не в счёт. */
export function shelfOffers(shop: ShopDay | null | undefined, now = Date.now()): Map<string, Offer> {
  const out = new Map<string, Offer>()
  const put = (source: ShopSource, cards: (ShopCard | null | undefined)[] | undefined) => {
    for (const c of cards ?? []) {
      if (!c || c.owned || !payablePrice(c.price) || (c.leavesAt && Date.parse(c.leavesAt) <= now)) continue
      const best = out.get(c.item.code)
      if (!best || c.price < best.price) out.set(c.item.code, { price: c.price, source })
    }
  }
  put('featured', [shop?.day?.featured])
  put('deal', [shop?.day?.deal])
  put('day', shop?.day?.items)
  put('forYou', shop?.day?.forYou)
  put('night', shop?.nightMarket?.cards)
  return out
}

/**
 * Вещь из гардероба и примерки стоит столько же, сколько на своей карточке в магазине: скидку дня
 * гардероб не знает и брал за вещь дня полную цену (700 вместо 490). null — не продаётся.
 */
export const cheapest = (shelves: ReadonlyMap<string, Offer>, code: string, wardrobe: number | null | undefined): Offer | null => {
  if (!payablePrice(wardrobe)) return null
  const shelf = shelves.get(code)
  return shelf && shelf.price < wardrobe ? shelf : { price: wardrobe, source: 'wardrobe' }
}

export const loadShelves = () => api<ShopDay>('/rubies/shop').then((shop) => shelfOffers(shop))

/** Витрина не ответила — остаётся цена гардероба: покупка от неё не зависит. */
export async function quoteFitting(codes: string[]): Promise<Map<string, Offer | null>> {
  const [wardrobe, shelves] = await Promise.all([quoteWardrobe(codes), loadShelves().catch(() => new Map<string, Offer>())])
  return new Map([...wardrobe].map(([code, price]) => [code, cheapest(shelves, code, price)] as const))
}
