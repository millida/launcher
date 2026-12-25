import type { PlusStatus, PlusTier } from '../../lib/gameProfile'
import type { Quote } from '../../lib/money'
import type { Period } from '../../state/plusFlow'

export interface TermOption {
  months: Period
  amount: number
  currency: Quote['displayCurrency']
  discount: number
}

/** A pass season is not a billing period. Use the actual 1/12 month offers,
 * never infer a monthly equivalent or a duration in days from a season. */
export function termOptions(status: PlusStatus | null, tier: PlusTier, gateway: boolean, quote?: Quote | null): TermOption[] {
  if (!Array.isArray(status?.terms) || (status.checkout !== 'gateway' && status.checkout !== 'dollar-wallet')) return []
  const terms = status.terms.filter((x) => x?.tier === tier && x.available === true && Number.isSafeInteger(x.priceKopecks) && x.priceKopecks > 0)
  const result: TermOption[] = []
  // Год первым: он дешевле, его же цена стоит на карточке подписки (владелец 24.12.2026).
  for (const months of [12, 1] as const) {
    const matching = terms.filter((x) => x.months === months)
    if (matching.length !== 1) continue
    const term = matching[0]!
    if (gateway && status.checkout === 'gateway') {
      const pct = term.discountPct
      result.push({ months, amount: term.priceKopecks, currency: 'RUB', discount: Number.isFinite(pct) && pct > 0 && pct < 100 ? pct : 0 })
    } else if (months === 1 && quote && Number.isSafeInteger(quote.priceMinor) && quote.priceMinor > 0 && ['RUB', 'USD', 'INR'].includes(quote.displayCurrency)) {
      result.push({ months, amount: quote.priceMinor, currency: quote.displayCurrency, discount: 0 })
    }
  }
  return result
}

/** Что стоит выбранным, пока человек не нажал сам: у действующей подписки её же срок, у новой — год. */
export function startPeriod(status: PlusStatus | null): Period {
  return status?.active && status.months !== 12 ? 1 : 12
}

/** Когда спишут в следующий раз: срок считается от сегодняшней оплаты, как у кассы. */
export function nextCharge(months: Period, now: Date): Date {
  const at = new Date(now)
  at.setMonth(at.getMonth() + months)
  // 31 января + месяц: в феврале такого дня нет, касса берёт последний.
  if (at.getDate() !== now.getDate()) at.setDate(0)
  return at
}
