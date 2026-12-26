import { Suspense, lazy, useEffect, useMemo, useState } from 'react'
import { Ruby } from '../Ruby'
import { PxIcon } from '../PxIcon'
import { catalogKnowing, type CosmeticItem } from '../../lib/gameProfile'
import { hoverTry, hoverTryProps, tryAway, tryNow } from '../../lib/shopTry'
import { trackImpression } from '../../lib/uiTrack'
import { almostDone, type AlmostCard } from './almostDone'
import { openChest } from './chestOnly'
import { dayOffers } from './shelfPicks'
import { markRiseSeen, riseDay, riseOf, riseUnseen } from './risingTopUps'
import { FragBar } from './rarityUi'
import { ShopItemCard } from './ShopItemCard'
import type { Shop } from './ShopKit'
import { intlTag, useT } from '../../i18n'

const TopUpRise = lazy(() => import('./TopUpRise'))

/** Почти собранные вещи: список берёт подсказки каталога (сундук, календарь), сами фрагменты — из ответа службы. */
export function useAlmostDone(fragments: NonNullable<Shop['workshop']>['fragments'] | undefined): AlmostCard[] {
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
  return useMemo(() => almostDone(fragments ?? [], (code) => hints.get(code)), [fragments, hints])
}

export function AlmostItem({ x, was, busy, onBuy }: { x: AlmostCard; was?: number; busy: boolean; onBuy: () => void }) {
  const t = useT()
  const { card, way } = x
  const code = card.item.code
  const btnRef = useMemo(() => hoverTryProps(code).ref, [code])
  const show = () => hoverTry(code)
  return (
    <ShopItemCard
      item={card.item}
      name={card.item.name}
      rarity={card.item.rarity}
      kind="item"
      row
      dataId={code}
      btnRef={btnRef}
      className="al-item"
      extraProps={{ 'data-almost': code }}
      onEnter={(pt) => pt === 'mouse' && tryNow(show)}
      onLeave={(pt) => pt === 'mouse' && tryAway(() => hoverTry(null))}
      onPick={show}
      price={<FragBar have={card.have} need={card.need} rarity={card.item.rarity} />}
      act={
        way.kind === 'buy' ? (
          <button type="button" className="btn sm primary" disabled={busy} data-track="almost_topup" data-kind="item" data-id={code} aria-label={t('Докупить')} onClick={onBuy}>
            <span className="al-word">{t('Докупить')}</span>
            <Ruby size={14} />
            {way.price.toLocaleString(intlTag())}
            {was ? <s>{was.toLocaleString(intlTag())}</s> : null}
          </button>
        ) : way.kind === 'chest' ? (
          <button type="button" className="btn sm secondary" data-track="almost_chest" data-kind="item" data-id={code} onClick={() => openChest(way.chest)}>
            <PxIcon name="chest" size={14} />
            {t('Из сундука')}
          </button>
        ) : (
          <span className="al-note">{t('Только в календаре')}</span>
        )
      }
    />
  )
}

export function AlmostDoneSection({ s, list }: { s: Shop; list: readonly AlmostCard[] }) {
  const t = useT()
  // Скидка дня на такую вещь стоит здесь же, а не второй карточкой в «Популярном».
  const deals = useMemo(() => new Map((s.day ? dayOffers(s.day) : []).map((o) => [o[0].item.code, o])), [s.day])
  useEffect(() => {
    if (s.on && list.length) trackImpression('almost', list.map((x) => x.card.item.code))
  }, [s.on, list])
  const rise = useMemo(() => riseOf(s.workshop?.fragments), [s.workshop?.fragments])
  const [look, setLook] = useState(false)
  useEffect(() => {
    if (!s.on || !rise || !riseUnseen(rise.at)) return
    markRiseSeen(rise.at)
    setLook(true)
  }, [s.on, rise?.at])
  if (!s.signedIn || (!list.length && !rise)) return null
  return (
    <section id="shop-almost" className="v8-shop-panel sv-sec" data-section="almost">
      <div className="sh-head">
        <h2>{t('Почти собрано')}</h2>
        {rise ? (
          <button type="button" className="btn sm secondary al-rise" data-track="almost_rise" onClick={() => setLook(true)}>
            {t('С {date} дороже', { date: riseDay(rise.at) })}
          </button>
        ) : null}
      </div>
      {look && rise ? (
        <Suspense fallback={null}>
          <TopUpRise rise={rise} busy={s.busy} onClose={() => setLook(false)}
            onBuy={(x) => {
              setLook(false)
              void s.doTopUpFragments({ item: x.card.item, topUp: x.now, have: x.card.have, need: x.card.need }, 'shop')
            }} />
        </Suspense>
      ) : null}
      <div className="al-list" role="list">
        {list.map((x) => {
          const deal = x.way.kind === 'buy' ? deals.get(x.card.item.code) : undefined
          if (deal && x.way.kind === 'buy' && deal[0].price < x.way.price)
            return <AlmostItem key={x.card.item.code} x={{ ...x, way: { kind: 'buy', price: deal[0].price } }} was={x.way.price} busy={s.todayActs.busy === x.card.item.code} onBuy={() => s.todayActs.onBuy(deal[0], deal[1])} />
          return <AlmostItem key={x.card.item.code} x={x} busy={s.busy === x.card.item.code}
            onBuy={() => void s.doTopUpFragments({ item: x.card.item, topUp: x.way.kind === 'buy' ? x.way.price : 0, have: x.card.have, need: x.card.need }, 'shop')} />
        })}
      </div>
    </section>
  )
}
