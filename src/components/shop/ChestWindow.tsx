import { useMemo, type CSSProperties, type ReactNode } from 'react'
import { ChestLive } from '../daily/ChestLive'
import type { Theme as ChestTheme } from '../daily/chestThemes'
import { RARITY_PALETTE } from '../../lib/rarityPalette'
import type { ChestTier, ItemRef, Rarity } from '../../lib/rubies'
import { LoadFail } from '../loadfail/LoadFail'
import { Overlay } from '../v8/Overlay'
import { CaseShowcase, type Coin } from './CaseShowcase'
import { ItemCardArt } from './ItemCardArt'
import { SceneBack } from './ShopStage'
import { floatItems, type Way } from './chestItems'
import '../../styles/pixel/shop2.css'
import '../../styles/pixel/case-card.css'
import '../../styles/pixel/chest-window.css'

/**
 * «Что внутри» (владелец 24.12.2026): сверху сундук целиком и вещи вокруг него, под ним название и редкость, дальше «Может выпасть»
 * и кнопка внизу. Одно окно на ящики магазина (Cases), сундук за игру (PlayChestWindow) и свои сундуки (OwnChestWindow).
 */
export function ChestWindow({ label, name, tone, rarity, chest, size = 190, cover = [], items, coins, failed, onRetry, retryKey, foot, count, onClose, onWarm, shaking = false }: {
  label: string
  name: string
  /** Цвет сундука (caseTheme). */
  tone: string
  rarity: Rarity
  chest: { tier: ChestTier; tint?: string; theme?: ChestTheme }
  size?: number
  /** Что парит вокруг, пока состава нет. */
  cover?: ItemRef[]
  items: Way[] | null
  coins: Coin[]
  failed: boolean
  onRetry: () => void
  retryKey: string
  foot: ReactNode
  /** Сколько сундуков открыть: стоит перед кнопкой. */
  count?: ReactNode
  onClose: () => void
  onWarm?: () => void
  /** «Open» is pressed: the chest trembles until the film takes over. */
  shaking?: boolean
}) {
  const around = useMemo(() => floatItems(items ? items.map((w) => w.item) : cover), [items, cover])
  const pal = RARITY_PALETTE[rarity]
  return (
    <Overlay center size={920} onClose={onClose} label={label}>
      <div className="cw" style={{ ['--ct' as string]: tone, ['--sh-tone' as string]: tone, ['--rt' as string]: pal.tone, ['--ri' as string]: RARITY_PALETTE.COMMON.ink } as CSSProperties} onPointerEnter={onWarm}>
        <div className="cw-scroll">
          <header className="cw-hero">
            <SceneBack feet={0.86} />
            <span className="cw-stage" aria-hidden="true">
              {around.map((it, i) => (
                <span key={i} className="cw-it">
                  <ItemCardArt item={it} />
                </span>
              ))}
              <span className="cw-chest" data-plain={chest.theme ? undefined : ''} data-shake={shaking ? '' : undefined}>
                <ChestLive ready tier={chest.tier} tint={chest.tint} theme={chest.theme} size={size} look="model" />
              </span>
            </span>
            <h3>{name}</h3>
            <span className="rcs-badge">{pal.name()}</span>
          </header>
          {failed ? <LoadFail shape="section" retryKey={retryKey} onRetry={onRetry} /> : <CaseShowcase items={items} coins={coins} />}
        </div>
        <div className="cw-foot">
          {count}
          {foot}
        </div>
      </div>
    </Overlay>
  )
}
