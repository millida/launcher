/**
 * Порядок вещей в ленте каталога: «Популярное», «Новое», «Дешевле», «Дороже».
 *
 * Популярное считается по продажам, когда служба их присылает (`sales30d` у вещи
 * в `/cosmetics/catalog`, контракт — в analysis/2026-11-29_новый-год). Пока поля
 * нет, порядок остаётся таким, каким отдала служба: подмешивать догадки вместо
 * продаж значит врать о популярности.
 */
export type FeedSort = 'popular' | 'new' | 'cheap' | 'dear'

export const FEED_SORTS: FeedSort[] = ['popular', 'new', 'cheap', 'dear']

export interface SortableItem {
  access: string
  priceRubies?: number
  releasedAt?: string
  sales30d?: number
}

/** Цена для сравнения: бесплатное — 0, то, что не продаётся за рубины, — без цены. */
function priceOf(item: SortableItem): number | null {
  if (typeof item.priceRubies === 'number' && item.priceRubies > 0) return item.priceRubies
  return item.access === 'FREE' ? 0 : null
}

const stamp = (item: SortableItem): number => {
  const at = item.releasedAt ? Date.parse(item.releasedAt) : NaN
  return Number.isFinite(at) ? at : 0
}

/** Новый порядок, исходный список не трогаем. Равные держат место службы. */
export function sortFeed<T extends SortableItem>(list: readonly T[], sort: FeedSort): T[] {
  const rows = list.map((item, at) => ({ item, at }))
  const by = (cmp: (a: T, b: T) => number) =>
    rows.sort((a, b) => cmp(a.item, b.item) || a.at - b.at).map((r) => r.item)
  switch (sort) {
    case 'new':
      return by((a, b) => stamp(b) - stamp(a))
    case 'cheap':
    case 'dear': {
      const sign = sort === 'cheap' ? 1 : -1
      return by((a, b) => {
        const pa = priceOf(a)
        const pb = priceOf(b)
        if (pa === null || pb === null) return pa === pb ? 0 : pa === null ? 1 : -1
        return (pa - pb) * sign
      })
    }
    default:
      return list.some((x) => typeof x.sales30d === 'number') ? by((a, b) => (b.sales30d ?? 0) - (a.sales30d ?? 0)) : [...list]
  }
}

const KEY = 'm-feed-sort'

export function loadFeedSort(): FeedSort {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw && (FEED_SORTS as string[]).includes(raw)) return raw as FeedSort
  } catch {}
  return 'popular'
}

export function saveFeedSort(sort: FeedSort): void {
  try {
    localStorage.setItem(KEY, sort)
  } catch {}
}
