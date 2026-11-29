import type { ChestTier, NextSeason, Rarity, Reward, RewardItem, Rules, SeasonRow } from '../../lib/rubies'
import { FRAGMENTS_NEED } from './chestDrops'

/**
 * ТОЛЬКО DEV: новогодний сезон на 31 клетку для демо-входа
 * (`?preview=user&daily-newyear=1`) и витрины preview.html (`&newyear=1`).
 *
 * Награды здесь — ЗАГЛУШКИ по простому правилу, не настоящая таблица: дерево
 * лаунчера публичное, а таблица сезона и его вещи живут только в службе.
 * Картинки — первые вещи живого каталога по порядку, не те, что будут в сезоне.
 */

export const NEWYEAR_DAYS = 31

type Cat = { id: string; preview?: string | null }[]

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
