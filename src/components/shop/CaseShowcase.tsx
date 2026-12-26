import { memo, useMemo } from 'react'
import { Icon } from '../Icon'
import { ShopItemCard } from './ShopItemCard'
import { useVirtualRows } from './useVirtualRows'
import { prizeList, tiles, type Prize, type Tile, type Way } from './chestItems'
import { intlTag, useT } from '../../i18n'
import '../../styles/pixel/case-showcase.css'

/** Рубины или осколки из сундука: от и до; `always` — в каждом открытии. */
export interface Coin {
  kind: 'rubies' | 'shards'
  min: number
  max: number
  always?: boolean
  /** Каждое открытие даёт что-то одно: это или вот это. */
  or?: Coin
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

const span = (c: Coin) => (c.min === c.max ? num(c.max) : num(c.min) + '–' + num(c.max))

function CoinPic({ kind }: { kind: Coin['kind'] }) {
  const t = useT()
  return <img src={ART[kind]} alt={kind === 'rubies' ? t('Рубины') : t('Осколки')} decoding="async" draggable={false} />
}

/** Рубины и осколки — такая же карточка, как вещь (владелец 24.12.2026): картинка и сколько, без редкости. */
function CoinCard({ coin }: { coin: Coin }) {
  const t = useT()
  return (
    <ShopItemCard
      className={'cv-coin is-' + coin.kind + (coin.or ? ' is-or' : '')}
      art={coin.or ? <span className="cv-or">{[coin.or, coin].map((c) => <CoinPic key={c.kind} kind={c.kind} />)}</span> : <CoinPic kind={coin.kind} />}
      name={coin.or ? span(coin.or) + ' ' + t('или') + ' ' + span(coin) : span(coin)}
      rarity="COMMON"
      noRarity
      static
      extra={coin.always ? <span className="cv-always">{t('всегда')}</span> : null}
    />
  )
}

function Grid({ list }: { list: Prize[] }) {
  const v = useVirtualRows(list.length, { minCol: 130, gap: 10, guess: 210, kin: 'case-window' })
  return (
    <div ref={v.ref} className="cv-grid" style={{ paddingTop: v.padTop, paddingBottom: v.padBottom }}>
      {list.slice(v.from, v.to).map((x) => ('tile' in x ? <Cell key={x.tile.base} x={x.tile} /> : <CoinCard key={x.coin.kind + (x.coin.always ? '!' : '')} coin={x.coin} />))}
    </div>
  )
}

/** «Может выпасть»: всё одним списком. Без шансов и процентов. */
export function CaseShowcase({ items, coins }: { items: Way[] | null; coins: Coin[] }) {
  const t = useT()
  const list = useMemo(() => prizeList(tiles(items ?? []), coins), [items, coins])
  return (
    <div className="cv">
      <h4 className="cv-h">{t('Может выпасть')}</h4>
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
