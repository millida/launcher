import type { ChestTier } from '../../lib/rubies'

/** Размеры сундука. Отдельно от правил выпадения (chestDrops): старту лаунчера нужны только они. */
export const TIER_ORDER: ChestTier[] = ['COMMON', 'RARE', 'EPIC', 'LEGEND']

export const isTier = (t: unknown): t is ChestTier => typeof t === 'string' && (TIER_ORDER as string[]).includes(t)
