import type { CSSProperties } from 'react'
import { RARITY_TONE } from './rarity'
import type { Rarity } from '../../lib/rubies'
import type { EffectKind } from './effectsData'

/**
 * Превью эффекта: короткая петля на пиксельной болванке. На карточке стоит кадр
 * из середины петли, под мышью и в окне покупки (примерка) она идёт. Не слова,
 * а картинка: имя и цена под ней.
 */
type Family = 'burst' | 'beam' | 'ring' | 'rise' | 'fall' | 'spin'

const FAMILY: Record<string, Family> = {
  pillar: 'beam',
  ringFlash: 'ring',
  soul: 'rise',
  angel: 'rise',
  hearts: 'rise',
  tombstone: 'fall',
  pixels: 'fall',
  confetti: 'fall',
  shards: 'burst',
  storm: 'spin',
  tornado: 'spin',
  orbit: 'spin',
  rings: 'spin',
  halo: 'ring',
  hat: 'ring',
  ghostHat: 'rise',
  wings: 'burst',
  tentacles: 'burst',
  star: 'spin',
}

/** Цвета по смыслу имени; остальное красится цветом редкости. */
const HUE: Record<string, [string, string]> = {
  blood: ['#d83a3a', '#7a1620'],
  fire: ['#ff8a2a', '#ffd23a'],
  flame: ['#ff8a2a', '#ffd23a'],
  ice: ['#7fd8ff', '#e8fbff'],
  toxic: ['#7be04a', '#2f7a1c'],
  void: ['#7a4cff', '#1d1233'],
  gold: ['#ffc83a', '#fff0a8'],
  legend: ['#ffc83a', '#ff6a3a'],
  angel: ['#fff0a8', '#ffffff'],
  soul: ['#7fe8ff', '#ffffff'],
  hearts: ['#ff5c8a', '#ffb3c8'],
  lightning: ['#ffe45c', '#ffffff'],
  glitch: ['#3affb0', '#ff3a8a'],
  rainbow: ['#ff5c5c', '#5cb8ff'],
}

const PARTS = 10

export const familyOf = (kind: EffectKind, style: string): Family => (kind === 'kill_effect' || kind === 'aura' ? (FAMILY[style] ?? 'burst') : 'burst')

export function EffectArt({ kind, style, rarity, play }: { kind: EffectKind; style: string; rarity?: Rarity; play?: boolean }) {
  const fam = familyOf(kind, style)
  const [c1, c2] = HUE[style] ?? [rarity ? RARITY_TONE[rarity] : 'var(--m-accent)', 'var(--m-fg)']
  const css = { ['--c1' as string]: c1, ['--c2' as string]: c2 } as CSSProperties
  return (
    <div className={'fx-art fx-k-' + kind + ' fx-f-' + fam + (play ? ' is-play' : '')} style={css} aria-hidden>
      {kind === 'streak_banner' ? (
        <b className="fx-banner">×5</b>
      ) : kind === 'swing_trail' ? (
        <>
          <i className="fx-blade" />
          {Array.from({ length: 6 }, (_, i) => (
            <i key={i} className="fx-seg" style={{ ['--i' as string]: i }} />
          ))}
        </>
      ) : (
        <>
          <i className="fx-dummy" />
          {Array.from({ length: PARTS }, (_, i) => (
            <i key={i} className="fx-p" style={{ ['--i' as string]: i, ['--a' as string]: (360 / PARTS) * i + 'deg' }} />
          ))}
        </>
      )}
    </div>
  )
}
