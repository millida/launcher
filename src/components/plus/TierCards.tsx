import { useMemo } from 'react'
import { Ruby } from '../Ruby'
import { PxIcon } from '../PxIcon'
import { MillidaLogo } from '../MillidaLogo'
import { CardBtn, ShopItemCard } from '../shop/ShopItemCard'
import { OffBadge } from '../shop/OffBadge'
import { hoverTryProps, tryCode } from '../../lib/shopTry'
import { openShopAt } from '../../lib/openShopAt'
import { payablePrice, type Rules } from '../../lib/rubies'
import { useMoney } from '../../lib/useMoney'
import { dailyReady, useDaily } from '../../state/daily'
import { usePlus } from '../../state/plus'
import { showPlus } from '../../state/plusFlow'
import { formatNumber, intlTag, useT } from '../../i18n'
import type { TodayActs } from '../shop/Today'
import { TIER_ACCENT, type Tier } from './PlusV4'
import { useSubData, type Entry } from './SubShop'
import { memberCard } from './TierBanner'
import { TierOffers } from './TierOffers'
import { usePlusOffer } from '../../lib/plusOffer'
import { lavkaShowcase } from './tierItems'
import '../../styles/pixel/plus-v4.css'
import '../../styles/pixel/tier-cards.css'

/**
 * Подписка в магазине: те же две карточки, что на странице «Millida PLUS» (TierOffers). Навёл или нажал вещь — герой магазина
 * её примерил, «Купить» открывает окно срока. Уже есть подписка — строка.
 */
export function TierShelf({ brief, season, until, onBuy, onGift }: { /** Лента магазина: четыре главные плитки и «Ещё», остальное — на странице тарифов. */ brief?: boolean; season?: Rules['season']; until?: string | null; onBuy: (tier: Tier) => void; onGift: (tier: Tier) => void }) {
  useMoney()
  const own = usePlus((s) => s.tier)
  const data = useSubData()
  if (own) return <OwnRow tier={own} until={until} onBuy={onBuy} />
  return <TierOffers data={{ ...data, shop: NO_LAVKA }} season={season} onGift={onGift} onMore={brief ? showPlus : undefined} />
}

/** Лавка стоит под карточками своим рядом (TierLavka): внутри карточек она повторялась бы. */
const NO_LAVKA = { PLUS: [], DIAMOND: [] }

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
