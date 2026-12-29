import { RARITY_PALETTE } from '../../lib/rarityPalette'
import type { CaseView, Rarity } from '../../lib/rubies'
import { rarityRank } from './rarity'

/**
 * Цвет ящика: фон карточки (~22% цвета на #14161a), рамка и пиксельное свечение — один цвет (владелец 21.12.2026).
 * Одна таблица по id ящика; запасной вариант — цвет высшей редкости ящика.
 *   входной — серо-зелёный; темы по слоту; коллекции; премиум.
 */
export const CASE_THEME: Record<string, string> = {
  play: '#6E8F78',
  cozy: '#6E8F78',
  wings: '#5BB8F0',
  pets: '#FF9A3D',
  capes: '#9B5CFF',
  hats: '#2EC9B8',
  emotes: '#FFD23D',
  fx: '#FF4B4B',
  edge: '#5B3BA8',
  dragons: '#B8242E',
  ny: '#A8E4FF',
  newyear: '#A8E4FF',
  mythic: '#F2B21C',
  seasonal: '#6A5A8A',
  flame: '#FF6A1A',
  dark: '#8B3DFF',
  future: '#1FB6FF',
  shards: '#3DE0C8',
  shards_small: '#3DE0C8',
}

/** Высшая редкость, которая может выпасть из ящика. */
export function caseTopRarity(view: CaseView): Rarity {
  const live = view.odds.filter((o) => o.weight > 0).map((o) => o.rarity)
  return live.sort((a, b) => rarityRank(b) - rarityRank(a))[0] ?? view.guarantee?.minRarity ?? 'COMMON'
}

/** Распродажа: прежняя цена сундука и процент. Нет верной прежней цены — скидки нет. */
export function caseCut(view: { price: number; priceWas?: number }): { was: number; pct: number } | null {
  const was = view.priceWas
  if (typeof was !== 'number' || !Number.isFinite(was) || view.price <= 0 || was <= view.price) return null
  return { was, pct: Math.max(1, Math.round(100 * (1 - view.price / was))) }
}

export const caseTheme = (view: Pick<CaseView, 'id' | 'odds' | 'guarantee'> & Partial<CaseView>): string =>
  CASE_THEME[view.id] ?? RARITY_PALETTE[caseTopRarity(view as CaseView)].tone
