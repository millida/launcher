import { formatNumber } from '../i18n'
import { rarityRank, normRarity } from '../components/shop/rarity'
import { api } from './api'
import type { CosmeticItem } from './gameProfile'
import type { ProfileFlex } from './profileFlex'
import type { ItemRef, Rarity } from './rubies'
import { variantCode } from './variantNames'

/*
 * Коллекция игрока: все его вещи, у скольких людей есть такая же, какой он по счёту владелец. Чего служба ещё не прислала,
 * того на странице нет — выдуманных чисел здесь не бывает.
 */

export interface Thing {
  ref: ItemRef
  /** Код без расцветки: им же закрепляют. */
  base: string
  price: number
  /** У скольких игроков есть такая же; 0 — служба не сказала. */
  owners: number
  /** Каким по счёту получил; 0 — не знаем или вещь раздавали всем сразу. */
  no: number
  /** Износ экземпляра, 0–9999; null — у вещи его нет или служба ещё не считает. */
  wear: number | null
  /** Купить или выбить её больше нельзя. */
  gone: boolean
  pinned: boolean
}

/** Общий снимок службы, один на всех и раз в сутки. */
export interface Rarities {
  /** Все, кто хоть раз входил в лаунчер. */
  players: number
  /** Владельцы среди них по коду карточки: «КОД», у вещи с расцветками «КОД~расцветка». Прежний счёт — по вещи целиком. */
  items: Record<string, number>
  /** Сколько игроков собрали хотя бы столько вещей. */
  sizes: [number, number][]
  gone: string[]
}

/** Что есть у игрока: коды, расцветки по коду и номера владельца. */
export interface Owned { items: string[]; variants: Record<string, string[]>; numbers: Record<string, number>; /** Износ с теми же ключами, что номера; старая служба не шлёт. */ wear?: Record<string, number> }

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
const counts = (v: unknown) => Object.fromEntries(Object.entries(obj(v)).flatMap(([k, n]) => (num(n) ? [[k, num(n)]] : [])))

export const parseRarities = (v: unknown): Rarities => ({
  players: num(obj(v).players),
  items: counts(obj(v).items),
  sizes: arr(obj(v).sizes).flatMap((p) => (Array.isArray(p) && num(p[0]) && num(p[1]) ? [[num(p[0]), num(p[1])] as [number, number]] : [])).sort((a, b) => a[0] - b[0]),
  gone: arr(obj(v).gone).filter((c): c is string => typeof c === 'string'),
})

export const parseOwned = (v: unknown): Owned => ({
  items: arr(obj(v).items).filter((c): c is string => typeof c === 'string'),
  variants: Object.fromEntries(Object.entries(obj(obj(v).variants)).map(([k, l]) => [k, arr(l).filter((c): c is string => typeof c === 'string')])),
  numbers: counts(obj(v).numbers),
  // Ноль — самая новая вещь, а не пропуск.
  wear: Object.fromEntries(Object.entries(obj(obj(v).wear)).filter((e): e is [string, number] => Number.isInteger(e[1]) && (e[1] as number) >= 0 && (e[1] as number) <= 9999)),
})

let shared: Promise<Rarities> | null = null
/** Снимок читаем раз за запуск; не ответил — спросим на следующей странице. */
export const loadRarities = (): Promise<Rarities> => (shared ??= api<unknown>('/cosmetics/rarity').then(parseRarities).catch((e: unknown) => ((shared = null), Promise.reject(e))))
export const loadOwned = (nick: string) => api<unknown>('/users/public/' + encodeURIComponent(nick) + '/inventory').then(parseOwned)

/** Счёта ещё нет — доли нет. Числа из профиля сюда не годятся: там игроки с достижениями, а вещь без расцветок. */
export const NO_RARITIES: Rarities = { players: 0, items: {}, sizes: [], gone: [] }

/** Не вещи на игрока, а украшения страницы. */
const NOT_THINGS = new Set(['BANNER', 'FRAME', 'BADGE'])
/** Сняты с продажи: остались только у тех, кто успел. */
const OFF_SALE = 'LEGACY'

/** Код и расцветки игрока → карточки каталога: у вещи с расцветками каждая — своя вещь. */
function cardsOf(own: Owned, catalog: readonly CosmeticItem[]): CosmeticItem[] {
  const by = new Map<string, CosmeticItem[]>()
  for (const i of catalog) {
    const base = i.baseId ?? i.id
    by.set(base, [...(by.get(base) ?? []), i])
  }
  return own.items.flatMap((code) => {
    const kin = by.get(code) ?? catalog.filter((i) => i.id === code)
    const mine = (own.variants[code] ?? []).flatMap((v) => kin.find((i) => i.id === variantCode(code, v)) ?? [])
    return mine.length ? mine : kin.slice(0, 1)
  })
}

/** Три ступени ценности: внутри ступени важнее, у скольких людей вещь есть, а не её цвет. Дешёвая вещь, которую никто не взял, вперёд дорогой не встаёт. */
const worthy = (r: Rarity) => (rarityRank(r) >= rarityRank('LEGENDARY') ? 2 : rarityRank(r) >= rarityRank('RARE') ? 1 : 0)

const few = (t: Thing) => t.owners || Infinity
const byRarity = (a: Thing, b: Thing) => worthy(b.ref.rarity) - worthy(a.ref.rarity) || (few(a) === few(b) ? 0 : few(a) - few(b)) || rarityRank(b.ref.rarity) - rarityRank(a.ref.rarity) || b.price - a.price || a.ref.name.localeCompare(b.ref.name)
/** Предмет, а не танец и не облако искр: у тех на картинке чужой манекен, на полку и на карточку их не поставишь. */
const solid = (t: Thing) => t.ref.slot !== 'EMOTE' && t.ref.slot !== 'EFFECT'
/** Самая редкая для карточки, что бы ни было закреплено: сначала предметы. */
export const rarestOf = (things: readonly Thing[]): Thing | undefined => [...things].sort((a, b) => Number(solid(b)) - Number(solid(a)) || byRarity(a, b))[0]

/** Все вещи: закреплённые, дальше самые редкие. */
export function collect(own: Owned, catalog: readonly CosmeticItem[], rare: Rarities, pins: readonly string[] = []): Thing[] {
  const off = new Set(rare.gone)
  const seen = new Set<string>()
  const things = cardsOf(own, catalog).flatMap((i): Thing[] => {
    if (seen.has(i.id) || NOT_THINGS.has(i.slot)) return []
    seen.add(i.id)
    const base = i.baseId ?? i.id
    return [{
      ref: { code: i.id, name: i.name, slot: i.slot, rarity: normRarity(i.rarity) ?? 'COMMON', preview: i.preview ?? null, color: i.tint, tintFrom: i.tintFrom },
      base,
      price: i.priceRubies ?? 0,
      owners: rare.items[i.id] ?? rare.items[base] ?? 0,
      no: own.numbers[i.id] ?? own.numbers[base] ?? 0,
      wear: own.wear?.[i.id] ?? own.wear?.[base] ?? null,
      gone: i.channel === OFF_SALE || off.has(i.id) || off.has(base),
      pinned: false,
    }]
  })
  things.sort(byRarity)
  const first = pins.flatMap((c) => things.find((t) => t.ref.code === c || t.base === c) ?? [])
  const top = [...new Set(first)].map((t) => ({ ...t, pinned: true }))
  return [...top, ...things.filter((t) => !first.includes(t))]
}

/** Место в четверти лучших и выше. */
const TOP = 0.25

/** Одна запись доли в лаунчере, на сайте и в моде: реже 1 % — одна значащая цифра, до 10 % — один знак, дальше целые. */
const pct = (v: number) => formatNumber(v, { style: 'percent', ...(v < 0.01 ? { maximumSignificantDigits: 1 } : { maximumFractionDigits: v < 0.1 ? 1 : 0 }) })

/** «0,001 %» — доля игроков с такой вещью (владелец 26.12.2026: процентом, а не «у 168 игроков»). null — служба не сказала. */
export const shareOf = (owners: number, players: number): string | null => (owners > 0 && players > 0 ? pct(Math.min(1, owners / players)) : null)

/** «топ 3 %» по числу вещей; null — место обычное или служба его не считала. */
export function topOf(count: number, r: Rarities): string | null {
  const as = r.sizes.find(([n]) => n >= count)?.[1] ?? (r.sizes.length ? 1 : 0)
  if (!count || !as || !r.players || as / r.players > TOP) return null
  return pct(as / r.players)
}

/** Номер владельца показываем первой сотне, золотым — первой десятке: в больших коллекциях до сотни номеров каждая вторая вещь. */
export const FIRST = 100
export const FIRST_GOLD = 10

export const worthOf = (things: readonly Thing[]) => things.reduce((sum, t) => sum + t.price, 0)

// ---------- полка трофеев ----------

export type Trophy =
  | { kind: 'streak'; n: number; gold: boolean }
  | { kind: 'cup'; place: number; server: string; icon: string | null; gold: boolean }
  | { kind: 'gone'; thing: Thing }
  | { kind: 'first'; thing: Thing }

const CUPS = 2
const PODIUM = 3
/** Серия побед без смертей: с этого рекорда череп золотой. */
const GOLD_STREAK = 10
const TROPHIES = 5
/** Одинокий предмет на длинной полке выглядит обрубком: добираем до трёх тем же — ранними номерами и снятым с продажи. */
const LEAST = 3

/** Что нельзя просто купить: рекорд, места на серверах, вещь, которой больше нет, самый ранний номер. Нечего показать — полки нет. */
export function trophiesOf(things: readonly Thing[], flex: Pick<ProfileFlex, 'servers' | 'kills'>): Trophy[] {
  const out: Trophy[] = []
  if (flex.kills) out.push({ kind: 'streak', n: flex.kills.best, gold: flex.kills.best > GOLD_STREAK || flex.kills.again })
  const cups = flex.servers.filter((s) => s.rank && s.rank <= PODIUM).sort((a, b) => a.rank! - b.rank!)
  for (const s of cups.slice(0, CUPS)) out.push({ kind: 'cup', place: s.rank!, server: s.name, icon: s.icon, gold: s.seasons > 1 })
  const items = things.filter(solid)
  const free = (t: Thing) => !out.some((o) => 'thing' in o && o.thing === t)
  const gone = () => {
    const thing = items.find((t) => t.gone && free(t))
    return !!thing && !!out.push({ kind: 'gone', thing })
  }
  const first = () => {
    const thing = items.filter((t) => t.no && t.no <= FIRST && free(t)).sort((a, b) => a.no - b.no)[0]
    return !!thing && !!out.push({ kind: 'first', thing })
  }
  gone()
  first()
  while (out.length < LEAST && (first() || gone()));
  return out.slice(0, TROPHIES)
}
