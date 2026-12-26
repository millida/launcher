import { useState } from 'react'
import { Icon } from '../Icon'
import { cosmeticSlotIcon } from '../../lib/cosmeticSlots'
import { useVariantPreview } from '../../lib/variantArt'
import type { ItemRef, SetColorwayView, SetTheme, SetView } from '../../lib/rubies'
import { RARITY_SOLID, rarityRank, swatch } from './rarity'
import { plural } from '../../lib/format'
import { t, useT } from '../../i18n'

/**
 * Наборы (02.10.2026): готовый образ из вещей одной темы со скидкой. Общие
 * куски: цвета тем, превью вещи, кружки расцветок, метка дня. Экран наборов
 * и сцена «на тебе» — SetsV2.tsx (магазин v2, 06.10.2026).
 */

export const THEME_TITLE: Record<SetTheme, string> = {
  get flame() { return t('Пламя') },
  get dark() { return t('Тьма') },
  get future() { return t('Будущее') },
  get cozy() { return t('Уют') },
  get street() { return t('Улицы') },
}
export const THEME_ORDER: SetTheme[] = ['flame', 'dark', 'future', 'cozy', 'street']
/** Цвет темы: токены редкости, без своих оттенков. */
export const THEME_TONE: Record<SetTheme, string> = {
  flame: 'var(--m-rarity-mythic)',
  dark: 'var(--m-rarity-epic)',
  future: 'var(--m-rarity-rare)',
  cozy: 'var(--m-rarity-uncommon)',
  street: 'var(--m-ruby-hi)',
}

/** Превью вещи без подложки: перекрашено в свою расцветку, без картинки — значок слота. */
export function PxThumb({ item, className = '' }: { item: ItemRef; className?: string }) {
  const [broken, setBroken] = useState(false)
  const src = useVariantPreview(item.preview, item.tintFrom, item.tintFrom ? item.color : null)
  return (
    <span className={'px-thumb ' + className} data-solid="" style={{ ['--sh-solid' as string]: RARITY_SOLID[item.rarity] }}>
      {item.preview && !src && !broken ? null : src && !broken ? (
        <img src={src} alt="" draggable={false} loading="lazy" onError={() => setBroken(true)} />
      ) : (
        <Icon id={cosmeticSlotIcon(item.slot)} />
      )}
    </span>
  )
}

/** Расцветка, которую показываем сразу: где у игрока больше всего вещей, иначе первая. */
export const defaultWay = (set: SetView): SetColorwayView =>
  set.colorways.reduce((best, way) => (way.have > best.have ? way : best), set.colorways[0]!)

/** Самые дорогие вещи расцветки: их показывает коллаж. */
export const topItems = (way: SetColorwayView, n: number) =>
  [...way.items].sort((a, b) => b.price - a.price || rarityRank(b.item.rarity) - rarityRank(a.item.rarity)).slice(0, n).map((x) => x.item)

export const thingWord = (n: number): string => plural(n, t('вещь'), t('вещи'), t('вещей'))

/** Кружки расцветок: переключают превью и цену. */
export function Dots({ set, way, onPick, size = 'md' }: { set: SetView; way: SetColorwayView; onPick: (name: string) => void; size?: 'md' | 'lg' }) {
  const t = useT()
  if (set.colorways.length < 2) return null
  return (
    <span className={'st-dots ' + size} role="radiogroup" aria-label={t('Расцветка')}>
      {set.colorways.map((c) => (
        <button
          key={c.name}
          role="radio"
          aria-checked={c.name === way.name}
          aria-label={c.name}
          className={'st-dot' + (c.name === way.name ? ' on' : '')}
          style={{ ['--dot' as string]: swatch(c.color) }}
          data-track="set_colorway"
          onClick={(e) => {
            e.stopPropagation()
            onPick(c.name)
          }}
        />
      ))}
    </span>
  )
}

export function DayTag({ pct }: { pct: number }) {
  const t = useT()
  return <span className="st-day">{t('Набор дня −{pct}%', { pct })}</span>
}

export interface SetActions {
  balance: number
  busy: string
  onBuy: (set: SetView, way: SetColorwayView) => void
  onTry: (set: SetView, way: SetColorwayView) => void
  onWear: (set: SetView, way: SetColorwayView) => void
}
