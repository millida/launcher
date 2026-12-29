import type { CosmeticItem, loadCosmeticOwned } from '../../lib/gameProfile'
import type { Rarity } from '../../lib/rubies'
import { priceCut } from '../../lib/shopSale'
import { chestOf } from './chestOnly'
import type { EffectKind } from './effectsData'
import { normRarity } from './rarity'
import { faceFirst } from './showcase'
import { CAT_OF, type Cat } from './wardrobeLayout'

export interface Entry {
  id: string
  /** Код для надевания и сравнения с надетым. */
  base: string
  cat: Cat
  name: string
  rarity: Rarity
  price: number
  /** Идёт скидка магазина: прежняя цена и процент. */
  cut?: { was: number; pct: number }
  owned: boolean
  preview: string | null
  released: string
  /** Когда вещь получена, секунды; 0 — чужая или служба даты не дала. */
  got: number
  /** Ещё один свой цвет вещи: отдельная карточка в «Моих вещах», в магазине вещь одна. */
  also?: boolean
  /** Покупки за 30 дней (служба); нет поля — 0. */
  sales: number
  plus: boolean
  newyear: boolean
  item?: CosmeticItem
  fx?: { kind: EffectKind; style: string; note?: string; ownedNote?: string }
  /** Первая плитка раздела в «Моих вещах»: на этом месте ничего нет. */
  none?: boolean
  /** Плащ из каталога Mojang или Millida: надевается отдельным путём, без модели. */
  cape?: { id: string; url: string }
  /** Только из ящиков (shop/chestOnly): код ящика вместо цены; '' — ящик не назван. */
  chest?: string | null
  /** Лавка подписки: какому тарифу продаётся. */
  lavka?: 'PLUS' | 'DIAMOND'
  /** Вещь подписки: чья она и до какого числа твоя; `ended` — подписка кончилась, вещь ушла. */
  sub?: { tier: 'PLUS' | 'DIAMOND'; until?: string; ended?: boolean }
}

const NEWYEAR = /new.?year|winter|xmas|christmas|holiday/i

export type Owned = Awaited<ReturnType<typeof loadCosmeticOwned>>

/**
 * Каталог → карточки: в магазине одна на вещь, в своём цвете или в том, который берут чаще; в «Моих вещах» — по карточке на
 * каждый свой цвет (`also`).
 */
export function entriesOf(list: readonly CosmeticItem[], own: Owned, offers: ReadonlySet<string>): Entry[] {
  const owned = new Set(own.items)
  // Things owned in any colour. Looked up for each of a thousand things: a walk over the whole list there took 15 ms, 60 on a weak PC.
  const ownedBase = new Set(own.items)
  for (const x of list) if (owned.has(x.id)) ownedBase.add(x.baseId ?? x.id)
  const ended = new Set(own.ended)
  const seen = new Set<string>()
  const out: Entry[] = []
  for (const c of faceFirst(list, owned, offers, own.since)) {
    const base = c.baseId ?? c.id
    // Всё, что названо плащом, лежит в «Плащах», даже если слот «Спина» (QA-1 п.19).
    const cc0 = CAT_OF[c.slot]
    // Крылья по названию, даже если слот «Спина» (QA-2 N14), плащи — так же.
    const cc = cc0 === 'back' && /плащ|накидк|мантия|\bcape\b|cloak/i.test(c.name) ? ('cape' as Cat) : cc0 === 'back' && /крыль|wings?\b/i.test(c.name) ? ('wings' as Cat) : cc0
    if (!cc && import.meta.env.DEV && c.model && c.slot !== 'EFFECT' && c.slot !== 'BANNER') console.warn('[wardrobe] вещь без категории:', c.id, c.slot)
    if (!cc || c.staffOnly || (!c.model && c.slot !== 'EMOTE')) continue
    const also = seen.has(base)
    if (also && !(c.baseId && owned.has(c.id))) continue
    seen.add(base)
    const have = ownedBase.has(base)
    // Вещь с моделью, но без текстуры рисуется серой болванкой (плащи MILLIDA_*): в продаже её нет, у владельца — остаётся (как в службе, PR #507).
    if (!c.texture && c.model && c.slot !== 'EMOTE' && c.slot !== 'EFFECT' && !have) {
      if (import.meta.env.DEV) console.warn('[wardrobe] платная вещь без текстуры скрыта:', c.id, c.name)
      continue
    }
    const free = c.channel === 'FREE' || c.access === 'FREE'
    // Реликвия и «только из ящиков» не продаются: цены нет, вместо «Купить» — «Открыть сундук».
    const chest = chestOf({ rarity: normRarity(c.rarity), caseOnly: c.caseOnly, caseCode: c.caseCode, channel: c.channel, access: c.access })
    const price = free || chest !== null ? 0 : c.priceRubies ?? 0
    const cut = price && !have ? priceCut(c) : null
    out.push({
      id: c.id,
      base,
      cat: cc,
      name: c.name,
      rarity: normRarity(c.rarity) ?? 'COMMON',
      price,
      ...(cut ? { cut } : null),
      chest,
      owned: have || free,
      preview: c.preview ?? c.variants?.find((v) => v.preview)?.preview ?? null,
      released: c.releasedAt ?? '',
      got: own.since?.[c.id] ?? 0,
      ...(also ? { also } : null),
      sales: c.sold30d ?? c.sales30d ?? 0,
      plus: /PLUS/i.test(c.access + ' ' + (c.channel ?? '')) || !!c.calendar,
      newyear: (c.tags ?? []).some((x) => NEWYEAR.test(x)),
      item: c,
      lavka: c.subShop,
      sub: c.subOnly && !free && (have ? !!own.until?.[base] : ended.has(base)) ? { tier: c.subOnly, until: own.until?.[base], ended: !have } : undefined,
    })
  }
  return out
}
