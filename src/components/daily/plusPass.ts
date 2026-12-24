import type { ChestTier, NextSeason, RewardItem, Rules, SeasonRow } from '../../lib/rubies'
import { PLUS_PASS } from './chestDrops'
import { longTrack, rowTotals, SEASON_MAX_DAYS, seasonCell, seasonDays, TRACK_DAYS, type DailyView } from './track'

export interface PlusPassView {
  /** Сундуки строки PLUS по уровням. */
  chests: Partial<Record<ChestTier, number>>
  /** Всего сундуков. */
  count: number
  rubies: number
  /** Дней в сезоне: 28 у обычного, 31 у новогоднего. */
  days: number
}

const sum = (chests: Partial<Record<ChestTier, number>>) => Object.values(chests).reduce((a, b) => a + (b || 0), 0)

/** Итоги строки PLUS: по присланному сезону, а пока он не пришёл целиком — по таблице обычного (PLUS_PASS). */
export function plusPassOf(status: DailyView | null | undefined): PlusPassView {
  const days = seasonDays(status)
  if (!status?.track || status.track.length < days) return { chests: PLUS_PASS.chests, count: sum(PLUS_PASS.chests), rubies: PLUS_PASS.rubies, days: TRACK_DAYS }
  const { chests, rubies } = rowTotals(longTrack(status, days), 'plus')
  return { chests, count: sum(chests), rubies, days }
}

export interface SeasonTotals {
  days: number
  free: SeasonRow
  plus: SeasonRow
}

export const chestCount = (row: SeasonRow) => sum(row.chests)

const validDays = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= SEASON_MAX_DAYS

/** A row from the service as the screens read it, or null when a field is missing or has another type. */
function rowOf(raw: unknown): (SeasonRow & { items: RewardItem[] }) | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as { rubies?: unknown; chests?: unknown; items?: unknown }
  if (typeof r.rubies !== 'number' || !Number.isFinite(r.rubies)) return null
  if (!r.chests || typeof r.chests !== 'object' || Array.isArray(r.chests)) return null
  const chests: SeasonRow['chests'] = {}
  for (const [tier, n] of Object.entries(r.chests)) if (typeof n === 'number' && Number.isFinite(n) && n > 0) chests[tier as ChestTier] = n
  const items = Array.isArray(r.items) ? r.items.filter((it): it is RewardItem => !!it && typeof it.code === 'string' && typeof it.name === 'string') : []
  return { rubies: r.rubies, chests, items }
}

/**
 * Итоги обеих строк текущего сезона: по присланному треку, иначе по публичным
 * итогам (`/rubies/rules`, тем, кто не вошёл), иначе по таблице обычного сезона.
 */
export function seasonTotalsOf(status: DailyView | null | undefined, pub?: Rules['season']): SeasonTotals {
  const days = seasonDays(status)
  if (status?.track && status.track.length >= days) {
    const cols = longTrack(status, days)
    return { days, free: rowTotals(cols, 'free'), plus: rowTotals(cols, 'plus') }
  }
  const free = rowOf(pub?.free)
  const plus = rowOf(pub?.plus)
  if (pub && validDays(pub.cells) && free && plus) return { days: pub.cells, free, plus }
  const cols = Array.from({ length: TRACK_DAYS }, (_, i) => ({ n: i + 1, cycleDay: 0, cycle: 0, forecast: true, ...seasonCell(i + 1) }))
  return { days: TRACK_DAYS, free: rowTotals(cols, 'free'), plus: rowTotals(cols, 'plus') }
}

/** Следующий сезон, если он объявлен и ещё не начался. */
export function nextSeasonOf(rules: Rules | null | undefined, now = Date.now()): NextSeason | null {
  const next = rules?.season?.next
  if (!next || typeof next.startsAt !== 'string' || !validDays(next.cells)) return null
  const at = Date.parse(next.startsAt)
  const free = rowOf(next.free)
  const plus = rowOf(next.plus)
  if (!Number.isFinite(at) || at <= now || !free || !plus) return null
  return { theme: typeof next.theme === 'string' ? next.theme : undefined, startsAt: next.startsAt, cells: next.cells, free, plus }
}
