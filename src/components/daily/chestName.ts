import type { ChestTier } from '../../lib/rubies'
import { t } from '../../i18n'

/** Отдельно от rewards.tsx: название нужно и стартовому коду, а карточки наград с 3D-сундуком — нет. */
export const CHEST_NAME: Record<ChestTier, string> = {
  get COMMON() { return t('rarity|Обычный') },
  get RARE() { return t('Редкий') },
  get EPIC() { return t('Эпический') },
  get LEGEND() { return t('Легендарный') },
}
