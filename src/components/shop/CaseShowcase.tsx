import { memo, useMemo } from 'react'
import { Icon } from '../Icon'
import { ShopItemCard } from './ShopItemCard'
import { useVirtualRows } from './useVirtualRows'
import { tiles, type Tile, type Way } from './chestItems'
import { intlTag, useT } from '../../i18n'
import '../../styles/pixel/case-showcase.css'

/** Рубины или осколки из сундука: от и до; `always` — в каждом открытии. */
export interface Coin {
  kind: 'rubies' | 'shards'
  min: number
  max: number
  always?: boolean
}

const Cell = memo(function Cell({ x }: { x: Tile }) {
  const t = useT()
  // Одна карточка на все расцветки: «Олень — белый» здесь просто «Олень».
  const name = x.way.item.name.split(' — ')[0]!
  return (
    <ShopItemCard
      item={x.way.item}
      name={name}
      rarity={x.way.item.rarity}
      static
      extra={
        x.owned ? (
          <span className="cv-own" aria-label={t('Есть')}>
            <Icon id="i-check" />
          </span>
        ) : null
      }
    />
  )
})

const num = (n: number) => n.toLocaleString(intlTag())
const ART = { rubies: '/packs/ruby-cluster.png', shards: '/currency/shard.png' }

/** Рубины и осколки — такая же карточка, как вещь (владелец 24.12.2026): картинка и сколько, без редкости. */
function CoinCard({ coin }: { coin: Coin }) {
  const t = useT()
  return (
    <ShopItemCard
      className={'cv-coin is-' + coin.kind}
      art={<img src={ART[coin.kind]} alt={coin.kind === 'rubies' ? t('Рубины') : t('Осколки')} decoding="async" draggable={false} />}
      name={coin.min === coin.max ? num(coin.max) : num(coin.min) + '–' + num(coin.max)}
      rarity="COMMON"
      noRarity
      static
      extra={coin.always ? <span className="cv-always">{t('всегда')}</span> : null}
    />
  )
}

function Grid({ list }: { list: Tile[] }) {
  const v = useVirtualRows(list.length, { minCol: 130, gap: 10, guess: 210, kin: 'case-window' })
  return (
    <div ref={v.ref} className="cv-grid" style={{ paddingTop: v.padTop, paddingBottom: v.padBottom }}>
      {list.slice(v.from, v.to).map((x) => (
        <Cell key={x.base} x={x} />
      ))}
    </div>
  )
}

/** «Может выпасть»: рубины и осколки своим рядом, под ними все вещи от самых редких. Без шансов и процентов. */
export function CaseShowcase({ items, coins, heading }: { items: Way[] | null; coins: Coin[]; heading?: string }) {
  const t = useT()
  const list = useMemo(() => tiles(items ?? []), [items])
  return (
    <div className="cv">
      <h4 className="cv-h">{heading ?? t('Может выпасть')}</h4>
      {coins.length ? (
        <div className="cv-coins">
          {coins.map((c) => (
            <CoinCard key={c.kind + (c.always ? '!' : '')} coin={c} />
          ))}
        </div>
      ) : null}
      {items ? (
        <Grid list={list} />
      ) : (
        <div className="cv-grid" aria-hidden="true">
          {Array.from({ length: 12 }, (_, i) => (
            <span key={i} className="skel cv-skel" />
          ))}
        </div>
      )}
    </div>
  )
}
