import { useEffect, useRef, useState } from 'react'
import { intlTag, useT } from '../../i18n'
import { hasMillidaAccount } from '../../lib/api'
import { loadPlus, type PlusStatus, type PlusTier } from '../../lib/gameProfile'
import { formatMoney, plusCheckout } from '../../lib/money'
import { beforePayment } from '../../lib/payGate'
import { apiErrorText } from '../../lib/apiError'
import { fetchRenewOffer, renewFromWallet, type PlusRenewOffer } from '../../lib/plusRenew'
import { showLogin } from '../../lib/session'
import { plusQuote, useMoney } from '../../lib/useMoney'
import { useAccounts } from '../../state/accounts'
import { useDaily } from '../../state/daily'
import { selectPeriod, usePlusFlow } from '../../state/plusFlow'
import { showToast } from '../../state/ui'
import { AuthorCodeField } from '../shop/AuthorCodeField'
import { TierHead } from './PlusV4'
import { nextCharge, startPeriod, termOptions, type TermOption } from './termOptions'

/** Wallet renewal is a separate, one-period offer. Never reuse its price for a new plan. */
function walletOption(offer: PlusRenewOffer | null, tier: PlusTier): TermOption[] {
  if (!offer?.canPay || offer.tier !== tier || !Number.isSafeInteger(offer.priceKopecks) || offer.priceKopecks <= 0) return []
  return [{ months: 1, currency: 'RUB', amount: offer.priceKopecks, discount: 0 }]
}

/** Месяц в годовой цене — тем же числом, что на карточке: рубли без копеек (179, а не 179,42), точная сумма стоит строкой ниже. */
const monthOf = (year: number, currency: TermOption['currency']) => (currency === 'RUB' ? Math.floor(year / 1200) * 100 : Math.round(year / 12))

/** Под ценой года — сколько спишут сразу и сколько остаётся; под месяцем — сколько он стоит за год. */
function TermNote({ term, monthly }: { term: TermOption; monthly?: TermOption }) {
  const t = useT()
  if (!monthly || monthly.currency !== term.currency) return null
  const full = monthly.amount * 12
  if (term.months === 1) return <small className="pvt-note">{t('{sum} за год', { sum: formatMoney(full, term.currency) })}</small>
  const save = full - term.amount
  return (
    <small className="pvt-note">
      {t('{sum} за год', { sum: formatMoney(term.amount, term.currency) })}
      {save > 0 ? <b>{t('выгода {sum}', { sum: formatMoney(save, term.currency) })}</b> : null}
    </small>
  )
}

export function TermStep({ tier, wallet, onClose }: { tier: PlusTier; wallet: boolean; onClose: () => void }) {
  const t = useT()
  const account = useAccounts((s) => s.list.find((a) => a.kind === 'millida' || a.kind === 'tg')?.id)
  const selected = usePlusFlow((s) => s.periods[tier])
  const busy = useDaily((s) => s.busy === 'plus')
  const money = useMoney()
  const [attempt, retry] = useState(0)
  const [status, setStatus] = useState<PlusStatus | null>(null)
  const [offer, setOffer] = useState<PlusRenewOffer | null>(null)
  const [loading, setLoading] = useState(true)
  const [paying, setPaying] = useState(false)
  const lock = useRef(false)
  const signedIn = hasMillidaAccount()
  useEffect(() => {
    let live = true
    setLoading(true)
    setStatus(null)
    setOffer(null)
    if (!signedIn) { setLoading(false); return }
    const request = wallet
      ? fetchRenewOffer().then((o) => { if (live) setOffer(o) })
      : loadPlus().then((p) => { if (live) setStatus(p) })
    void request.catch(() => undefined).finally(() => { if (live) setLoading(false) })
    return () => { live = false }
  }, [tier, wallet, attempt, signedIn, account])
  const quote = plusQuote(tier)
  const gateway = plusCheckout(quote, status?.quote) === 'gateway'
  const options = wallet ? walletOption(offer, tier) : termOptions(status, tier, gateway, quote)
  const chosen = options.find((x) => x.months === (selected ?? startPeriod(status))) ?? options[0]
  const monthly = options.find((x) => x.months === 1)
  const disabled = busy || paying
  const submit = async () => {
    if (!chosen || disabled || lock.current || loading || !signedIn || !hasMillidaAccount()) return
    if (account !== useAccounts.getState().list.find((a) => a.kind === 'millida' || a.kind === 'tg')?.id) return
    lock.current = true
    setPaying(true)
    try {
      await beforePayment()
      if (wallet) {
        const latest = walletOption(await fetchRenewOffer(), tier)[0]
        if (!latest || latest.amount !== chosen.amount) { retry((n) => n + 1); return }
        await renewFromWallet()
        showToast(t('PLUS продлён'), 'ok')
        void useDaily.getState().load()
        onClose()
      } else {
        await useDaily.getState().startPlus(tier, chosen.months)
        onClose()
      }
    } catch (e) { showToast(apiErrorText(e, t('Не удалось оформить подписку')), 'error') }
    finally { lock.current = false; setPaying(false) }
  }
  return (
    <div className={'pvt' + (tier === 'DIAMOND' ? ' is-diamond' : '')} data-tier={tier}>
      <span className="mk-px-ring" aria-hidden="true" />
      <div className="pvt-head">
        <TierHead tier={tier} />
      </div>
      {wallet ? <h2>{t('Продлить с баланса')}</h2> : null}
      {!signedIn ? <button className="btn primary md" onClick={() => showLogin()}>{t('Войти')}</button> : loading || (!wallet && !gateway && money.loading && !quote) ? (
        <div className="pvt-options" aria-busy="true"><span className="skel" /><span className="skel" /></div>
      ) : !chosen ? (
        <div className="pvt-retry" role="alert"><b>{t('Не удалось загрузить')}</b><button className="pv-details" type="button" data-track="plus_retry" onClick={() => retry((n) => n + 1)}>{t('Повторить')}</button></div>
      ) : (
        <>
          <div className="pvt-options" role="radiogroup" aria-label={t('Срок')}>
            {options.map((term) => (
              <button type="button" className="pvt-option" key={term.months} data-track={term.months === 1 ? 'plus_term_month' : 'plus_term_year'} role="radio" disabled={disabled} aria-checked={chosen.months === term.months} onClick={() => selectPeriod(tier, term.months)}>
                <span className="mk-px-ring" aria-hidden="true" />
                <span className="pvt-label"><i aria-hidden="true" />{term.months === 1 ? t('Месяц') : t('Год')}
                  {term.discount > 0 && <em>−{term.discount}%</em>}
                </span>
                <strong>
                  {formatMoney(term.months === 12 ? monthOf(term.amount, term.currency) : term.amount, term.currency)}
                  <small>{t('в месяц')}</small>
                </strong>
                <TermNote term={term} monthly={monthly} />
              </button>
            ))}
          </div>
          <AuthorCodeField disabled={disabled} />
          <button type="button" className={'pv-main is-' + tier.toLowerCase()} data-track="plus_confirm_payment" disabled={disabled} aria-busy={disabled} onClick={() => void submit()}>
            {disabled ? <span className="spin" /> : <b>{t(wallet ? 'Продлить за {sum}' : 'Оплатить {sum}', { sum: formatMoney(chosen.amount, chosen.currency) })}</b>}
          </button>
          <p className="pvt-next">
            {wallet || !gateway
              ? t('Сама не продлевается')
              : status?.active
                ? t(chosen.months === 12 ? 'Дальше {sum} раз в год. Отмена в любой день' : 'Дальше {sum} раз в месяц. Отмена в любой день', { sum: formatMoney(chosen.amount, chosen.currency) })
                : t('Следующее списание {date}: {sum}. Отмена в любой день', { date: nextCharge(chosen.months, new Date()).toLocaleDateString(intlTag(), { day: 'numeric', month: 'long', year: 'numeric' }), sum: formatMoney(chosen.amount, chosen.currency) })}
          </p>
        </>
      )}
    </div>
  )
}
