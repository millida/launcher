import type { PendingChest } from '../../lib/rubies'

/** Сундук новогодней ночи: его кладёт служба сама, отличает только пометка. Внутри — «Новогодний» из магазина (владелец 29.12.2026). */
export const isNightChest = (c: Pick<PendingChest, 'source'>): boolean => c.source?.toUpperCase() === 'NYNIGHT'

/** Чей состав показать в «что внутри»: ящика магазина или игрового сундука (`undefined`). */
export const contentsCase = (c: Pick<PendingChest, 'source' | 'caseId'>): string | undefined => c.caseId ?? (isNightChest(c) ? 'newyear' : undefined)
