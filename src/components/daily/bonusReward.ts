import type { Rarity, Reward } from '../../lib/rubies'
import { t } from '../../i18n'
import { rarityRank } from '../shop/rarity'
import { CHEST_NAME } from './chestName'
import { passCols, readyCells, seasonal, targetRewards, type DailyView } from './track'

const RANK: Record<string, number> = { ITEM: 5, CHEST: 4, FRAGMENTS: 3, RUBIES: 2, SHARDS: 1 }
const rarityOf = (r: Reward) => rarityRank((r as { rarity?: Rarity }).rarity ?? (r as { item?: { rarity?: Rarity } }).item?.rarity ?? 'COMMON')
export const byWorth = (a: Reward, b: Reward) => (RANK[b.kind] ?? 0) - (RANK[a.kind] ?? 0) || rarityOf(b) - rarityOf(a)

/** Что отдадут по нажатию «Забрать», самое ценное — первым. Не показываем ничего, чего сейчас не дадут. */
export function bonusRewards(status: DailyView | null, own: boolean): Reward[] {
  if (!status) return []
  const cols = passCols(status, own)
  const legacy = !seasonal(status)
  const got = readyCells(cols)
    .flatMap((cell) => targetRewards(cols, cell, legacy).got)
    .filter((r): r is Reward => r.kind !== 'MYSTERY')
  const out: Reward[] = got.filter((r) => r.kind !== 'RUBIES' && r.kind !== 'SHARDS')
  // Рубины и осколки из разных дней — одной суммой.
  for (const kind of ['RUBIES', 'SHARDS'] as const) {
    const amount = got.reduce((n, r) => n + (r.kind === kind ? r.amount : 0), 0)
    if (amount) out.push({ kind, amount })
  }
  return out.sort(byWorth)
}

/** Имя приза для ярлыка плитки и полосы магазина. Отдельно от rewards.tsx: тот тянет в старт карточки с 3D-сундуком. */
export function prizeName(r: Reward): string {
  if (r.kind === 'RUBIES') return t('{n} рубинов', { n: r.amount })
  if (r.kind === 'SHARDS') return t('{n} осколков', { n: r.amount })
  if (r.kind === 'CHEST') return t('{tier} сундук', { tier: CHEST_NAME[r.tier] })
  return r.item?.name || (r.kind === 'FRAGMENTS' ? t('Фрагменты') : t('Новая вещь'))
}
