import type { ShopCard } from '../../lib/rubies'

/**
 * Показ скидки магазина до 30.12: `?sale=20`. `&saleEnds=90` — кончится через столько секунд после открытия страницы,
 * чтобы увидеть, как цены возвращаются. Числа считаются как в службе (millida-services #632, shop-sale.ts).
 */
const q = () => new URLSearchParams(typeof location === 'undefined' ? '' : location.search)
const born = Date.now()

const demoSale = () => {
  const pct = Number(q().get('sale'))
  if (!(pct > 0 && pct < 100)) return null
  const left = Number(q().get('saleEnds'))
  return { pct, endsAt: left > 0 ? new Date(born + left * 1000).toISOString() : '2027-01-02T21:00:00.000Z' }
}

const off = (price: number, pct: number) => Math.round((price * (100 - pct)) / 1000) * 10
const running = () => {
  const s = demoSale()
  return s && Date.parse(s.endsAt) > Date.now() ? s : null
}

/** Цена, которую сейчас спишет «служба». */
export const chargedNow = (price: number): number => {
  const s = running()
  return s ? off(price, s.pct) : price
}

/** Сундук во время распродажи: новая цена и прежняя, как их назовёт служба. */
export function saleOnCase<T extends { price: number; ofDay: boolean; currency?: string; multi?: { price: number } | null }>(c: T): T {
  const s = running()
  if (!s || c.ofDay || c.currency === 'shards') return c
  return { ...c, price: off(c.price, s.pct), priceWas: c.price, ...(c.multi ? { multi: { ...c.multi, price: off(c.multi.price, s.pct), priceWas: c.multi.price } } : null) }
}
/** Полки эффектов во время распродажи. */
export function saleOnEffects<T extends { shelves: { items: { price: number }[] }[] }>(view: T): T {
  const s = running()
  return s ? { ...view, shelves: view.shelves.map((x) => ({ ...x, items: x.items.map((i) => ({ ...i, price: off(i.price, s.pct), priceWas: i.price, sale: s })) })) } : view
}

interface Goods { priceRubies?: number; caseOnly?: boolean; variants?: { price?: number }[] }
/** Каталог службы во время скидки: новая цена, прежняя, срок и плашка для старых лаунчеров. */
export function saleInCatalog<T extends Goods>(items: T[]): T[] {
  const s = running()
  if (!s) return items
  return items.map((x) => {
    if (!x.priceRubies || x.caseOnly) return x
    const variants = x.variants?.map((v) => (v.price ? { ...v, price: off(v.price, s.pct), priceWas: v.price } : v))
    return { ...x, priceRubies: off(x.priceRubies, s.pct), priceWas: x.priceRubies, sale: s, priceRise: { at: s.endsAt, pct: Math.round((100 * s.pct) / (100 - s.pct)) }, ...(variants ? { variants } : null) }
  })
}

/** Полка дня: своя скидка и общая не складываются, берётся лучшая. */
export function saleOnShelf<T extends { day: { featured: ShopCard; deal: ShopCard; items: ShopCard[]; forYou: ShopCard[] } }>(shop: T): T {
  const s = running()
  if (!s) return shop
  const cut = (c: ShopCard): ShopCard => (c && c.discountPct < s.pct && !c.fragments ? { ...c, discountPct: s.pct, price: off(c.basePrice, s.pct) } : c)
  return { ...shop, day: { ...shop.day, featured: cut(shop.day.featured), deal: cut(shop.day.deal), items: shop.day.items.map(cut), forYou: shop.day.forYou.map(cut) } }
}
