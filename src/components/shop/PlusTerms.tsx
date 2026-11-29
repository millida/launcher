import { create } from 'zustand'
import { intlTag, useT } from '../../i18n'
import { plural } from '../../lib/format'
import { formatMoney, plusCheckout } from '../../lib/money'
import { plusPrice, plusQuote } from '../../lib/useMoney'
import { plusTermsOf, type PlusStatus, type PlusTerm, type PlusTermMonths, type PlusTier } from '../../lib/gameProfile'
import { useDaily } from '../../state/daily'

export const usePlusTerm = create<{ months: PlusTermMonths }>(() => ({ months: 1 }))

export const resetPlusTerm = () => usePlusTerm.setState({ months: 1 })

/** Longer terms are sold only through the ruble gateway: the wallet and foreign cards keep the monthly plan. */
function plusTerms(status: PlusStatus | null, tier: PlusTier): PlusTerm[] {
  if (status?.checkout !== 'gateway' || plusCheckout(plusQuote(tier), status.quote) !== 'gateway') return []
  return plusTermsOf(status, tier)
}

function chosenTerm(status: PlusStatus | null, tier: PlusTier, months: PlusTermMonths): PlusTerm | null {
  if (months === 1) return null
  return plusTerms(status, tier).find((x) => x.months === months && x.available) ?? null
}

export const plusTermPrice = (status: PlusStatus | null, tier: PlusTier, months: PlusTermMonths): string | null => {
  const term = chosenTerm(status, tier, months)
  return term ? formatMoney(term.priceKopecks, 'RUB') : plusPrice(tier)
}

export const plusTermMonths = (tier: PlusTier): PlusTermMonths =>
  chosenTerm(useDaily.getState().plus, tier, usePlusTerm.getState().months)?.months ?? 1

export function PlusTermPrice({ tier }: { tier: PlusTier }) {
  const plus = useDaily((s) => s.plus)
  const months = usePlusTerm((s) => s.months)
  return <>{plusTermPrice(plus, tier, months) ?? ''}</>
}

export function PlusTermSegs({ tier, className }: { tier: PlusTier; className?: string }) {
  const t = useT()
  const plus = useDaily((s) => s.plus)
  const months = usePlusTerm((s) => s.months)
  const terms = plusTerms(plus, tier)
  if (!terms.length) return null
  const picked = chosenTerm(plus, tier, months)?.months ?? 1
  const since = (iso: string | null) => {
    const at = iso ? new Date(iso) : null
    return at && !Number.isNaN(at.getTime())
      ? t('с {date}', { date: at.toLocaleDateString(intlTag(), { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Europe/Moscow' }) })
      : ''
  }
  return (
    <div className={'segs' + (className ? ' ' + className : '')} role="radiogroup" aria-label={t('Срок')}>
      {terms.map((x) => (
        <button
          key={x.months}
          type="button"
          role="radio"
          aria-checked={x.months === picked}
          className={'seg' + (x.months === picked ? ' on' : '')}
          disabled={!x.available}
          data-track={'plus_term_' + x.months}
          onClick={() => usePlusTerm.setState({ months: x.months })}
        >
          {x.months + ' ' + plural(x.months, t('месяц'), t('месяца'), t('месяцев'))}
          {!x.available ? <small>{since(x.availableFrom)}</small> : x.discountPct > 0 ? <small>−{x.discountPct}%</small> : null}
        </button>
      ))}
    </div>
  )
}
