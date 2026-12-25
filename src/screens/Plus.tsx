import { useEffect, useLayoutEffect, useMemo, useState, type CSSProperties } from 'react'
import { useT } from '../i18n'
import { usePlus } from '../state/plus'
import { backFromPlus, showPlus, usePlusFlow } from '../state/plusFlow'
import { useTopBar } from '../state/topbar'
import { useDaily } from '../state/daily'
import { useOfferTotals } from '../components/daily/passTotals'
import { paidTrackGrants } from '../components/daily/plusPass'
import { TierMark } from '../components/TierMark'
import { getAccount } from '../state/accounts'
import { hasMillidaAccount } from '../lib/api'
import { showLogin } from '../lib/session'
import { tryCode } from '../lib/shopTry'
import { loadRules, type ItemRef, type Rules } from '../lib/rubies'
import { openProductGift } from '../components/shop/giftPick'
import { GiftPickerHost } from '../components/shop/giftPickerHost'
import { BuySheetHost } from '../components/shop/BuySheet'
import { ShopStage } from '../components/shop/ShopStage'
import { PLUS_FILL } from '../lib/shopFrame'
import { LoadFail } from '../components/loadfail/LoadFail'
import { useSubData } from '../components/plus/SubShop'
import { TierBanner, useTierLook } from '../components/plus/TierBanner'
import { TIER_ACCENT, type Tier } from '../components/plus/PlusV4'
import { TermStep } from '../components/plus/TermStep'
import '../styles/pixel/shop2.css'
import '../styles/pixel/plus-v4.css'
import '../styles/pixel/plus-offer.css'

function Compare({ tier }: { tier: Tier }) {
  const t = useT()
  const data = useSubData()
  const [season, setSeason] = useState<Rules['season']>()
  const [ask, setAsk] = useState({ n: 0, failed: false })
  const totals = useOfferTotals(season)
  const known = !!totals
  const [inspect, setInspect] = useState<{ tier: Tier; item?: ItemRef } | null>(null)
  const active = inspect?.tier ?? tier
  const pass = useMemo<ItemRef[]>(
    () => (totals ? paidTrackGrants(totals, active).items : []).map(({ code, name, slot, rarity, preview, variant }) => ({ code, name, slot: slot ?? '', rarity: rarity ?? 'COMMON', preview, ...(variant ? { variant } : {}) })),
    [totals, active],
  )
  const items = useTierLook(data.free[active], true, inspect?.item, pass)
  useEffect(() => {
    let live = true
    void loadRules().then((r) => { if (live) setSeason(r.season) }).catch(() => { if (live) setAsk((a) => ({ ...a, failed: true })) })
    void usePlus.getState().load()
    if (hasMillidaAccount()) void useDaily.getState().load()
    return () => { live = false }
  }, [ask.n])
  const gift = (tier: Tier) => {
    if (!hasMillidaAccount()) return showLogin()
    openProductGift(tier === 'DIAMOND' ? t('PLUS Diamond на месяц') : t('PLUS на месяц'), { kind: 'PLUS', product: tier })
  }
  // Нет сети: как на остальных экранах — заглушки, «Нет сети» и «Повторить».
  const retry = () => {
    data.retry()
    setAsk((a) => ({ n: a.n + 1, failed: false }))
  }
  if (data.failed || (ask.failed && !known)) return <LoadFail shape="page" retryKey="plus" track="plus_retry" onRetry={retry} />
  return (
    <div className="pvo-compare" data-step="compare" data-selected={tier}>
      <div className="pvo-plans">
        <div className="pvo-tiers">
          {(['PLUS', 'DIAMOND'] as const).map((id) => (
            <TierBanner key={id} tier={id} data={data} selected={tier === id} season={season} onGift={gift}
              onSelect={() => showPlus(id)} onBuy={(plan) => showPlus(plan, 'term')}
              onInspect={(item) => setInspect(item === null ? null : { tier: id, item })} />
          ))}
        </div>
      </div>
      <aside className="pv-stage pvo-stage" aria-label={t('Примерить') + ': ' + active} data-tier={active} data-look={items.map(tryCode).join(',')} style={{ '--sh-tone': TIER_ACCENT[active].a } as CSSProperties}>
        <ShopStage on items={items} fill={PLUS_FILL} loader />
        <b className="pvo-name">
          <TierMark tier={active} size={24} />
          {getAccount()?.nick ?? 'Millida'}
        </b>
        <span className="mk-px-ring" aria-hidden="true" />
      </aside>
    </div>
  )
}

export function Plus({ on }: { on: boolean }) {
  const tier = usePlusFlow((s) => s.tier)
  const step = usePlusFlow((s) => s.step)
  const setBack = useTopBar((s) => s.setBack)
  useLayoutEffect(() => {
    if (!on) return
    document.querySelector('.app > .content')?.scrollTo({ top: 0, behavior: 'instant' })
    setBack(backFromPlus)
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('.modal-bg.open,.v8-ov,[role=dialog]')) return
      e.preventDefault()
      e.stopPropagation()
      backFromPlus()
    }
    document.addEventListener('keydown', esc, true)
    return () => { setBack(null); document.removeEventListener('keydown', esc, true) }
  }, [on, step, setBack])
  return (
    <section className={'screen pv-page' + (on ? ' on' : '') + (tier === 'DIAMOND' ? ' is-diamond' : '')} id="s-plus" data-step={step} data-tier={tier}>
      {step === 'compare' ? <Compare tier={tier} /> : <TermStep key={tier + step} tier={tier} wallet={step === 'wallet'} />}
      {on && <><GiftPickerHost /><BuySheetHost /></>}
    </section>
  )
}
