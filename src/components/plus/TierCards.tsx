import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Shard } from '../shop/parts'
import { Ruby } from '../Ruby'
import { PxIcon } from '../PxIcon'
import { MillidaLogo } from '../MillidaLogo'
import { ChestArt } from '../daily/ChestArt'
import { useOfferTotals } from '../daily/passTotals'
import { chestCount, diamondRowOf } from '../daily/plusPass'
import { SetShot } from '../shop/ShopStage'
import { ItemCardArt } from '../shop/ItemCardArt'
import { CardBtn, ShopItemCard } from '../shop/ShopItemCard'
import { OffBadge } from '../shop/OffBadge'
import { hoverTry, hoverTryProps, tryCode } from '../../lib/shopTry'
import { liveInterval } from '../../lib/liveInterval'
import { openShopAt } from '../../lib/openShopAt'
import { payablePrice, tierPct, type ItemRef, type Rules, type SeasonRow, type ShopPack } from '../../lib/rubies'
import { oncePrice, plusQuote, useMoney } from '../../lib/useMoney'
import { formatMoney } from '../../lib/money'
import { dailyReady, useDaily } from '../../state/daily'
import { usePlus } from '../../state/plus'
import { showPlus } from '../../state/plusFlow'
import { formatNumber, intlTag, useT } from '../../i18n'
import { plural } from '../../lib/format'
import type { TodayActs } from '../shop/Today'
import { TIER_ACCENT, type Tier } from './PlusV4'
import { useSubData, type Entry } from './SubShop'
import { memberCard } from './TierBanner'
import { perWeek } from '../../lib/plusWorth'
import { usePlusOffer } from '../../lib/plusOffer'
import { PlusPrice } from './PlusPrice'
import { lavkaShowcase, tierLooks } from './tierItems'
import '../../styles/pixel/plus-v4.css'
import '../../styles/pixel/tier-cards.css'

const TIERS = ['PLUS', 'DIAMOND'] as const

/** Две строки: жирно — что получаешь, мелко — что это даёт (владелец 24.12.2026: «надо больше объяснять»). */
function Perk({ art, title, hint, lead }: { art: ReactNode; title: string; hint?: string | null; lead?: boolean }) {
  return (
    <li className={lead ? 'is-lead' : undefined}>
      <span aria-hidden="true">{art}</span>
      <p>
        <b>{title}</b>
        {hint ? <small>{hint}</small> : null}
      </p>
    </li>
  )
}

/** Сторона скина, которую служба принимает с подпиской (TEXTURE_MAX_SIDE), пиксели. */
const HD_SIDE = 1024
const LOOK_MS = 3200
const NO_ROW: SeasonRow = { rubies: 0, chests: {} }

/** Герой в вещах подписки целиком. Вещи на одно место (щенок и сомбреро) сменяют друг друга; вещь под мышью — на нём сразу. */
function Hero({ looks, pinned }: { looks: ItemRef[][]; pinned?: string }) {
  const [at, setAt] = useState(0)
  const many = looks.length > 1
  useEffect(() => {
    if (!many || pinned || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    return liveInterval(() => setAt((n) => n + 1), LOOK_MS)
  }, [many, pinned])
  const held = pinned ? looks.findIndex((l) => l.some((it) => it.code === pinned)) : -1
  const on = held >= 0 ? held : at % looks.length
  return looks.map((look, n) => (
    <span key={look[0]!.code} className={'tc-look' + (n === on ? ' on' : '')}>
      <SetShot items={look} focus={look.some((it) => it.slot === 'WINGS') ? 'winged' : 'brim'} />
    </span>
  ))
}

const Sale = () => (
  <svg viewBox="0 0 24 24" width={22} height={22} fill="var(--a)" aria-hidden="true">
    <path d="M3 3h8l10 10-8 8L3 11V3zm4.5 3.5a1.5 1.5 0 100 3 1.5 1.5 0 000-3z" />
  </svg>
)

const Glyph = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" width={22} height={22} fill="var(--a)" aria-hidden="true">
    <path d={d} />
  </svg>
)
/** Remix Icon: t-shirt-2-fill, flashlight-fill. */
const SKIN = 'M20.998 3C21.5503 3 21.998 3.44772 21.998 4V11C21.998 11.5523 21.5503 12 20.998 12H18.997L18.998 20C18.998 20.5523 18.5503 21 17.998 21H5.99805C5.44576 21 4.99805 20.5523 4.99805 20L4.99705 11.999L2.99805 12C2.44576 12 1.99805 11.5523 1.99805 11V4C1.99805 3.44772 2.44576 3 2.99805 3H8.99805C8.99805 4.65685 10.3412 6 11.998 6C13.6549 6 14.998 4.65685 14.998 3H20.998Z'
const BOLT = 'M13 10H20L11 23V14H4L13 1V10Z'

/** Одна карточка: герой целиком, что получаешь и зачем, вещи на время подписки с названиями и цена. */
function TierCard({ tier, season, packs, data, onBuy }: { tier: Tier; season?: Rules['season']; packs?: readonly ShopPack[]; data: ReturnType<typeof useSubData>; onBuy: (tier: Tier) => void }) {
  const t = useT()
  const [over, setOver] = useState<string>()
  // Служба ещё не ответила — чисел на карточке нет: табличные обещали бы больше, чем сезон даёт.
  const totals = useOfferTotals(season)
  const plus = totals?.plus ?? NO_ROW
  const days = totals?.days ?? 0
  const items = data.free[tier].map((e) => e.ref)
  const looks = useMemo(() => tierLooks(data.free[tier].map((e) => e.ref)), [data.free, tier])
  const tone = TIER_ACCENT[tier].a
  const wear = looks[0]?.map(tryCode) ?? []
  const chests = chestCount(plus)
  const chest = plus.chests.LEGEND ? 'LEGEND' : plus.chests.EPIC ? 'EPIC' : plus.chests.RARE ? 'RARE' : 'COMMON'
  // Рубины DIAMOND — из службы и только если их больше, чем в PLUS.
  const dia = diamondRowOf(season)
  const more = dia && plus.rubies && dia.rubies > plus.rubies ? dia.rubies : 0
  // Эффект и эмоция на значке — фигурка игрока в несколько точек: берём вещь, которую узнать можно.
  const shop = data.shop[tier]
  const lavka = shop.find((e) => e.ref.slot !== 'EFFECT' && e.ref.slot !== 'EMOTE') ?? shop[0]
  const own = new Set(shop.map((e) => e.ref.code.split('~')[0])).size
  const quote = plusQuote(tier)
  const base = plusQuote('PLUS')
  const mine = usePlusOffer(tier).year
  const plain = usePlusOffer('PLUS').year
  // Доплата к PLUS — в тех же деньгах, что цена карточки: месяц при оплате за год, а без года обычный месяц.
  const extra = tier !== 'DIAMOND' ? null
    : mine && plain ? formatMoney(mine.deal.perMonth - plain.deal.perMonth, 'RUB')
    : quote && base && quote.displayCurrency === base.displayCurrency && quote.priceMinor > base.priceMinor ? formatMoney(quote.priceMinor - base.priceMinor, quote.displayCurrency) : null
  const open = () => showPlus(tier)
  const month = (n: number) => t('{n} рубинов в месяц', { n: formatNumber(n) })
  const count = (n: number) => formatNumber(n) + ' ' + plural(n, t('вещь'), t('вещи'), t('вещей'))
  const once = plus.rubies ? oncePrice(plus.rubies, packs) : null
  const sale = <Perk key="sale" art={<Sale />} title={'−' + tierPct(tier) + '% ' + t('на вещи и наборы')} hint={tier === 'PLUS' ? t('поверх скидок дня') : t('у PLUS {n}', { n: '−' + tierPct('PLUS') + '%' })} />
  const store = lavka ? <Perk key="lavka" art={<span className="tc-item"><ItemCardArt item={lavka.ref} /></span>} title={t(tier === 'PLUS' ? 'Лавка PLUS' : 'Лавка DIAMOND')} hint={tier === 'PLUS' ? t('{n} только для подписки', { n: count(own) }) : t('{n} и вся лавка PLUS', { n: count(own) })} /> : null
  return (
    <div className={'tc' + (tier === 'DIAMOND' ? ' is-diamond' : '')} style={{ ['--a' as string]: tone }} data-kind="plus_offer" data-id={tier.toLowerCase()}
      {...(wear.length ? hoverTryProps(wear, tone) : null)} onClick={open}>
      <div className="tc-in">
        <span className="tc-art">{looks.length ? <Hero looks={looks} pinned={over} /> : data.failed ? null : <span className="skel" />}</span>
        <div className="tc-body">
          <div className="tc-head">
            <button type="button" className="tc-name" data-track={'plus_card_' + tier.toLowerCase()} onClick={(e) => (e.stopPropagation(), open())}>
              <MillidaLogo tone={tier === 'DIAMOND' ? 'diamond' : 'plus'} size={28} />
              <b>{tier}</b>
            </button>
            {extra ? <span className="tc-extra">{t('+{price} к PLUS', { price: extra })}</span> : null}
          </div>
          <ul className="tc-perks">
            {tier === 'PLUS' ? (
              <>
                {plus.rubies ? <Perk lead art={<Ruby size={26} />} title={t('До {n} рубинов в месяц', { n: formatNumber(plus.rubies) })} hint={once ? t('за вход каждый день, в магазине это {price}', { price: once }) : t('за вход каждый день')} /> : null}
                {plus.shards ? <Perk art={<Shard size={22} />} title={formatNumber(plus.shards) + ' ' + plural(plus.shards, t('осколок'), t('осколка'), t('осколков'))} hint={t('на вещи, которых нет за рубины')} /> : null}
                {chests ? <Perk art={<ChestArt ready={false} tier={chest} size={24} />} title={formatNumber(chests) + ' ' + plural(chests, t('сундук'), t('сундука'), t('сундуков'))} hint={t('около {n} в неделю', { n: perWeek(chests, days) })} /> : null}
                {sale}
                <Perk art={<Glyph d={SKIN} />} title={t('HD-скин до {n}', { n: HD_SIDE })} hint={t('чётче обычного, видят все с Millida')} />
                {store}
              </>
            ) : (
              <>
                {more ? <Perk lead art={<Ruby size={26} />} title={month(more)} hint={t('у PLUS {n}', { n: formatNumber(plus.rubies) })} /> : null}
                <Perk lead={!more} art={<Glyph d={BOLT} />} title={t('Все награды сразу')} hint={t('весь месяц наград в первый день')} />
                {sale}
                {store}
                <Perk art={<MillidaLogo tone="plus" size={22} />} title={t('Всё из PLUS')} hint={t('рубины, осколки, сундуки, HD-скин')} />
              </>
            )}
          </ul>
          {items.length ? (
            <div className="tc-own-items">
              <small>{t('Пока есть подписка')}</small>
              {items.map((it) => (
                <button key={it.code} type="button" className="tc-mini" data-notip aria-label={t('Примерить') + ': ' + it.name} data-track="plus_card_try" data-id={it.code}
                  onPointerEnter={(e) => { if (e.pointerType !== 'mouse') return; setOver(it.code); hoverTry([tryCode(it)], tone) }}
                  onPointerLeave={(e) => { if (e.pointerType !== 'mouse') return; setOver(undefined); hoverTry(wear, tone) }}
                  onClick={(e) => { e.stopPropagation(); setOver(it.code); hoverTry([tryCode(it)], tone) }}>
                  <span className="tc-mini-art"><ItemCardArt item={it} /></span>
                  <b>{it.name}</b>
                  <span className="mk-px-ring" aria-hidden="true" />
                </button>
              ))}
            </div>
          ) : null}
          <PlusPrice tier={tier} />
          <button type="button" className={'pv-main is-' + tier.toLowerCase()} data-track={'plus_banner_' + tier.toLowerCase()} onClick={(e) => (e.stopPropagation(), onBuy(tier))}>
            <b>{t('Купить {tier}', { tier })}</b>
          </button>
          <p className="tc-note">{quote && quote.displayCurrency !== 'RUB' ? t('Сама не продлевается. Рубины и выигранные вещи остаются') : t('Отмена в любой день. Рубины и выигранные вещи остаются')}</p>
        </div>
      </div>
      <span className="mk-px-ring" aria-hidden="true" />
    </div>
  )
}

/**
 * Подписка в магазине (владелец 24.12.2026: «должны больше места занимать и больше раскрывать»): две карточки в ряд, ниже
 * полного экрана сравнения — он открывается нажатием. Уже есть подписка — строка.
 */
export function TierCards({ season, packs, until, onBuy }: { season?: Rules['season']; packs?: readonly ShopPack[]; until?: string | null; onBuy: (tier: Tier) => void }) {
  useMoney()
  const own = usePlus((s) => s.tier)
  const data = useSubData()
  if (own) return <OwnRow tier={own} until={until} onBuy={onBuy} />
  return (
    <div className="tc-row">
      {TIERS.map((tier) => (
        <TierCard key={tier} tier={tier} season={season} packs={packs} data={data} onBuy={onBuy} />
      ))}
    </div>
  )
}

/** Подписка есть: одна строка — до какого числа и награда сегодня; у PLUS рядом переход на DIAMOND. */
function OwnRow({ tier, until, onBuy }: { tier: Tier; until?: string | null; onBuy: (tier: Tier) => void }) {
  const t = useT()
  const next = usePlusOffer('DIAMOND')
  const upgrade = tier !== 'PLUS' ? null : next.year ? next.year.month + t('/мес') : next.month
  const status = useDaily((s) => s.status)
  const ready = useMemo(() => dailyReady(status), [status])
  const date = until ? new Date(until).toLocaleDateString(intlTag(), { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' }) : ''
  return (
    <div className={'tc tc-own' + (tier === 'DIAMOND' ? ' is-diamond' : '')} style={{ ['--a' as string]: TIER_ACCENT[tier].a }} data-kind="plus_own">
      <button type="button" className="tc-name" data-track="plus_card_own" onClick={() => showPlus(tier)}>
        <MillidaLogo tone={tier === 'DIAMOND' ? 'diamond' : 'plus'} size={26} />
        <b>{tier}</b>
        {date ? <span>{t('до {date}', { date })}</span> : null}
      </button>
      {ready ? (
        <button type="button" className="btn md primary wear-on" data-track="plus_card_claim" onClick={() => openShopAt('shop-pass')}>
          {t('Забрать')}
        </button>
      ) : null}
      {upgrade ? (
        <button type="button" className="pv-main is-diamond" data-track="plus_card_upgrade" onClick={() => onBuy('DIAMOND')}>
          <b>DIAMOND · {upgrade}</b>
        </button>
      ) : null}
      <span className="mk-px-ring" aria-hidden="true" />
    </div>
  )
}

/** Лавка подписки: один ряд обычных карточек; без подписки — под замком. Вещи DIAMOND — только у него, остальным их показывает экран сравнения. */
export function TierLavka({ acts }: { acts: TodayActs }) {
  const t = useT()
  const own = usePlus((s) => s.tier)
  const data = useSubData()
  const list = useMemo(() => {
    const of = (tier: Tier) => data.shop[tier].map((e) => ({ ...e, tier }))
    return lavkaShowcase<Entry & { tier: Tier }>(own === 'DIAMOND' ? [...of('PLUS'), ...of('DIAMOND')] : of('PLUS'), 6)
  }, [data.shop, own])
  if (!list.length) return null
  return (
    <div className="pv-lavka tc-lavka" role="list">
      {list.map((e, i) => {
        const open = own === 'DIAMOND' || own === e.tier
        const go = () => (open && payablePrice(e.price) ? acts.onBuy(memberCard(e), 'wardrobe') : showPlus(e.tier))
        return (
          <ShopItemCard key={tryCode(e.ref)} item={e.ref} name={e.ref.name} rarity={e.ref.rarity} index={i} kind="lavka" dataId={e.ref.code}
            onEnter={(pt) => pt === 'mouse' && hoverTryProps(tryCode(e.ref)).onPointerEnter({ pointerType: pt })}
            onLeave={(pt) => pt === 'mouse' && hoverTryProps(tryCode(e.ref)).onPointerLeave({ pointerType: pt })}
            act={
              <CardBtn track="lavka_tile_price" id={e.ref.code} onClick={go}>
                {open ? <Ruby size={18} /> : <PxIcon name="lock" size={16} />}
                {payablePrice(e.price) ? formatNumber(e.price) : t('Открыть')}
                {e.cut ? <s>{formatNumber(e.cut.was)}</s> : null}
              </CardBtn>
            }
            extra={e.cut ? <span className="ts-off"><OffBadge pct={e.cut.pct} /></span> : undefined}
            onPick={go} />
        )
      })}
    </div>
  )
}
