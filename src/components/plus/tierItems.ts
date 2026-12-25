import type { CosmeticItem, PlusTier } from '../../lib/gameProfile'
import type { ItemRef } from '../../lib/rubies'

export const TIER_ACCENT = {
  PLUS: { a: '#FFC531', sole: '#B8891A', ink: '#1b1300' },
  DIAMOND: { a: '#3FC6FF', sole: '#1E8FC0', ink: '#04243a' },
}

const base = (i: CosmeticItem) => i.baseId || i.id.split('~')[0]!

/** A grant is per base item. Keep the texture supplied by the catalog, not the last colorway.
 * Purchasable colorways, in contrast, have independent prices and codes. */
export function tierItems(items: CosmeticItem[], field: 'subOnly' | 'subShop', tier: PlusTier, known: readonly string[] = []) {
  const marked = items.some((i) => i.subOnly || i.subShop)
  const candidates = items.filter((i) => !i.staffOnly && (marked ? i[field] === tier : known.includes(base(i))))
  if (field === 'subShop') return candidates
  const unique = new Map<string, CosmeticItem>()
  const rank = (i: CosmeticItem) => i.id === base(i) ? 3 : i.texture && i.variants?.[0]?.texture === i.texture ? 2 : i.id === 'PUPPY~saintbernard' ? 1 : 0
  for (const item of candidates) {
    const old = unique.get(base(item))
    if (!old || rank(item) > rank(old)) unique.set(base(item), item)
  }
  return [...unique.values()]
}

/** The puppy is catalogued as PET, but sits on the head, not next to the player. */
export const onHead = (it: ItemRef) => it.code.split('~')[0] === 'PUPPY' || it.slot === 'HAT' || it.slot === 'HEAD'

/** Try matching pieces together, cycling only the ones that physically overlap. */
export function tierLooks(items: ItemRef[]): ItemRef[][] {
  const heads = items.filter(onHead)
  if (heads.length < 2) return items.length ? [items] : []
  const rest = items.filter((i) => !onHead(i))
  return heads.map((head) => [head, ...rest])
}

/** Награды пропуска, которые герой наденет к вещам подписки: место не занято, а под крыльями плащ не виден. */
export function alongWith(items: ItemRef[], pass: ItemRef[]): ItemRef[] {
  const taken = new Set(items.map((i) => (onHead(i) ? 'HEAD' : i.slot)))
  const free = (i: ItemRef) => !taken.has(onHead(i) ? 'HEAD' : i.slot) && !(i.slot === 'CAPE' && taken.has('WINGS'))
  return pass.filter(free)
}

const RANK = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'RELIC']

/**
 * Витрина лавки подписки (владелец 20.12: «там почему-то дешёвые предметы»): одна карточка на вещь — расцветки
 * одной вещи не повторяются, — сначала то, что можно купить, дальше по редкости, цене и продажам за 30 дней.
 * Из расцветок берётся покупаемая и самая редкая. Не больше `max` карточек. Эффекты и эмоции — последними: на мелкой карточке
 * это фигурка игрока, и первой она читалась как «пустой герой».
 */
export function lavkaShowcase<T extends { ref: ItemRef; price: number; sales?: number }>(list: T[], max = 6): T[] {
  const pay = (e: T) => (e.price > 0 ? 1 : 0)
  const rank = (e: T) => RANK.indexOf(e.ref.rarity)
  const figure = (e: T) => (e.ref.slot === 'EFFECT' || e.ref.slot === 'EMOTE' ? 1 : 0)
  const better = (a: T, b: T) => pay(b) - pay(a) || rank(b) - rank(a) || b.price - a.price || (b.sales ?? 0) - (a.sales ?? 0)
  const best = new Map<string, T>()
  for (const e of list) {
    const key = e.ref.code.split('~')[0]!
    const old = best.get(key)
    if (!old || better(e, old) < 0) best.set(key, e)
  }
  return [...best.values()]
    .sort(better)
    .slice(0, max)
    .sort((a, b) => figure(a) - figure(b))
}
