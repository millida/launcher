/**
 * Скидка на вещи магазина по расписанию службы (millida-services #632): 30.12.2026 — 02.01.2027, −20 %.
 *
 * Каталог приносит у вещи новую цену `priceRubies`, прежнюю `priceWas` и `sale`. Он живёт в памяти до часа и лежит на диске
 * с прошлого запуска, а скидка кончается в минуту: поэтому конец считает сам лаунчер (`settleSale`), не дожидаясь нового
 * каталога. Списывает всё равно служба: цену перед покупкой называет `shop/quote`, расхождение с `expect` она не проводит.
 */
export interface ShopSale {
  pct: number
  /** Конец, UTC. */
  endsAt: string
}

interface OnSale {
  priceRubies?: number
  priceWas?: number
  sale?: ShopSale
  priceRise?: { at: string; pct: number }
  variants?: { price?: number; priceWas?: number }[]
}

/** Часы службы, когда они известны (их даёт магазин), иначе часы ПК. */
let clock: () => number = () => Date.now()
export const setSaleClock = (now: () => number) => void (clock = now)
export const saleNow = (): number => clock()

export const saleOver = (sale: ShopSale | null | undefined, now: number): boolean => !!sale && !(Date.parse(sale.endsAt) > now)

const real = (x: OnSale) => !!x.sale && x.sale.pct > 0 && x.sale.pct < 100 && (x.priceWas ?? 0) > (x.priceRubies ?? 0) && (x.priceRubies ?? 0) > 0

/**
 * Вещь с ценой, верной на `now`. Скидка идёт — плашка «Цена +25 %» снимается: служба шлёт её лаунчерам, которые скидки не
 * знают. Скидка кончилась — возвращается прежняя цена.
 */
export function settleSale<T extends OnSale>(item: T, now: number): T {
  if (!item.sale) return item
  const { sale, priceRise: _, ...rest } = item
  if (real(item) && !saleOver(sale, now)) return { ...rest, sale } as T
  const back = <V extends { price?: number; priceWas?: number }>(v: V): V => {
    if (v.priceWas === undefined) return v
    const { priceWas, ...own } = v
    return { ...own, price: priceWas } as V
  }
  const { priceWas, ...plain } = rest
  return { ...plain, ...(priceWas ? { priceRubies: priceWas } : null), ...(item.variants ? { variants: item.variants.map(back) } : null) } as unknown as T
}

/** Сундук после распродажи: прежняя цена возвращается сразу, служба подтвердит её следующим ответом. */
export function settleCase<T extends { price: number; priceWas?: number; multi?: { price: number; priceWas?: number } | null }>(c: T): T {
  if (c.priceWas === undefined && c.multi?.priceWas === undefined) return c
  const back = <V extends { price: number; priceWas?: number }>({ priceWas, ...v }: V) => ({ ...v, price: priceWas ?? v.price })
  return { ...back(c), ...(c.multi ? { multi: back(c.multi) } : null) } as unknown as T
}

/** Прежняя цена и процент для ценника; null — вещь без скидки. */
export function priceCut(item: { priceRubies?: number; priceWas?: number; sale?: ShopSale } | null | undefined): { was: number; pct: number } | null {
  if (!item?.sale || !(item.priceWas! > (item.priceRubies ?? 0))) return null
  return { was: item.priceWas!, pct: item.sale.pct }
}

const round10 = (n: number) => Math.round(n / 10) * 10
/** Сколько стоило бы то же самое без скидки: служба называет цену уже со скидкой, фрагментами и подпиской вместе. */
export const beforeCut = (price: number, pct: number): number => round10((price * 100) / (100 - pct))

/** Прежняя цена карточки витрины. У начатой вещи она тоже за недостающие фрагменты, а не за целую вещь. */
export function cardCut(card: { price: number; basePrice: number; discountPct: number; fragments?: { have: number } | null }): { was: number; pct: number } | null {
  if (!(card.discountPct > 0)) return null
  const was = card.fragments?.have ? beforeCut(card.price, card.discountPct) : card.basePrice
  return was > card.price ? { was, pct: card.discountPct } : null
}

/** Прежняя цена вещи каталога при цене, которую назвала служба: с подпиской или фрагментами она ниже цены на карточке. */
export function quoteCut(item: { priceRubies?: number; priceWas?: number; sale?: ShopSale } | null | undefined, price: number): { was: number; pct: number } | null {
  const cut = priceCut(item)
  if (!cut || price >= cut.was) return null
  return price === item!.priceRubies ? cut : { was: beforeCut(price, cut.pct), pct: cut.pct }
}
