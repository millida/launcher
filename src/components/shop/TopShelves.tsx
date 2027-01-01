import { memo, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Ruby } from '../Ruby'
import { intlTag, useT } from '../../i18n'
import { loadCosmeticCatalog, loadCosmeticOwned, type CosmeticItem } from '../../lib/gameProfile'
import { hoverFx, hoverTry, hoverTryProps, tryAway, tryCode, tryNow } from '../../lib/shopTry'
import { lookSlotOf, useShopLook } from '../../state/shopLook'
import { useShopPick } from '../../state/shopPick'
import { useShopSale } from '../../state/shopSale'
import { cardCut } from '../../lib/shopSale'
import type { ShopDay } from '../../lib/rubies'
import type { TodayActs } from './Today'
import { CardBtn, ShopItemCard } from './ShopItemCard'
import { DayClock, OffBadge } from './SetsV2'
import { bestsellers, dayOffers, itemCard, shelvesOn, type Offer } from './shelfPicks'
import type { AlmostCard } from './almostDone'
import { faceFirst, offerBases } from './showcase'
import { usePieces } from './usePieces'
import '../../styles/pixel/shop-items.css'

const ROWS = 2
const MOST = 20

/** Полка в два полных ряда: сколько колонок встало, столько и карточек, без хвоста в последнем ряду. */
export function Shelf({ id, title, clock, count, children }: { id: string; title: string; clock?: ReactNode; count: number; children: (shown: number) => ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const [cols, setCols] = useState(5)
  useEffect(() => {
    const el = box.current
    if (!el) return
    const ro = new ResizeObserver(() => setCols(Math.max(1, getComputedStyle(el).gridTemplateColumns.split(' ').length)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const most = Math.min(count, cols * ROWS)
  return (
    // Born under the edge of the screen, so born with its animations paused: `data-off` set a frame later restyled every card again.
    <section id={id} className="sv-sec ts-shelf" data-section={id.slice(5)} data-off="">
      <div className="sh-head">
        <h2>{title}</h2>
        {clock}
      </div>
      <div ref={box} className="si-grid" role="list">
        {children(most > cols ? most - (most % cols) : most)}
      </div>
    </section>
  )
}

const ShelfCard = memo(function ShelfCard({ offer, index, on, busy, hand }: { offer: Offer; index: number; on: boolean; busy: boolean; hand: { pick: (o: Offer) => void; buy: (o: Offer) => void } }) {
  const t = useT()
  const [card, source] = offer
  const code = tryCode(card.item)
  const off = cardCut(card)
  // Начатая вещь: цена на кнопке — за недостающие фрагменты, процент скидки дня её не описывает.
  const part = card.fragments && card.fragments.have > 0 ? card.fragments : null
  return (
    <ShopItemCard item={card.item} name={card.item.name} rarity={card.item.rarity} index={index} selected={on} pressed={on} kind="shelf" dataId={card.item.code} hint={t('Примерить')}
      btnRef={hoverTryProps(code).ref}
      onEnter={(pt) => pt === 'mouse' && tryNow(() => (hoverFx(null), hoverTry(code)))}
      onLeave={(pt) => pt === 'mouse' && tryAway(() => hoverTry(null))}
      onPick={() => hand.pick(offer)}
      act={
        <CardBtn track={'shelf_buy_' + source} id={card.item.code} disabled={busy} onClick={() => hand.buy(offer)}>
          <Ruby size={18} />
          {card.price.toLocaleString(intlTag())}
          {off ? <s>{off.was.toLocaleString(intlTag())}</s> : null}
        </CardBtn>
      }
      extra={part ? <span className="ts-off"><span className="sv-off is-part">{t('собрано {n} из {m}', { n: part.have, m: part.need })}</span></span> : off ? <span className="ts-off"><OffBadge pct={card.discountPct} /></span> : null} />
  )
})

/** Верх магазина (24.12.2026): «Чаще всего берут» по покупкам за 30 дней, затем «Предложения дня» со временем до смены. */
export function TopShelves({ day, acts, skip, onEnd }: { day: ShopDay | null; acts: TodayActs; /** Эти вещи уже стоят выше, в «Почти собрано». */ skip: readonly AlmostCard[]; onEnd: () => void }) {
  const t = useT()
  const sale = useShopSale()
  const [items, setItems] = useState<CosmeticItem[]>([])
  const [owned, setOwned] = useState<ReadonlySet<string>>(new Set())
  useEffect(() => {
    let alive = true
    void Promise.all([loadCosmeticCatalog(), loadCosmeticOwned().catch(() => ({ items: [] as string[] }))])
      .then(([c, own]) => {
        if (!alive) return
        setItems(c.items ?? [])
        setOwned(new Set(own.items.flatMap((code) => [code, code.split('~')[0]!])))
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [acts.balance, sale])
  const above = useMemo(() => new Set(skip.map((x) => x.card.item.code)), [skip])
  const deals = useMemo(() => (day ? dayOffers(day).filter(([c]) => !above.has(c.item.code)) : []), [day, above])
  const top = useMemo(() => bestsellers(faceFirst(items, owned, offerBases(day)), owned, new Set([...above, ...deals.map(([c]) => c.item.code)]), MOST).map((c): Offer => [itemCard(c), 'wardrobe']), [items, owned, day, deals, above])
  const picked = useShopPick((s) => s.pick?.id)
  const live = useRef(acts)
  live.current = acts
  const buy = useCallback((o: Offer) => live.current.onBuy(o[0], o[1]), [])
  const pick = useCallback(
    (o: Offer) => {
      const [{ item, price }, source] = o
      const was = cardCut(o[0])?.was
      const slot = lookSlotOf(item.slot, item.name)
      const store = useShopPick.getState()
      store.release?.()
      hoverFx(null)
      hoverTry(tryCode(item), undefined, item.slot === 'EMOTE')
      if (slot) useShopLook.getState().put({ slot, item, price, was, offer: source !== 'wardrobe', owned: false })
      store.set({ id: item.code, name: item.name, rarity: item.rarity, price, was, owned: false, worn: false, busy: false, onBuy: () => buy(o) })
    },
    [buy],
  )
  const hand = useMemo(() => ({ pick, buy }), [pick, buy])
  // Twenty cards of one shelf in a frame, twenty of the other in the next.
  const pieces = usePieces(2, 'shelves')
  if (!shelvesOn(day?.experiments)) return null
  const cards = (list: Offer[], n: number) => list.slice(0, n).map((o, i) => <ShelfCard key={o[1] + o[0].item.code} offer={o} index={i} on={picked === o[0].item.code} busy={acts.busy === o[0].item.code} hand={hand} />)
  return (
    <div id="shop-popular" className="ts">
      {top.length ? (
        <Shelf id="shop-top" title={t('Чаще всего берут')} count={top.length}>
          {(n) => cards(top, n)}
        </Shelf>
      ) : null}
      {deals.length && pieces > 1 ? (
        <Shelf id="shop-day" title={t('Предложения дня')} clock={<DayClock to={day!.day.refreshAt} onEnd={onEnd} />} count={deals.length}>
          {(n) => cards(deals, n)}
        </Shelf>
      ) : null}
    </div>
  )
}
