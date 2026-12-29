import { CHEST_NAME } from './chestName'
import { lazy, Suspense, type CSSProperties } from 'react'
import { Ruby } from '../Ruby'
import { PxIcon } from '../PxIcon'
import { ItemPic } from '../ItemPic'
import { CurrencyIcon, type CurrencyArt } from '../CurrencyIcon'
import { useVariantPreview } from '../../lib/variantArt'
import { Shard } from '../shop/parts'
import { ChestLive } from './ChestLive'
import { RARITY_NAME_SHORT, RARITY_TONE } from '../shop/rarity'
// Карточка вещи с 3D тянет рендер и стили магазина — в стартовый набор её не берём (бюджет 18.12).
const ShopItemCard = lazy(() => import('../shop/ShopItemCard').then((m) => ({ default: m.ShopItemCard })))
import type { ChestTier, ItemRef, Rarity, Reward } from '../../lib/rubies'
import type { TrackReward } from './track'
import { t } from '../../i18n'

/**
 * Картинка награды: осколки — кристалл, сундук — сундук своего уровня (в треке
 * с 24.09.2026 только они); рубины, фрагменты и вещь — для старых ответов.
 * Как в Brawl Stars: видно ВЕЩЬ, а не слово «награда».
 */

export { CHEST_NAME }

const CHEST_RARITY: Record<ChestTier, Rarity> = { COMMON: 'COMMON', RARE: 'RARE', EPIC: 'EPIC', LEGEND: 'LEGENDARY' }

/** Редкость награды — от неё цвет рамки и вспышки при выпадении. */
export function rewardRarity(r: TrackReward): Rarity {
  if (r.kind === 'MYSTERY') return r.rarity || 'EPIC'
  if (r.kind === 'CHEST') return CHEST_RARITY[r.tier]
  if (r.kind === 'ITEM' || r.kind === 'FRAGMENTS') return r.rarity || r.item?.rarity || 'EPIC'
  return 'COMMON'
}

/** Цвет рамки и вспышки: у рубинов — цвет рубина, у остального — редкость. */
export const rarityTone = (r: TrackReward) =>
  r.kind === 'RUBIES' ? 'var(--m-ruby)' : r.kind === 'SHARDS' ? 'var(--m-rarity-rare)' : RARITY_TONE[rewardRarity(r)]

/** «12/40» у вещи сезона: сколько накопится к этой клетке. Обычные фрагменты счёта не несут. */
export const fragmentCount = (r: TrackReward): string | null =>
  r.kind === 'FRAGMENTS' && r.need && r.total ? Math.min(r.total, r.need) + '/' + r.need : null

/** Подпись под картинкой: одно короткое слово или число. */
export function rewardLabel(r: TrackReward): string {
  if (r.kind === 'MYSTERY') return r.of === 'FRAGMENTS' ? t('Фрагменты') : t('Новая вещь')
  if (r.kind === 'RUBIES' || r.kind === 'SHARDS') return String(r.amount)
  if (r.kind === 'CHEST') return CHEST_NAME[r.tier]
  if (r.kind === 'FRAGMENTS') return fragmentCount(r) ?? t('Фрагменты')
  return r.item?.name || RARITY_NAME_SHORT[rewardRarity(r)]
}

/** Для экранного чтеца и подсказок. */
export function rewardTitle(r: TrackReward): string {
  if (r.kind === 'MYSTERY')
    return r.of === 'FRAGMENTS' ? t('{n} фрагм. новой вещи двух недель', { n: r.amount || 0 }) : t('Новая вещь, откроется в свою неделю')
  if (r.kind === 'RUBIES') return t('{n} рубинов', { n: r.amount })
  if (r.kind === 'SHARDS') return t('{n} осколков', { n: r.amount })
  if (r.kind === 'CHEST') return t('{tier} сундук', { tier: CHEST_NAME[r.tier] })
  if (r.kind === 'FRAGMENTS' && r.item && r.assembles)
    return t('{n} фрагм. «{name}», вещь собирается целиком', { n: r.amount, name: r.item.name })
  if (r.kind === 'FRAGMENTS')
    return r.item
      ? t('{n} фрагм. «{name}»', { n: r.amount, name: r.item.name })
      : t('{n} фрагм. {rarity}', { n: r.amount, rarity: RARITY_NAME_SHORT[rewardRarity(r)].toLowerCase() })
  return t('{name}, навсегда', { name: r.item?.name || RARITY_NAME_SHORT[rewardRarity(r)] })
}

/** Рисунки вещей календаря, которых ещё нет в каталоге (модель не нарисована): свой значок на каждую. */
const NY_ART = new Set(['NY26_GARLAND', 'NY26_BULLFINCH', 'NY26_FROST_CLOAK', 'NY26_NUTCRACKER_SUIT', 'NY26_ANGEL_WINGS', 'NY26_FIREWORKS_AURA'])
const warned = new Set<string>()

/** Картинка вещи: превью каталога, иначе значок календаря; без обоих — null (клетка покажет подарок). */
export function itemArt(it: { code?: string; preview?: string | null } | undefined): string | null {
  if (!it) return null
  if (it.preview) return it.preview
  if (it.code && NY_ART.has(it.code)) return '/ny-cal/' + it.code + '.png'
  if (it.code && !warned.has(it.code)) {
    warned.add(it.code)
    console.warn('[pass] item has no preview and no art:', it.code)
  }
  return null
}

export function RewardArt({ reward, size, inScene, cell }: { reward: TrackReward; size: number; inScene?: boolean; cell?: boolean }) {
  const it = reward.kind === 'ITEM' || reward.kind === 'FRAGMENTS' ? reward.item : undefined
  const preview = useVariantPreview(itemArt(it), it?.tintFrom, it?.tintFrom ? it.color : null)
  const style = { '--ra-size': size + 'px', '--ra-tone': rarityTone(reward) } as CSSProperties
  // Клетка пропуска: вещь — тот же 3D-рендер на цвете редкости, что в магазине, и слово редкости крупно.
  if (cell && reward.kind === 'ITEM' && it?.code) {
    const ref: ItemRef = { code: it.code, name: it.name || '', slot: it.slot || '', rarity: reward.rarity || it.rarity || 'EPIC', preview: itemArt(it), variant: it.variant, color: it.color, tintFrom: it.tintFrom }
    return (
      <span className="ra ra-card" style={style}>
        <Suspense fallback={<span className="skel" style={{ display: 'block', width: '100%', height: '100%' }} />}>
          {/* Эффект и эмоция на маленькой фигуре в клетке не видны: картинка каталога показывает саму вещь. */}
          <ShopItemCard item={ref} art={(ref.slot === 'EFFECT' || ref.slot === 'EMOTE') && ref.preview ? <ItemPic className="ra-fx" src={ref.preview} /> : undefined} name={ref.name} rarity={ref.rarity} static compact />
        </Suspense>
      </span>
    )
  }
  if (reward.kind === 'MYSTERY') {
    // Закрытая карта: вещь той недели клиенту ещё неизвестна.
    const q = <b className="ra-q">?</b>
    return reward.of === 'FRAGMENTS' ? (
      <span className="ra ra-frag ra-mystery" style={style}>
        <span className="ra-shard">{q}</span>
        {reward.amount ? <b className="ra-count">×{reward.amount}</b> : null}
      </span>
    ) : (
      <span className="ra ra-item ra-mystery" style={style}>
        <span className="ra-frame">{q}</span>
      </span>
    )
  }
  if (reward.kind === 'RUBIES') {
    return (
      <span className="ra ra-rubies" style={style}>
        <Ruby size={Math.round(size * 0.82)} />
      </span>
    )
  }
  if (reward.kind === 'SHARDS') {
    return (
      <span className="ra ra-rubies ra-shards" style={style}>
        <Shard size={Math.round(size * 0.8)} />
      </span>
    )
  }
  if (reward.kind === 'CHEST') {
    return (
      <span className="ra ra-chest" style={style}>
        <ChestLive ready={false} tier={reward.tier} size={Math.round(size * 0.8)} inScene={inScene} />
      </span>
    )
  }
  if (reward.kind === 'FRAGMENTS' && !preview) {
    return (
      <span className="ra ra-frag" style={style}>
        <CurrencyIcon art={('fragment-' + rewardRarity(reward).toLowerCase()) as CurrencyArt} size={Math.round(size * 0.9)} />
        <b className="ra-count">×{reward.amount}</b>
      </span>
    )
  }
  if (reward.kind === 'FRAGMENTS') {
    return (
      <span className="ra ra-frag" style={style}>
        <span className="ra-shard">{preview ? <img src={preview} alt="" draggable={false} /> : null}</span>
        <b className="ra-count">×{reward.amount}</b>
      </span>
    )
  }
  return (
    <span className={'ra ra-item' + (reward.owned ? ' owned' : '')} style={style}>
      <span className="ra-frame">
        {preview ? (
          <img src={preview} alt="" draggable={false} />
        ) : (
          // Вещи без модели (заглушка календаря) приходят с названием и без превью: подарок вместо пустой рамки.
          <span className="ra-gift" aria-hidden="true">
            <PxIcon name="gift" size={Math.round(size * 0.5)} />
          </span>
        )}
      </span>
    </span>
  )
}

/** Сумма рубинов в списке наград. */
export const rubiesIn = (list: Reward[]) =>
  list.reduce((n, r) => n + (r.kind === 'RUBIES' ? r.amount : 0), 0)

/**
 * Каким выглядит сундук дня: по самой ценной награде внутри. Сундук даёт свой
 * тир, вещь — по редкости (эпическая и выше — эпический, редкая — редкий).
 * Так день 7 и день с вещью PLUS видно издалека.
 */
export function dayChestTier(list: Reward[] | undefined): ChestTier {
  const order: ChestTier[] = ['COMMON', 'RARE', 'EPIC', 'LEGEND']
  let best: ChestTier = 'COMMON'
  const bump = (t: ChestTier) => {
    if (order.indexOf(t) > order.indexOf(best)) best = t
  }
  for (const r of list || []) {
    if (r.kind === 'CHEST') bump(r.tier)
    if (r.kind === 'ITEM') {
      const rar = r.rarity || r.item?.rarity || 'EPIC'
      if (rar === 'LEGENDARY' || rar === 'MYTHIC' || rar === 'RELIC') bump('LEGEND')
      else if (rar === 'EPIC') bump('EPIC')
      else if (rar === 'RARE') bump('RARE')
    }
  }
  return best
}
