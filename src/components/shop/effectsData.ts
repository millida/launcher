import { api } from '../../lib/api'
import type { Rarity } from '../../lib/rubies'
import { priceCut } from '../../lib/shopSale'

export type EffectKind = 'kill_effect' | 'streak_banner' | 'swing_trail' | 'aura'

export interface EffectCard {
  code: string
  style: string
  name: string
  rarity: Rarity
  price: number
  /** Идёт скидка магазина: прежняя цена и процент. Служба не прислала — скидки нет. */
  cut?: { was: number; pct: number }
  /** Вид входит в PLUS: маленькая корона на карточке. */
  plus: boolean
  owned: boolean
  equipped: boolean
  /** Свой по подписке PLUS, а не покупкой. */
  viaPlus: boolean
  /** Строка до покупки: на каких версиях игры эффект виден целиком. */
  note?: string
  /** Строка у своего вида: откуда он взялся, если его не покупали («вместо «Молнии»»). */
  ownedNote?: string
}

export interface EffectShelf {
  kind: EffectKind
  title: string
  items: EffectCard[]
  equipped: string | null
}

const KINDS: readonly EffectKind[] = ['kill_effect', 'streak_banner', 'swing_trail', 'aura']
const RARITIES: readonly string[] = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'RELIC']

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {})
const str = (v: unknown): string => (typeof v === 'string' ? v : '')
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

/** Скидка из ответа службы; кривой процент или прежняя цена не выше новой — скидки нет. */
function cutOf(c: Record<string, unknown>, price: number): { was: number; pct: number } | undefined {
  const pct = num(obj(c.sale).pct)
  return pct > 0 && pct < 100 ? (priceCut({ priceRubies: price, priceWas: num(c.priceWas), sale: { pct, endsAt: str(obj(c.sale).endsAt) } }) ?? undefined) : undefined
}

/** Ответ службы -> витрина; чужое и кривое отбрасывается, пустые полки не показываются. */
export function readShelves(raw: unknown): EffectShelf[] {
  const list = obj(raw).shelves
  if (!Array.isArray(list)) return []
  return list.flatMap((entry): EffectShelf[] => {
    const row = obj(entry)
    const kind = KINDS.find((k) => k === row.kind)
    if (!kind) return []
    const items = (Array.isArray(row.items) ? row.items : []).flatMap((it): EffectCard[] => {
      const c = obj(it)
      const code = str(c.code)
      const style = str(c.style)
      const price = c.price
      if (!code || !style || typeof price !== 'number' || !Number.isSafeInteger(price) || price <= 0) return []
      return [{ code, style, name: str(c.name) || style, rarity: (RARITIES.includes(str(c.rarity)) ? str(c.rarity) : 'COMMON') as Rarity, price, cut: cutOf(c, price), plus: c.plus === true, owned: c.owned === true, equipped: c.equipped === true, viaPlus: c.viaPlus === true, note: str(c.note) || undefined, ownedNote: str(c.ownedNote) || undefined }]
    })
    if (!items.length) return []
    return [{ kind, title: str(row.title) || kind, items, equipped: str(row.equipped) || null }]
  })
}

export type EffectOrder = 'rare' | 'cheap'

const rank = (r: Rarity) => RARITIES.indexOf(r)

/**
 * Порядок витрины: служба отдаёт виды в порядке каталога (первые шесть — обычные за 150),
 * витрина ставит вперёд редкие и дорогие или, по выбору, дешёвые. Цена — ступень редкости.
 */
export function sortEffects(items: readonly EffectCard[], order: EffectOrder): EffectCard[] {
  return [...items].sort((a, b) =>
    order === 'rare'
      ? rank(b.rarity) - rank(a.rarity) || b.price - a.price || a.name.localeCompare(b.name)
      : a.price - b.price || rank(a.rarity) - rank(b.rarity) || a.name.localeCompare(b.name),
  )
}

export const loadEffects = () => api<unknown>('/cosmetics/effects').then(readShelves)

export const buyEffect = (code: string, expect: number) =>
  api<{ balance: number; code: string }>('/cosmetics/effects/buy', { method: 'POST', body: JSON.stringify({ code, expect }) })

/** Эффект куплен или надет не из этой сетки: полки перечитываются. */
export const EFFECTS_CHANGED = 'm-effects-changed'

/** Эффект мода как товар: что показать в окне и чем купить. */
export type EffectGoods = Pick<EffectCard, 'code' | 'style' | 'name' | 'rarity' | 'price' | 'cut' | 'note'> & { kind: EffectKind }

/** code: null снимает эффект, и действует то, что выбрано в настройках мода. */
export const equipEffect = (kind: EffectKind, code: string | null) =>
  api<{ ok: boolean; equipped: string | null }>('/cosmetics/effects/equip', { method: 'POST', body: JSON.stringify({ kind, code }) })

/** После покупки и надевания: карточки на месте, без нового запроса. */
export function withBought(shelves: EffectShelf[], code: string, equip: boolean): EffectShelf[] {
  return shelves.map((shelf) => {
    if (!shelf.items.some((i) => i.code === code)) return shelf
    return {
      ...shelf,
      equipped: equip ? code : shelf.equipped,
      items: shelf.items.map((i) => ({ ...i, owned: i.owned || i.code === code, equipped: equip ? i.code === code : i.equipped })),
    }
  })
}

export function withWorn(shelves: EffectShelf[], kind: EffectKind, code: string | null): EffectShelf[] {
  return shelves.map((shelf) =>
    shelf.kind !== kind ? shelf : { ...shelf, equipped: code, items: shelf.items.map((i) => ({ ...i, equipped: i.code === code })) },
  )
}
