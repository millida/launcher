import { t } from '../i18n'
import type { Rarity } from './rubies'

/**
 * Лестница редкостей, палитра B (владелец 19.12.2026, как у Fortnite и Brawl Stars). ОДНО место для
 * названий и цветов: остальной код читает отсюда. Цвета в CSS (--m-rarity-* в 02-kit.css и rarity.css)
 * повторяют `tone`; их совпадение держит rarityPalette.test.ts.
 *
 *   tone  — цвет значка, рамки, подписи
 *   solid — плотная заливка карточки (у Реликвии — база под переливом)
 *   ink   — цвет текста прямо на заливке
 */
export interface RarityStep {
  tone: string
  solid: string
  ink: string
  name: () => string
  hint: () => string
}

const DARK = '#0b0d12'

export const RARITY_PALETTE: Record<Rarity, RarityStep> = {
  COMMON: { tone: '#9DA3AA', solid: '#9DA3AA', ink: DARK, name: () => t('rarity|Обычный'), hint: () => t('Базовая ступень') },
  UNCOMMON: { tone: '#5BCB3F', solid: '#5BCB3F', ink: DARK, name: () => t('Необычный'), hint: () => t('Чуть реже обычных') },
  RARE: { tone: '#2F8CFF', solid: '#2F8CFF', ink: DARK, name: () => t('Редкий'), hint: () => t('Заметная находка') },
  EPIC: { tone: '#A447FF', solid: '#A447FF', ink: DARK, name: () => t('Эпический'), hint: () => t('Рамка цвета ступени') },
  LEGENDARY: { tone: '#FFB020', solid: '#FFB020', ink: DARK, name: () => t('Легендарный'), hint: () => t('Рамка и блик') },
  MYTHIC: { tone: '#FF3B3B', solid: '#FF3B3B', ink: DARK, name: () => t('Мифический'), hint: () => t('Рамка, блик и живая искра') },
  RELIC: { tone: '#FFE08A', solid: '#241236', ink: '#FFFFFF', name: () => t('РЕЛИКВИЯ'), hint: () => t('Высшая ступень: золотая кромка, перелив') },
}

/** Перелив Реликвии: три тона, без зелёного, синего и красного. Два варианта (?relic=a|b, только DEV). */
export const RELIC_FLOW = {
  a: { seconds: 8, stops: ['#120B1A', '#3B1A6B', '#FFD36A'] },
  b: { seconds: 6, stops: ['#0B0710', '#4A1F85', '#FFC94A'] },
} as const

/** Только DEV: ?relic=b переключает вариант перелива (CSS читает html[data-relic]). */
export function initRelicVariant(): void {
  if (!import.meta.env.DEV || typeof document === 'undefined') return
  try {
    const v = new URLSearchParams(location.search).get('relic')
    document.documentElement.dataset.relic = v === 'b' ? 'b' : 'a'
  } catch {}
}
initRelicVariant()
