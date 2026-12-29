import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../Icon'
import { hasMillidaAccount } from '../../lib/api'
import { FRAGMENTS_CHANGED, type Reward } from '../../lib/rubies'
import { refreshMoney } from '../../lib/useMoney'
import { playUiSound } from '../../lib/uiSound'
import { useDaily } from '../../state/daily'
import { usePlus } from '../../state/plus'
import { lookSlotOf, useShopLook } from '../../state/shopLook'
import { motionLevel } from '../../motion/level'
import { bonusRewards, prizeName } from '../daily/bonusReward'
import { PrizeArt, prizeCount } from '../daily/PrizeArt'
import { seasonal } from '../daily/track'
import { SHARDS_CHANGED } from '../feedbackStatus'
import { intlTag, useT } from '../../i18n'
import { Ruby } from '../Ruby'
import { trackImpression } from '../../lib/uiTrack'
import { bonusNext, tomorrowPrize, type BonusNext } from './bonusNext'
import { ItemCardArt } from './ItemCardArt'
import { OffBadge } from './OffBadge'
import { dayOffers, type Offer } from './shelfPicks'
import type { Shop } from './ShopKit'
import '../../styles/pixel/bonus-strip.css'

const FLY_MS = 620
/** Столько герой красуется в самом призе, потом примеряет вещь со скидкой. */
const PRIZE_MS = 1800
/** Больше картинок в полёте не видно, а холсты лишние. */
const FLY_MOST = 4

type Shot = { copy: HTMLElement; box: DOMRect; chest: boolean }

/** Снимаем картинки до ответа службы: с ним полоса уже пустеет. */
const shots = (from: HTMLElement, rewards: Reward[]): Shot[] =>
  [...from.querySelectorAll<HTMLElement>('[data-prize]')].map((el, i) => ({ copy: el.cloneNode(true) as HTMLElement, box: el.getBoundingClientRect(), chest: rewards[i]?.kind === 'CHEST' }))

/** Картинка приза летит к герою, сундук — в ряд сундуков под полосой. */
function fly(list: Shot[]) {
  if (motionLevel() === 'off') return
  const hero = document.querySelector('#s-rubies .v8-shop-fig')
  const row = document.querySelector('#s-rubies .cs2-grid')
  list.forEach(({ copy, box: a, chest }, i) => {
    const to = (chest ? row : hero) ?? hero
    if (!to) return
    const b = to.getBoundingClientRect()
    copy.className = 'bstrip-fly'
    Object.assign(copy.style, { left: a.left + 'px', top: a.top + 'px', width: a.width + 'px', height: a.height + 'px' })
    document.body.append(copy)
    const x = b.left + b.width / 2 - a.left - a.width / 2
    const y = b.top + b.height * 0.45 - a.top - a.height / 2
    copy
      .animate(
        [
          { transform: 'none', opacity: 1 },
          { transform: `translate(${x * 0.45}px, ${y * 0.35 - 60}px) scale(1.7)`, opacity: 1, offset: 0.45 },
          { transform: `translate(${x}px, ${y}px) scale(.9)`, opacity: 0.2 },
        ],
        { duration: FLY_MS, delay: i * 90, easing: 'cubic-bezier(.4, 0, .5, 1)', fill: 'both' },
      )
      .finished.catch(() => undefined)
      .then(() => copy.remove())
  })
}

/**
 * Бонус дня — первой строкой магазина, над сундуками: приз, его имя и «Забрать» (владелец 26.12.2026: окно пропуска само
 * не открывается нигде). Забрал — приз улетел к герою, а строка до ухода из магазина держит вещь со скидкой: герой её
 * примеряет, рядом «Тебе хватает» или сколько не хватает, и приз завтрашнего дня.
 */
export function BonusStrip({ on, s }: { on: boolean; s: Shop }) {
  const t = useT()
  const status = useDaily((s) => s.status)
  const busy = useDaily((s) => s.busy)
  const plus = usePlus((s) => s.active)
  const box = useRef<HTMLElement>(null)
  // Пока служба отвечает и строка уходит, на ней то, что забрали.
  const [held, setHeld] = useState<Reward[] | null>(null)
  const [gone, setGone] = useState(false)
  useEffect(() => {
    if (on) void useDaily.getState().load()
  }, [on])
  const [next, setNext] = useState<BonusNext | null>(null)
  useEffect(() => {
    if (!gone) return
    const timer = window.setTimeout(() => {
      setGone(false)
      setHeld(null)
    }, 320)
    return () => window.clearTimeout(timer)
  }, [gone])
  useEffect(() => {
    if (!on) setNext(null)
  }, [on])
  const now = useMemo(() => bonusRewards(status, !!status?.plus || plus), [status, plus])
  const list = held ?? now
  const best = list[0]
  // Купил — предложение ушло вместе со строкой.
  const offer = next && s.day ? (dayOffers(s.day).find(([c]) => c.item.code === next.card.item.code) ?? null) : null
  if (!best && offer) return <NextRow offer={offer} balance={s.balance} busy={s.todayActs.busy === offer[0].item.code} tomorrow={tomorrowPrize(status, !!status?.plus || plus)} onBuy={() => s.todayActs.onBuy(offer[0], offer[1])} />
  if (!best || !hasMillidaAccount()) return null
  const rest = list.slice(1, FLY_MOST)

  const take = async () => {
    const daily = useDaily.getState()
    if (daily.busy || !box.current) return
    const pics = shots(box.current, [best, ...rest])
    setHeld(now)
    await daily.claim(seasonal(daily.status) ? 'all' : undefined)
    // Отказ службы уже показан тостом: полоса остаётся, нажать можно ещё раз.
    if (!useDaily.getState().reveal) return setHeld(null)
    useDaily.getState().clearReveal()
    fly(pics)
    setGone(true)
    playUiSound('success')
    void refreshMoney()
    if (now.some((r) => r.kind === 'SHARDS')) window.dispatchEvent(new Event(SHARDS_CHANGED))
    if (now.some((r) => r.kind === 'FRAGMENTS')) window.dispatchEvent(new Event(FRAGMENTS_CHANGED))
    // Полученную вещь герой тут же надевает в примерочной.
    const item = best.kind === 'ITEM' ? best.item : undefined
    const slot = item?.code && item.preview ? lookSlotOf(item.slot ?? '', item.name) : null
    const then = s.day ? bonusNext(dayOffers(s.day), s.balance + now.reduce((n, r) => n + (r.kind === 'RUBIES' ? r.amount : 0), 0)) : null
    setNext(then)
    const wearAt = (motionLevel() === 'off' ? 0 : FLY_MS) + (item && slot ? PRIZE_MS : 0)
    const to = then && lookSlotOf(then.card.item.slot, then.card.item.name)
    if (then && to) window.setTimeout(() => useShopLook.getState().put({ slot: to, item: then.card.item, price: then.card.price, was: then.card.basePrice, offer: true, owned: false }), wearAt)
    if (item?.code && slot) window.setTimeout(() => useShopLook.getState().put({ slot, item: { code: item.code!, name: item.name, slot: item.slot ?? '', rarity: item.rarity ?? 'EPIC', preview: item.preview }, price: 0, offer: false, owned: true }), motionLevel() === 'off' ? 0 : FLY_MS)
  }

  return (
    <section ref={box} className={'bstrip' + (gone ? ' is-gone' : '')} data-section="bonus">
      <span className="bstrip-art" data-prize="">
        <PrizeArt reward={best} size={58} />
      </span>
      <span className="bstrip-t">
        <small>{t('Сегодня')}</small>
        <span className="bstrip-line">
          <b>{prizeName(best)}</b>
          {rest.map((r, i) => (
            <span key={i} className="bstrip-plus" title={prizeName(r)}>
              <span data-prize="">
                <PrizeArt reward={r} size={24} />
              </span>
              <small>{prizeCount(r)}</small>
            </span>
          ))}
        </span>
      </span>
      <button type="button" className="btn md primary bstrip-go" disabled={!!busy || gone} data-track="shop_bonus_claim" onClick={() => void take()}>
        <Icon id="i-gift" />
        {t('Забрать')}
      </button>
      <span className="mk-px-ring" aria-hidden="true" />
    </section>
  )
}

/** Строка после «Забрать»: вещь, которую герой примеряет, хватает ли на неё и что дадут завтра. */
function NextRow({ offer: [card], balance, busy, tomorrow, onBuy }: { offer: Offer; balance: number; busy: boolean; tomorrow: Reward | null; onBuy: () => void }) {
  const t = useT()
  const short = Math.max(0, card.price - balance)
  useEffect(() => trackImpression('bonus_next', [card.item.code]), [card.item.code])
  return (
    <section className={'bstrip is-next' + (short ? ' is-short' : '')} data-section="bonus_next">
      <span className="bstrip-art">
        <ItemCardArt item={card.item} />
      </span>
      <span className="bstrip-t">
        <small>{short ? t('не хватает {n}', { n: short.toLocaleString(intlTag()) }) : t('Тебе хватает')}</small>
        <b>{card.item.name}</b>
      </span>
      <OffBadge pct={card.discountPct} />
      {tomorrow ? (
        <span className="bstrip-more bstrip-tom">
          <span title={prizeName(tomorrow)}>
            <small>{t('Завтра')}</small>
            <span>
              <PrizeArt reward={tomorrow} size={36} />
            </span>
          </span>
        </span>
      ) : null}
      <button type="button" className="btn md primary bstrip-go" disabled={busy} data-track={short ? 'bonus_next_topup' : 'bonus_next_buy'} data-kind="item" data-id={card.item.code} onClick={onBuy}>
        {short ? t('Докупить') : t('Купить')}
        <Ruby size={16} />
        {(short || card.price).toLocaleString(intlTag())}
      </button>
      <span className="mk-px-ring" aria-hidden="true" />
    </section>
  )
}
