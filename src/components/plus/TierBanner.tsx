import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Shard } from '../shop/parts'
import { PxIcon } from '../PxIcon'
import { Ruby } from '../Ruby'
import { ChestArt } from '../daily/ChestArt'
import { useOfferTotals } from '../daily/passTotals'
import { RewardArt } from '../daily/rewards'
import { chestCount, diamondRowOf, paidTrackGrants } from '../daily/plusPass'
import { ItemShot, type TodayActs } from '../shop/Today'
import { CardBtn, ShopItemCard } from '../shop/ShopItemCard'
import { OffBadge } from '../shop/OffBadge'
import { CurrencyIcon } from '../CurrencyIcon'
import { hoverTry, prefetchTry, tryCode } from '../../lib/shopTry'
import { liveInterval } from '../../lib/liveInterval'
import { tierPct, payablePrice, type ItemRef, type Rules } from '../../lib/rubies'
import { PLUS_PASS } from '../daily/chestDrops'
import { cosmeticSlotName } from '../../lib/cosmeticSlots'
import { usePlus } from '../../state/plus'
import { formatNumber, useT } from '../../i18n'
import { plural } from '../../lib/format'
import { useMoney } from '../../lib/useMoney'
import { PlusPrice } from './PlusPrice'
import { PlusMainBtn, TIER_ACCENT, TierHead, type Tier } from './PlusV4'
import { useSubData, type Entry } from './SubShop'
import { alongWith, lavkaShowcase, tierLooks } from './tierItems'
import '../../styles/pixel/plus-v4.css'
import '../../styles/pixel/plus-offer.css'

/** Плитка «что входит» (владелец 20.12: «красивыми маленькими квадратными плитками-иконками с числом, без абзацев»). */
function Tile({ art, n, word }: { art: ReactNode; n: string; word: string }) {
  return (
    <li className="pvo-tile">
      <span className="pvo-tile-art" aria-hidden="true">{art}</span>
      <b data-long={n.length > 6 || undefined}>{n}</b>
      <small>{word}</small>
      <span className="mk-px-ring" aria-hidden="true" />
    </li>
  )
}

/** Вещь подписки ещё не приехала: та же плитка, на месте картинки и слов — скелетон. */
const WaitTile = () => (
  <li className="pvo-tile is-wait" aria-hidden="true">
    <span className="pvo-tile-art"><i className="skel" /></span>
    <i className="skel" />
    <i className="skel" />
    <span className="mk-px-ring" />
  </li>
)

const GLYPH = {
  theme: 'M12 2a10 10 0 100 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.3 0-1.1.9-2 2-2h2.4c3 0 5.1-2.4 5.1-5.4C22.5 5.6 17.8 2 12 2zM6.5 12a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm3-4a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm5 0a1.5 1.5 0 110-3 1.5 1.5 0 010 3zm3 4a1.5 1.5 0 110-3 1.5 1.5 0 010 3z',
  sale: 'M3 3h8l10 10-8 8L3 11V3zm4.5 3.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3z',
  badge: 'M12 18.26l-7.053 3.948 1.575-7.928L.588 8.792l8.027-.952L12 .5l3.385 7.34 8.027.952-5.934 5.488 1.575 7.928z',
} as const
const Glyph = ({ d }: { d: keyof typeof GLYPH }) => <svg viewBox="0 0 24 24" width={30} height={30} fill="var(--a)"><path d={GLYPH[d]} /></svg>

/** Всё, что даёт подписка, плитками: валюта и сундуки пропуска сезона, вещи, бонусы. Числа — из итогов сезона службы. */
function TierTiles({ tier, season, onMore, children }: { tier: Tier; season?: Rules['season']; onMore?: () => void; children?: ReactNode }) {
  const t = useT()
  const totals = useOfferTotals(season)
  const plus = (tier === 'DIAMOND' && diamondRowOf(season)) || totals?.plus
  if (!totals || !plus) return <ul className="pvo-tiles" aria-busy="true">{Array.from({ length: 8 }, (_, n) => <WaitTile key={n} />)}</ul>
  const { fragments, items } = paidTrackGrants(totals, tier)
  const n = chestCount(plus)
  const chest = plus.chests.LEGEND ? 'LEGEND' : plus.chests.EPIC ? 'EPIC' : plus.chests.RARE ? 'RARE' : 'COMMON'
  return (
    <ul className="pvo-tiles" aria-label={t('Что входит')}>
      {plus.rubies > 0 && <Tile art={<Ruby size={30} />} n={tier === 'PLUS' ? t('до {n}', { n: formatNumber(plus.rubies) }) : formatNumber(plus.rubies)} word={plural(plus.rubies, t('рубин'), t('рубина'), t('рубинов'))} />}
      {!!plus.shards && plus.shards > 0 && <Tile art={<Shard size={30} />} n={formatNumber(plus.shards)} word={plural(plus.shards, t('осколок'), t('осколка'), t('осколков'))} />}
      {n > 0 && <Tile art={<ChestArt ready={false} tier={chest} size={34} />} n={formatNumber(n)} word={plural(n, t('сундук'), t('сундука'), t('сундуков'))} />}
      {fragments > 0 && <Tile art={<CurrencyIcon art="fragment-epic" size={30} />} n={formatNumber(fragments)} word={plural(fragments, t('фрагмент'), t('фрагмента'), t('фрагментов'))} />}
      {items.length > 0 && <Tile art={<RewardArt reward={{ kind: 'ITEM', item: items[0]! }} size={34} />} n={formatNumber(items.length)} word={plural(items.length, t('вещь'), t('вещи'), t('вещей'))} />}
      {children}
      <Tile art={<Glyph d="sale" />} n={'−' + tierPct(tier) + '%'} word={t('скидка')} />
      <Tile art={<Shard size={30} />} n={'×' + formatNumber(PLUS_PASS.shardBoost)} word={t('осколки')} />
      <Tile art={<Glyph d="theme" />} n={t('Тема')} word={t('лаунчера')} />
      <Tile art={<Glyph d="badge" />} n={t('Знак')} word={t('у ника')} />
      {onMore ? (
        <li className="pvo-tile pvo-more">
          <button type="button" className="pv-included" data-track={'plus_card_more_' + tier.toLowerCase()} onClick={onMore}>{t('Ещё')}</button>
          <span className="mk-px-ring" aria-hidden="true" />
        </li>
      ) : null}
    </ul>
  )
}

export function IncludedItem({ item, selected, pick }: { item: ItemRef; selected: boolean; pick: () => void }) {
  const t = useT()
  const shot = item.code.split('~')[0] === 'PUPPY' ? { ...item, slot: 'HEAD' } : item
  return (
    <li className="pvo-tile pvo-tile-item">
      <button type="button" className="pv-included" data-try={tryCode(item)} aria-label={t('Примерить') + ': ' + item.name} aria-pressed={selected} onClick={pick}>
        <span className="pv-worn"><ItemShot item={shot} chip={false} /></span>
        <b>{cosmeticSlotName(shot.slot)}</b>
        <small>{t('Пока есть подписка')}</small>
      </button>
      <span className="mk-px-ring" aria-hidden="true" />
    </li>
  )
}

export function memberCard(e: Entry) {
  return { item: e.ref, price: e.price, basePrice: e.cut?.was ?? e.price, discountPct: e.cut?.pct ?? 0, owned: false, leavesAt: '' }
}

const NONE: ItemRef[] = []
/** One loop per visible preview. Inspecting one item pauses the loop without resetting it. `pass` — награды сезона, которые даёт тот же тариф. */
export function useTierLook(included: Entry[], active: boolean, single?: ItemRef, pass: ItemRef[] = NONE) {
  const looks = useMemo(() => {
    const own = included.map((e) => e.ref)
    return tierLooks([...own, ...alongWith(own, pass)])
  }, [included, pass])
  const [index, setIndex] = useState(0)
  useEffect(() => {
    if (!active || single || looks.length < 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('m-lite')) return
    return liveInterval(() => setIndex((n) => (n + 1) % looks.length), 2800)
  }, [active, single, looks])
  useEffect(() => { [...included.map((e) => e.ref), ...pass].forEach((r) => prefetchTry(tryCode(r))) }, [included, pass])
  return useMemo(() => single ? [single] : looks[index % Math.max(1, looks.length)] ?? [], [looks, index, single])
}

type TierProps = {
  tier: Tier
  acts?: TodayActs
  data?: ReturnType<typeof useSubData>
  selected?: boolean
  onSelect?: () => void
  onInspect?: (item: ItemRef | null | undefined) => void
  season?: Rules['season']
  onGift: (tier: Tier) => void
  onBuy: (tier: Tier) => void
  onMore?: (tier: Tier) => void
}

function ShopOffer(props: TierProps) {
  const data = useSubData()
  return <Offer {...props} data={data} />
}

export function TierBanner(props: TierProps) {
  return props.data ? <Offer {...props} data={props.data} /> : <ShopOffer {...props} />
}

function Offer({ tier, acts, onBuy, onGift, onMore, season, data: d, selected, onSelect, onInspect }: TierProps & { data: ReturnType<typeof useSubData> }) {
  const t = useT()
  const own = usePlus((s) => s.tier)
  const included = d.free[tier]
  const shop = d.shop[tier]
  const lavka = useMemo(() => lavkaShowcase(shop), [shop])
  const [inside, setInside] = useState(false)
  const [over, setOver] = useState<string>()
  const [focus, setFocus] = useState<string>()
  const [picked, setPicked] = useState<string>()
  const active = over || focus || picked
  const preview = inside || !!focus || !!picked
  const single = active ? [...included, ...shop].find((e) => tryCode(e.ref) === active)?.ref : undefined
  const look = useTierLook(included, preview && !onInspect, single)
  const tone = TIER_ACCENT[tier].a
  const canShop = own === tier || own === 'DIAMOND'
  const covered = own === 'DIAMOND' && tier === 'PLUS'
  // Что входит, служба ещё не сказала: купить вслепую нельзя.
  const known = !!useOfferTotals(season)
  useMoney()
  const fromTarget = (node: EventTarget | null) => node instanceof Element ? node.closest<HTMLElement>('[data-try]')?.dataset.try : undefined
  const last = useRef(false)
  useLayoutEffect(() => {
    if (onInspect) return
    if (preview) hoverTry(look.map(tryCode), tone)
    else if (last.current) hoverTry(null)
    last.current = preview
  }, [preview, look, tone, onInspect])
  const notify = useRef(onInspect)
  notify.current = onInspect
  useLayoutEffect(() => {
    if (preview) notify.current?.(single)
    else if (notify.current) notify.current(null)
  }, [preview, single])
  useLayoutEffect(() => () => { if (last.current) hoverTry(null) }, [])
  useEffect(() => { if (single) prefetchTry(tryCode(single)) }, [single])
  const leave = () => { setInside(false); setOver(undefined); setPicked(undefined); setFocus(undefined) }
  return (
    <section className={'pv pv-offer' + (tier === 'DIAMOND' ? ' is-diamond' : '')} data-kind="plus_offer" data-id={tier.toLowerCase()} data-tier={tier} data-selected={selected}
      aria-label={tier} onPointerEnter={(e) => { if (e.pointerType === 'mouse') setInside(true) }}
      onPointerOver={(e) => { if (e.pointerType === 'mouse') setOver(fromTarget(e.target)) }}
      onPointerLeave={(e) => { if (e.pointerType === 'mouse') leave() }} onPointerCancel={leave}
      onFocus={(e) => { if (e.target.matches(':focus-visible')) setFocus(fromTarget(e.target)) }} onBlur={() => setFocus(undefined)}>
      <span className="mk-px-ring" aria-hidden="true" />
      <div className="pv-lead">
        {onSelect ? (
          <button type="button" className="pvo-select" onClick={onSelect} aria-pressed={selected} data-track={'plus_page_pick_' + tier.toLowerCase()}><TierHead tier={tier} /></button>
        ) : <TierHead tier={tier} />}
        <strong>{tier === 'PLUS' ? t('Награды каждый день') : t('Все награды сразу')}</strong>
      </div>
      <TierTiles tier={tier} season={season} onMore={onMore && (() => onMore(tier))}>
        {!d.ready && !d.failed && <><WaitTile /><WaitTile /></>}
        {included.map(({ ref }) => <IncludedItem key={ref.code} item={ref} selected={active === tryCode(ref)} pick={() => {
          onSelect?.()
          setPicked((prev) => prev === tryCode(ref) ? undefined : tryCode(ref))
        }} />)}
      </TierTiles>
      {d.failed && <button className="pv-details" onClick={d.retry}>{t('Повторить')}</button>}
      {!!shop.length && <div className="pv-samples">
        <h3>{t(tier === 'PLUS' ? 'Лавка PLUS' : 'Лавка DIAMOND')}</h3>
        <div className="pv-lavka" role="list">
          {lavka.map((e, i) => {
            const buy = canShop && !!acts && payablePrice(e.price)
            const go = () => {
              if (acts?.busy) return
              if (buy) return acts!.onBuy(memberCard(e), 'wardrobe')
              onSelect?.()
              setPicked((prev) => prev === tryCode(e.ref) ? undefined : tryCode(e.ref))
            }
            return (
              <ShopItemCard key={tryCode(e.ref)} item={e.ref} name={e.ref.name} rarity={e.ref.rarity} index={i}
                selected={active === tryCode(e.ref)} pressed={!buy ? active === tryCode(e.ref) : undefined} kind="lavka" dataId={e.ref.code}
                extraProps={{ 'data-try': tryCode(e.ref) }}
                act={payablePrice(e.price) ? <CardBtn track="lavka_tile_price" id={e.ref.code} onClick={go}>{canShop ? null : <PxIcon name="lock" size={16} />}<Ruby size={18} />{formatNumber(e.price)}{e.cut ? <s>{formatNumber(e.cut.was)}</s> : null}</CardBtn> : undefined}
                extra={e.cut ? <span className="ts-off"><OffBadge pct={e.cut.pct} /></span> : undefined}
                onPick={go} />
            )
          })}
        </div>
      </div>}
      <div className="pv-order">
        {covered ? null : <PlusPrice tier={tier} />}
        <PlusMainBtn tier={tier} label={own === tier ? t('Продлить') : covered ? t('Входит в Diamond') : t('Купить {tier}', { tier })}
          track={(onSelect ? 'plus_page_buy_' : 'plus_banner_') + tier.toLowerCase()} disabled={covered || !known} onClick={() => onBuy(tier)} />
        <button type="button" className="pv-details pvo-gift" aria-label={t('Подарить другу')} title={t('Подарить другу')} data-track={'plus_gift_' + tier.toLowerCase()} onClick={() => onGift(tier)}>
          <PxIcon name="gift" size={22} /><span>{t('Подарить другу')}</span>
          <span className="mk-px-ring" aria-hidden="true" />
        </button>
      </div>
    </section>
  )
}
