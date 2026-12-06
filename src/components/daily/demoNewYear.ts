import type { ChestTier, NextSeason, Rarity, Reward, RewardItem, Rules, SeasonRow } from '../../lib/rubies'
import { FRAGMENTS_NEED } from './chestDrops'

/**
 * Новогодний сезон на 31 клетку для демо-входа (`?preview=user&daily-newyear=1`),
 * витрины preview.html (`&newyear=1`) и локального режима тестировщиков в релизе
 * (lib/nyLocal: свой чанк, грузится, только когда его включили в «Новый год · тест»).
 *
 * Награды здесь — ЗАГЛУШКИ по простому правилу, не настоящая таблица: дерево
 * лаунчера публичное, а таблица сезона и его вещи живут только в службе.
 * Картинки — первые вещи живого каталога по порядку, не те, что будут в сезоне.
 */

export const NEWYEAR_DAYS = 31

type Cat = { id: string; name?: string; preview?: string | null }[]

interface DemoItem {
  code: string
  name: string
  rarity: Rarity
  /** Дни сезона, в которые идут фрагменты этой вещи. */
  from: number
  to: number
  exclusive?: boolean
}

const FREE_ITEMS: DemoItem[] = [
  { code: 'demo-ny-1', name: 'Демо: вещь 1', rarity: 'UNCOMMON', from: 1, to: 7 },
  { code: 'demo-ny-2', name: 'Демо: вещь 2', rarity: 'RARE', from: 8, to: 17 },
  { code: 'demo-ny-3', name: 'Демо: финальная вещь', rarity: 'EPIC', from: 18, to: NEWYEAR_DAYS, exclusive: true },
]
const PLUS_ITEMS: DemoItem[] = [
  { code: 'demo-ny-4', name: 'Демо: вещь PLUS 1', rarity: 'RARE', from: 1, to: 10 },
  { code: 'demo-ny-5', name: 'Демо: вещь PLUS 2', rarity: 'EPIC', from: 11, to: 20 },
  { code: 'demo-ny-6', name: 'Демо: финальная вещь PLUS', rarity: 'LEGENDARY', from: 21, to: NEWYEAR_DAYS, exclusive: true },
]

/** Фрагменты поровну по дням, остаток — в последний: вещь собирается ровно в день `to`. */
function fragmentsOn(item: DemoItem, n: number): { amount: number; total: number } | null {
  if (n < item.from || n > item.to) return null
  const days = item.to - item.from + 1
  const need = FRAGMENTS_NEED[item.rarity]
  const per = Math.floor(need / days)
  const i = n - item.from
  return { amount: n === item.to ? need - per * (days - 1) : per, total: n === item.to ? need : per * (i + 1) }
}

/** Зимние вещи платной строки (NY_EXCLUSIVES службы): клетка → вещь и кому она. */
const EXCLUSIVES: Record<number, { code: string; rarity: Rarity; only: 'PLUS' | 'DIAMOND' }> = {
  10: { code: 'MILLIDA_GLACIAL_WINGS', rarity: 'LEGENDARY', only: 'PLUS' },
  18: { code: 'ICE_MAGIC', rarity: 'EPIC', only: 'PLUS' },
  24: { code: 'MILLIDA_FROST_MAGE_HELMET', rarity: 'EPIC', only: 'PLUS' },
  29: { code: 'AURORA_BOREALIS', rarity: 'LEGENDARY', only: 'DIAMOND' },
}

const chest = (tier: ChestTier): Reward => ({ kind: 'CHEST', tier })

function extra(n: number, plus: boolean): Reward | null {
  if (plus) {
    if (n === NEWYEAR_DAYS) return chest('LEGEND')
    if (n % 4 === 0) return chest(n > 20 ? 'EPIC' : 'RARE')
    if (n % 4 === 2) return { kind: 'RUBIES', amount: 100 }
    return null
  }
  if (n % 6 === 0) return chest(n > 18 ? 'RARE' : 'COMMON')
  if (n % 6 === 3) return { kind: 'RUBIES', amount: 20 }
  if (n % 6 === 5) return { kind: 'SHARDS', amount: 10 }
  return null
}

const refOf = (item: DemoItem, index: number, cat: Cat): RewardItem => ({
  code: item.code,
  name: item.name,
  rarity: item.rarity,
  preview: cat.filter((c) => c.preview)[index]?.preview ?? null,
})

function row(items: DemoItem[], offset: number, plus: boolean, n: number, cat: Cat): Reward[] {
  const out: Reward[] = []
  items.forEach((item, i) => {
    const got = fragmentsOn(item, n)
    if (!got) return
    const need = FRAGMENTS_NEED[item.rarity]
    out.push({
      kind: 'FRAGMENTS',
      amount: got.amount,
      rarity: item.rarity,
      item: refOf(item, offset + i, cat),
      total: got.total,
      need,
      ...(got.total >= need ? { assembles: true } : {}),
      ...(item.exclusive ? { exclusive: true } : {}),
    })
  })
  const more = extra(n, plus)
  if (more) out.push(more)
  const only = plus ? EXCLUSIVES[n] : undefined
  if (only) {
    const found = cat.find((c) => c.id === only.code)
    out.push({ kind: 'ITEM', rarity: only.rarity, exclusive: true, only: only.only, item: { code: only.code, name: found?.name ?? only.code, rarity: only.rarity, preview: found?.preview ?? null } })
  }
  return out
}

export const newYearCells = (cat: Cat = []): { free: Reward[]; plus: Reward[] }[] =>
  Array.from({ length: NEWYEAR_DAYS }, (_, i) => ({
    free: row(FREE_ITEMS, 0, false, i + 1, cat),
    plus: row(PLUS_ITEMS, FREE_ITEMS.length, true, i + 1, cat),
  }))

/** Итоги строки по клеткам заглушки: рубины и сундуки по уровням. */
export function demoRowTotals(rewards: Reward[]): SeasonRow {
  const chests: SeasonRow['chests'] = {}
  let rubies = 0
  for (const r of rewards) {
    if (r.kind === 'RUBIES') rubies += r.amount
    if (r.kind === 'CHEST') chests[r.tier] = (chests[r.tier] ?? 0) + 1
  }
  return { rubies, chests }
}

/** Поле `season` правил до начала сезона: идёт обычный, объявлен новогодний. */
export function newYearNext(cat: Cat = []): Rules['season'] {
  const start = Date.parse('2026-11-30T21:00:00.000Z')
  const cells = newYearCells(cat)
  const free = demoRowTotals(cells.flatMap((c) => c.free))
  const plus = demoRowTotals(cells.flatMap((c) => c.plus))
  const next: NextSeason = {
    theme: 'newyear',
    startsAt: new Date(start > Date.now() ? start : Date.now() + 86_400_000).toISOString(),
    cells: NEWYEAR_DAYS,
    free: { ...free, items: FREE_ITEMS.map((it, i) => refOf(it, i, cat)) },
    plus: { ...plus, items: PLUS_ITEMS.map((it, i) => refOf(it, FREE_ITEMS.length + i, cat)) },
  }
  return { cells: 28, free, plus, next }
}

type Live = <T>(path: string) => Promise<T | null>

/** Похожие вещи живого каталога вместо ещё не открытых новогодних: картинка и редкость. */
async function liveRef(live: Live, id: string, name: string): Promise<RewardItem> {
  const cat = await live<{ items?: { id: string; preview?: string | null; rarity?: string; slot?: string }[] }>('/cosmetics/catalog')
  const it = cat?.items?.find((x) => x.id === id)
  return { code: id, name, slot: it?.slot, rarity: (it?.rarity ?? 'RARE') as Rarity, preview: it?.preview ?? null }
}

const DAY = 86_400_000

/** `&ny-shop=1`: дописывает в демо-ответы поля новогоднего события, как их отдаёт служба. */
export async function nyShopPatch(path: string, answer: unknown, live: Live): Promise<unknown> {
  const a = answer as Record<string, unknown> | null
  if (!a || typeof a !== 'object') return answer
  if (path === '/rubies/shop') {
    const offer = a.monthOffer as Record<string, unknown> | null | undefined
    const market = a.nightMarket as Record<string, unknown> | null | undefined
    return {
      ...a,
      ...(offer ? { monthOffer: { ...offer, kopecks: 49_900, item: await liveRef(live, 'REINDEER', 'Демо: Олень Бубенчик') } } : {}),
      ...(market ? { nightMarket: { ...market, theme: 'fair' } } : {}),
    }
  }
  if (path === '/rubies/weekly' && Array.isArray(a.steps)) {
    const pool = await Promise.all([['SNOWMAN', 'Демо: шар'], ['ICE_CROWN', 'Демо: снежинка'], ['PENGUIN', 'Демо: пряник']].map(([id, n]) => liveRef(live, id, n)))
    const prize = (a.steps as { reward: { kind: string } }[]).find((s) => s.reward.kind === 'ITEM')?.reward
    const tasks = [
      { code: 'hours', title: 'Тёплые посиделки', stars: 10, earned: 4, progress: 4.2, target: 10, unit: 'ч' },
      { code: 'friend', title: 'Гости на праздник', stars: 2, earned: 2, progress: 1, target: 1, unit: 'раз' },
      { code: 'server', title: 'Новые края', stars: 1, earned: 0, progress: 0, target: 1, unit: 'раз' },
      { code: 'look', title: 'Праздничный образ', stars: 1, earned: 0, progress: 1, target: 3, unit: 'шт' },
      { code: 'logins', title: 'Каждый день праздник', stars: 3, earned: 0, progress: 2, target: 5, unit: 'дн' },
      { code: 'call', title: 'Поздравь друга', stars: 1, earned: 1, progress: 1, target: 1, unit: 'раз' },
    ]
    return {
      ...a,
      theme: 'workshop',
      need: 18,
      stars: 7,
      boost: null,
      tasks,
      steps: [
        { at: 7, reward: { kind: 'SHARDS', amount: 30 }, claimed: false },
        { at: 14, reward: { kind: 'SHARDS', amount: 50 }, claimed: false },
        ...(prize ? [{ at: 18, reward: prize, claimed: false }] : []),
      ],
      collected: pool.map((p) => p.code),
      gold: new URLSearchParams(location.search).get('ny-gold') === '1' ? { choices: pool } : null,
    }
  }
  if (path === '/rubies/play-chests') return { ...a, theme: 'newyear' }
  if (path === '/launcher/referrals/me')
    return { ...a, season: { item: await liveRef(live, 'ICE_STAFF', 'Демо: Посох Деда Мороза'), endsAt: new Date(Date.now() + 5 * DAY).toISOString(), state: 'none' } }
  if (path === '/rubies/progress') {
    const ends = new Date(Date.now() + 40 * DAY).toISOString()
    const ach = (code: string, title: string, progress: number, target: number, reward: unknown, extra: Record<string, unknown> = {}) => ({
      code, title, points: 0, done: progress >= target, progress, target, reward, group: 'newyear', endsAt: ends, ...extra,
    })
    return {
      ...a,
      achievements: [
        ...((a.achievements as unknown[]) ?? []),
        ach('ny_first_snow', 'Первый снег', 1, 1, { kind: 'SHARDS', amount: 50 }),
        ach('ny_voice', 'Голос праздника', 12, 30, { kind: 'SHARDS', amount: 100 }),
        ach('ny_frost', 'Морозостойкий', 31, 31, { kind: 'ITEM', item: await liveRef(live, 'USHANKA_HAT', 'Демо: Шапка-ушанка') }, { rewardAt: new Date(Date.now() + 3 * DAY).toISOString() }),
        ach('ny_collector', 'Коллекционер зимы', 6, 10, { kind: 'ITEM', item: await liveRef(live, 'SNOWMAN', 'Демо: Снежный голем'), exclusive: true }),
      ],
    }
  }
  return answer
}
