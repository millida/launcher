import type { CaseOpenView, CaseReward } from '../../lib/rubies'

/** Что отдаёт запрос открытия: награды одного сундука или итог каждого из ×1/×10. */
export type RevealData = CaseReward[] | { opens: CaseOpenView[] }

/** Один ящик из старого ответа (только награды): главная — первая. */
export function openOfRewards(rewards: CaseReward[]): CaseOpenView {
  const main = rewards[0]
  const kind = main?.kind === 'item' || main?.kind === 'cheap' || main?.kind === 'rubies' || main?.kind === 'shards' ? main.kind : 'item'
  return { rewards, kind, rarity: main?.item?.rarity, top: false }
}
