// Тарифы хостинга с ценой именно этого игрока: одна загрузка для мастера «Новый сервер» и «Создать комнату».
// Цена и скидка — персональные котировки (`/hosting/plans/quotes/mine`, у гостя общие), как на сайте.
import { api, hasMillidaAccount } from './api'
import { moneyText } from './useMoney'
import { getLocale } from '../i18n'
import type { MoneyCurrency } from './money'

export interface PlanBase {
  code: string
  name: string
  ramMb: number
  priceKopecks: number
  featured?: boolean
  custom?: boolean
  proxyOnly?: boolean
}

/** Срок оплаты из котировки: суммы в валюте показа (`displayCurrency`), несмотря на имя «Kopecks». */
export interface QuoteTerm {
  months: number
  listKopecks: number
  payKopecks: number
  perMonthKopecks: number
  discountBps: number
  holiday?: boolean
}

interface PlanQuote {
  code: string
  displayCurrency: MoneyCurrency
  priceMinor: number
  terms?: QuoteTerm[]
}

export interface PlanView extends PlanBase {
  cur: MoneyCurrency
  /** Цена месяца при помесячной оплате. */
  monthMinor: number
  month: QuoteTerm | null
  year: QuoteTerm | null
  holiday: QuoteTerm | null
}

/** Платные тарифы по возрастанию цены — как `paidPlans` сайта (plan-advisor). */
export function paidOnly<P extends PlanBase>(list: readonly P[]): P[] {
  return list.filter((p) => !p.custom && !p.proxyOnly && p.priceKopecks > 0).sort((a, b) => a.priceKopecks - b.priceKopecks)
}

export async function loadPlanViews(): Promise<PlanView[]> {
  const lang = getLocale()
  const quotes = (hasMillidaAccount() ? api<PlanQuote[]>('/hosting/plans/quotes/mine?brand=millida&lang=' + lang) : Promise.reject(new Error('guest')))
    .catch(() => api<PlanQuote[]>('/hosting/plans/quotes?brand=millida&lang=' + lang))
    .catch(() => [] as PlanQuote[])
  const [list, qs] = await Promise.all([api<PlanBase[]>('/hosting/plans?brand=millida'), quotes])
  const byCode = new Map((Array.isArray(qs) ? qs : []).map((q) => [q.code, q]))
  return paidOnly(Array.isArray(list) ? list : []).map((p) => {
    const q = byCode.get(p.code)
    const terms = q?.terms || []
    return {
      ...p,
      cur: q?.displayCurrency || 'RUB',
      monthMinor: q?.priceMinor ?? p.priceKopecks,
      month: terms.find((x) => x.months === 1 && !x.holiday) || null,
      year: terms.find((x) => x.months === 12 && !x.holiday && x.payKopecks > 0) || null,
      holiday: terms.find((x) => x.holiday) || null,
    }
  })
}

/** Цена месяца на сроке для показа: рубли — целыми по обычному округлению, доллары — как есть (как `perMonthShown` сайта). */
export const perMonthShown = (minor: number, cur: MoneyCurrency) => (cur === 'USD' ? minor : Math.round(minor / 100) * 100)

/**
 * Минимальная цена тарифа (правило владельца 10.12.2026): месяц при оплате за год, «от N ₽/мес».
 * Везде, где цена тарифа стоит в выборе (лента тарифов, «Подойдёт …»); полные месяц и год — только на шаге срока.
 */
export function fromPrice(p: PlanView): { text: string; from: boolean } {
  const year = p.year && p.year.perMonthKopecks < p.monthMinor ? p.year.perMonthKopecks : null
  const minor = year ?? p.monthMinor
  return { text: moneyText(perMonthShown(minor, p.cur), p.cur) ?? '', from: year !== null }
}
