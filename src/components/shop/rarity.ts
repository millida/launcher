import type { CSSProperties } from 'react'
import type { Rarity } from '../../lib/rubies'
import { t } from '../../i18n'
import { plural } from '../../lib/format'
import { RARITY_PALETTE } from '../../lib/rarityPalette'

/**
 * Единая система редкости (модель предметов v3, 24.09.2026). Цвет, плашка и
 * эффект одни на весь лаунчер: карточка витрины, плитка гардероба, карта
 * сундука, награда. Стили — src/styles/pixel/rarity.css по атрибуту data-rar.
 * Ранг — у расцветки: карточка красится по выбранной расцветке.
 *
 *   обычная      серый       только грань
 *   необычная    зелёный     только грань
 *   редкая       синий       + тон подложки
 *   эпическая    фиолетовый  + искры (статично)
 *   легендарная  золотой     + плашка заливкой, искры (статично)
 *   мифическая   красный     АНИМАЦИЯ: красный блик жёсткими стопами
  *   невозможная  чёрный      АНИМАЦИЯ: чёрная подложка, радужная рамка ступенями
 */
export const RARITY_TONE: Record<Rarity, string> = {
  COMMON: 'var(--m-rarity-common)',
  UNCOMMON: 'var(--m-rarity-uncommon)',
  RARE: 'var(--m-rarity-rare)',
  EPIC: 'var(--m-rarity-epic)',
  LEGENDARY: 'var(--m-rarity-legendary)',
  MYTHIC: 'var(--m-rarity-mythic)',
  RELIC: 'var(--m-rarity-relic)',
}

/** Плотный цвет подложки превью вещи (стандарт магазина, 18.12.2026): ровная заливка, без лучей и градиентов. */
export const RARITY_SOLID: Record<Rarity, string> = {
  COMMON: RARITY_PALETTE.COMMON.solid,
  UNCOMMON: RARITY_PALETTE.UNCOMMON.solid,
  RARE: RARITY_PALETTE.RARE.solid,
  EPIC: RARITY_PALETTE.EPIC.solid,
  LEGENDARY: RARITY_PALETTE.LEGENDARY.solid,
  MYTHIC: RARITY_PALETTE.MYTHIC.solid,
  RELIC: RARITY_PALETTE.RELIC.solid,
}

/** Цвет текста прямо на заливке карточки: тёмный на светлых ступенях, белый на Реликвии. */
export const RARITY_INK: Record<Rarity, string> = {
  COMMON: RARITY_PALETTE.COMMON.ink,
  UNCOMMON: RARITY_PALETTE.UNCOMMON.ink,
  RARE: RARITY_PALETTE.RARE.ink,
  EPIC: RARITY_PALETTE.EPIC.ink,
  LEGENDARY: RARITY_PALETTE.LEGENDARY.ink,
  MYTHIC: RARITY_PALETTE.MYTHIC.ink,
  RELIC: RARITY_PALETTE.RELIC.ink,
}

export const RARITY_ORDER: Rarity[] = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'RELIC']

/** Короткое имя для плашки: влезает в карточку шириной 120 px. */
export const RARITY_SHORT: Record<Rarity, string> = {
  get COMMON() { return RARITY_PALETTE.COMMON.name() },
  get UNCOMMON() { return RARITY_PALETTE.UNCOMMON.name() },
  get RARE() { return RARITY_PALETTE.RARE.name() },
  get EPIC() { return RARITY_PALETTE.EPIC.name() },
  get LEGENDARY() { return RARITY_PALETTE.LEGENDARY.name() },
  get MYTHIC() { return RARITY_PALETTE.MYTHIC.name() },
  get RELIC() { return RARITY_PALETTE.RELIC.name() },
}

/** Полное имя ранга для подписей (без сокращений плашки). */
export const RARITY_NAME_SHORT: Record<Rarity, string> = {
  get COMMON() { return RARITY_PALETTE.COMMON.name() },
  get UNCOMMON() { return RARITY_PALETTE.UNCOMMON.name() },
  get RARE() { return RARITY_PALETTE.RARE.name() },
  get EPIC() { return RARITY_PALETTE.EPIC.name() },
  get LEGENDARY() { return RARITY_PALETTE.LEGENDARY.name() },
  get MYTHIC() { return RARITY_PALETTE.MYTHIC.name() },
  get RELIC() { return RARITY_PALETTE.RELIC.name() },
}

export const RARITY_NAME_PLURAL: Record<Rarity, string> = {
  get COMMON() { return t('обычные') },
  get UNCOMMON() { return t('необычные') },
  get RARE() { return t('редкие') },
  get EPIC() { return t('эпические') },
  get LEGENDARY() { return t('легендарные') },
  get MYTHIC() { return t('мифические') },
  get RELIC() { return t('реликвии') },
}

/** Строка каталога → редкость. Незнакомое слово — undefined: выдуманная редкость хуже никакой. */
export function normRarity(value?: string | null): Rarity | undefined {
  const r = (value || '').trim().toUpperCase()
  return (RARITY_ORDER as string[]).includes(r) ? (r as Rarity) : undefined
}

export const rarityRank = (r?: Rarity) => (r ? RARITY_ORDER.indexOf(r) : -1)

/** Эпическая и выше — искры и тизер при открытии. */
export const isShiny = (r?: Rarity) => rarityRank(r) >= rarityRank('EPIC')

/** Анимация — только у мифической и реликвии. */
export const isAnimated = (r?: Rarity) => r === 'MYTHIC' || r === 'RELIC'

/** Цвет расцветки «RRGGBB» из каталога → CSS; пусто — нейтральный серый. */
export const swatch = (color?: string | null) => {
  const c = (color || '').replace(/^#/, '')
  return /^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(c) ? '#' + c : '#888888'
}

/**
 * Атрибуты корня карточки: data-rar (эффекты в rarity.css) и цвет в трёх
 * переменных, которые уже читают магазин (--sh-tone), гардероб (--ch-rarity)
 * и сундук (--co-it).
 */
export function rarityProps(value?: string | null): { 'data-rar'?: string; style?: CSSProperties } {
  const r = normRarity(value)
  if (!r) return {}
  const tone = RARITY_TONE[r]
  return {
    'data-rar': r,
    style: { ['--sh-solid' as string]: RARITY_SOLID[r], ['--sh-ink' as string]: RARITY_INK[r], ['--sh-tone' as string]: tone, ['--ch-rarity' as string]: tone, ['--co-it' as string]: tone, ['--rar' as string]: tone },
  }
}

/** Слово «рубин» в нужном падеже: число без слова читается как код. */
export function word(count: number): string {
  return plural(Math.abs(count), t('рубин'), t('рубина'), t('рубинов'))
}

/** «фрагмент / фрагмента / фрагментов». */
export function fragmentWord(count: number): string {
  return plural(Math.abs(count), t('фрагмент'), t('фрагмента'), t('фрагментов'))
}

/** «осколок / осколка / осколков». */
export function shardWord(count: number): string {
  return plural(Math.abs(count), t('осколок'), t('осколка'), t('осколков'))
}
