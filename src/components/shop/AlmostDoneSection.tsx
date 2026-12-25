import { useEffect, useMemo, useState } from 'react'
import { Ruby } from '../Ruby'
import { PxIcon } from '../PxIcon'
import { catalogKnowing, type CosmeticItem } from '../../lib/gameProfile'
import { trackImpression } from '../../lib/uiTrack'
import { wearNow } from '../../state/wearIntent'
import { almostDone, type AlmostWay } from './almostDone'
import { openChest } from './chestOnly'
import { gridCols, ItemArt, toneStyle } from './parts'
import { FragBar, RarityFx } from './rarityUi'
import type { Shop } from './ShopKit'
import { intlTag, useT } from '../../i18n'

const num = (n: number) => n.toLocaleString(intlTag())
const priceOf = (way: AlmostWay) => (way.kind === 'buy' ? way.price : 0)
const chestOfWay = (way: AlmostWay) => (way.kind === 'chest' ? way.chest : '')

export function AlmostDoneSection({ s }: { s: Shop }) {
  const t = useT()
  const fragments = s.workshop?.fragments
  const codes = useMemo(() => (fragments ?? []).map((f) => f.item.code), [fragments])
  const [hints, setHints] = useState<ReadonlyMap<string, CosmeticItem>>(new Map())
  useEffect(() => {
    if (!codes.length) return
    let live = true
    catalogKnowing(codes)
      .then((cat) => live && setHints(new Map(cat.items.map((c) => [c.id, c]))))
      .catch(() => undefined)
    return () => {
      live = false
    }
  }, [codes])
  const list = useMemo(() => almostDone(fragments ?? [], (code) => hints.get(code)), [fragments, hints])
  useEffect(() => {
    if (s.on && list.length) trackImpression('almost', list.map((x) => x.card.item.code))
  }, [s.on, list])
  if (!s.signedIn || !list.length) return null
  return (
    <section id="shop-almost" className="sv-sec" data-section="almost">
      <div className="sh-head">
        <h2>{t('Почти собрано')}</h2>
      </div>
      <div className="sh-grid is-fit" style={gridCols(list.length)} role="list">
        {list.map(({ card, missing, way }) => (
          <div key={card.item.code} role="listitem" className="sh-card is-show" style={toneStyle(card.item)} data-rar={card.item.rarity} data-kind="item" data-id={card.item.code} data-almost={card.item.code}>
            <RarityFx />
            <ItemArt item={card.item} />
            <b className="sh-card-name">{card.item.name}</b>
            <span className="sh-card-meta">
              <FragBar have={card.have} need={card.need} rarity={card.item.rarity} />
            </span>
            <span className="al-note">{way.kind === 'buy' ? t('не хватает {n}', { n: missing }) : way.kind === 'chest' ? t('Только из сундука') : t('Только в календаре')}</span>
            <span className="sh-card-foot">
              {way.kind === 'buy' ? (
                <button
                  className="btn sm primary"
                  disabled={s.busy === card.item.code}
                  data-track="almost_topup"
                  data-kind="item"
                  data-id={card.item.code}
                  onClick={() => void s.doTopUpFragments({ item: card.item, topUp: priceOf(way), have: card.have, need: card.need }, 'shop')}
                >
                  {t('Докупить')}
                  <span className="sh-pr">
                    <Ruby size={15} />
                    <b>{num(way.price)}</b>
                  </span>
                </button>
              ) : way.kind === 'chest' ? (
                <button className="btn sm secondary" data-track="almost_chest" data-kind="item" data-id={card.item.code} onClick={() => openChest(chestOfWay(way))}>
                  <PxIcon name="chest" size={16} />
                  {t('Открыть сундук')}
                </button>
              ) : null}
              <button className="btn sm ghost" data-track="almost_open" data-kind="item" data-id={card.item.code} onClick={() => wearNow([{ code: card.item.code }])}>
                {t('Примерить')}
              </button>
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}
