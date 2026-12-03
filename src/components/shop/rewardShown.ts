import type { ItemRef } from '../../lib/rubies'

/**
 * Награда, которую можно рисовать: вещь без самой вещи (служба прислала null, пока
 * вещь не в каталоге) не должна ронять весь блок события на `item.rarity`.
 */
export function shownReward<T extends { kind: string }>(reward: T | null | undefined): T | null {
  if (!reward) return null
  if (reward.kind !== 'ITEM') return reward
  const item = (reward as { item?: ItemRef | null }).item
  return item && typeof item === 'object' ? reward : null
}
