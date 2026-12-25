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
import { backFromPlus, selectPeriod, usePlusFlow } from '../../state/plusFlow'
import { showToast } from '../../state/ui'
import { Icon } from '../Icon'
import { AuthorCodeField } from '../shop/AuthorCodeField'
import { TierHead } from './PlusV4'
import { nextCharge, startPeriod, termOptions, type TermOption } from './termOptions'

/** Wallet renewal is a separate, one-period offer. Never reuse its price for a new plan. */
function walletOption(offer: PlusRenewOffer | null, tier: PlusTier): TermOption[] {
  if (!offer?.canPay || offer.tier !== tier || !Number.isSafeInteger(offer.priceKopecks) || offer.priceKopecks <= 0) return []
  return [{ months: 1, currency: 'RUB', amount: offer.priceKopecks, discount: 0 }]
}

/** Под суммой года — сколько стоили бы двенадцать месяцев и что остаётся; под месяцем — сколько он стоит за год. */
function TermNote({ term, monthly }: { term: TermOption; monthly?: TermOption }) {
  const t = useT()
  if (!monthly || monthly.currency !== term.currency) return null
  const full = monthly.amount * 12
  if (term.months === 1) return <small className="pvt-note">{t('{sum} за год', { sum: formatMoney(full, term.currency) })}</small>
  const save = full - term.amount
  if (save <= 0) return null
  return (
    <small className="pvt-note">
      {t('вместо {sum}', { sum: formatMoney(full, term.currency) })}
      <b>{t('выгода {sum}', { sum: formatMoney(save, term.currency) })}</b>
    </small>
  )
}

export function TermStep({ tier, wallet }: { tier: PlusTier; wallet: boolean }) {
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
        backFromPlus()
      } else {
        await useDaily.getState().startPlus(tier, chosen.months)
      }
    } catch (e) { showToast(apiErrorText(e, t('Не удалось оформить подписку')), 'error') }
    finally { lock.current = false; setPaying(false) }
  }
  return (
    <div className="pvt" data-tier={tier} data-step="term">
      <span className="mk-px-ring" aria-hidden="true" />
      <div className="pvt-head">
        <button type="button" className="pv-details" data-track="plus_back" disabled={disabled} onClick={backFromPlus}><Icon id="i-chev-l" flat />{t('Назад')}</button>
        <TierHead tier={tier} />
      </div>
      <div>
        <h2>{wallet ? t('Продлить с баланса') : t('Выбери срок')}</h2>
        <p className="pvo-rule">{tier === 'DIAMOND' ? t('Награды за все оплаченные дни — сразу') : t('Награды за каждый день входа')}</p>
      </div>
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
                <strong>{formatMoney(term.amount, term.currency)}</strong>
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
