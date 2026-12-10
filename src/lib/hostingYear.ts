// Цена тарифа «от N/мес»: месяц при оплате за год — как `planFromMinor` сайта (hosting-quotes.ts).
// Берём из тех же котировок, что и сайт: `/hosting/plans/quotes[/mine]`, срок 12 месяцев.
import { api, hasMillidaAccount } from './api'
import { getLocale } from '../i18n'
import type { MoneyCurrency } from './money'

interface QuoteTerm {
  months: number
  perMonthKopecks: number
  holiday?: boolean
}
interface PlanQuote {
  code: string
  displayCurrency: MoneyCurrency
  priceMinor: number
  terms?: QuoteTerm[]
}

export interface YearMonth {
  cur: MoneyCurrency
  /** Месяц при помесячной оплате, в валюте показа. */
  monthMinor: number
  /** Месяц при оплате за год, в валюте показа; null — года нет или он не дешевле. */
  yearMinor: number | null
}

/** Рубли — целыми, доллары — как есть (как `perMonthShown` сайта). */
export const perMonthShown = (minor: number, cur: MoneyCurrency): number => (cur === 'USD' ? minor : Math.round(minor / 100) * 100)

export function yearMonthOf(q: PlanQuote): YearMonth {
  const year = q.terms?.find((x) => x.months === 12 && !x.holiday)
  const shown = year ? perMonthShown(year.perMonthKopecks, q.displayCurrency) : null
  return { cur: q.displayCurrency, monthMinor: q.priceMinor, yearMinor: shown !== null && shown < q.priceMinor ? shown : null }
}

export async function loadYearMonths(): Promise<Record<string, YearMonth>> {
  const lang = getLocale()
  const list = await (hasMillidaAccount() ? api<PlanQuote[]>('/hosting/plans/quotes/mine?brand=millida&lang=' + lang) : Promise.reject(new Error('guest')))
    .catch(() => api<PlanQuote[]>('/hosting/plans/quotes?brand=millida&lang=' + lang))
    .catch(() => [] as PlanQuote[])
  const out: Record<string, YearMonth> = {}
  for (const q of Array.isArray(list) ? list : []) out[q.code] = yearMonthOf(q)
  return out
}
