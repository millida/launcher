/**
 * ВЕЩИ ДЕМО-МАГАЗИНА (?preview=user, только dev) — цена и редкость ровно те, что
 * отдаёт живой каталог косметики: у вещи `priceRubies` и `rarity`, у расцветки свои
 * `price` и `rarity`. Ничего не угадываем и не пересчитываем: 23.12.2026 демо брало
 * редкость по цене и показало набор «Готический рыцарь» за 640 рубинов вместо 2 240.
 */
import type { ItemRef, Rarity } from '../../lib/rubies'
import { variantCode, variantTitles } from '../../lib/variantNames'
import { normRarity } from './rarity'

export interface DemoCatalogItem {
  id: string
  name: string
  slot: string
  preview?: string
  /** Цена в рубинах; нет — вещь не продаётся. */
  priceRubies?: number
  rarity?: string
  access?: string
  channel?: string | null
  subShop?: string | null
  subOnly?: string | null
  caseOnly?: boolean
  staffOnly?: boolean
  tags?: string[]
  /** Расцветки каталога (v3: каждая — отдельная вещь со своей ценой). */
  variants?: { name: string; color?: string; emissive?: string; preview?: string; code?: string; title?: string; rarity?: string; price?: number; caseOnly?: boolean }[]
}

/** Вещь-расцветка демо-магазина. */
export interface DemoGoods {
  item: ItemRef
  /** Цена каталога, рубины; 0 — не продаётся (реликвия, вещь только из ящика). */
  price: number
  /** Имя расцветки ('' — у вещи одна). */
  variantName: string
  /** Только из ящика: цены нет, но в платных ящиках выпадает. */
  caseOnly: boolean
}

const rarityOf = (r?: string): Rarity => normRarity(r) ?? 'COMMON'

/** Продаётся в магазине всем: канал SHOP, доступ PURCHASE, не вещь подписки. */
export const inDemoShop = (x: DemoCatalogItem): boolean =>
  x.access === 'PURCHASE' && (!x.channel || x.channel === 'SHOP') && !x.subShop && !x.subOnly && !x.staffOnly

export const demoRef = (x: DemoCatalogItem): ItemRef => ({
  code: x.id,
  name: x.name,
  slot: x.slot,
  rarity: rarityOf(x.rarity),
  preview: x.preview || null,
})

/** Вещь каталога → её вещи-расцветки: код, имя, редкость и цена — из каталога. */
export function goodsOf(x: DemoCatalogItem): DemoGoods[] {
  const base = demoRef(x)
  const list = (x.variants || []).filter((v) => v && v.name)
  if (list.length < 2) return [{ item: base, price: x.priceRubies || 0, variantName: '', caseOnly: !!x.caseOnly }]
  const titles = variantTitles(x.name, list.map((v) => v.name))
  return list.map((v, i) => ({
    item: {
      ...base,
      code: v.code || variantCode(x.id, v.name),
      name: v.title || titles[i] || x.name,
      rarity: rarityOf(v.rarity ?? x.rarity),
      variant: v.name,
      color: (v.color || '').replace('#', ''),
      // Своё превью расцветки точнее любой перекраски (как ruby-items.service службы).
      ...(v.preview ? { preview: v.preview } : i > 0 && list[0]!.color ? { tintFrom: list[0]!.color.replace('#', '') } : {}),
    },
    price: v.price ?? x.priceRubies ?? 0,
    variantName: v.name,
    caseOnly: !!(v.caseOnly ?? (i === 0 && x.caseOnly)),
  }))
}
