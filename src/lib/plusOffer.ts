import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { formatMoney, quoteText } from './money'
import { loadRules } from './rubies'
import { plusQuote, useMoney } from './useMoney'
import { yearDeal, type PlusTerm, type YearDeal } from './plusWorth'

/**
 * Цена подписки для показа (владелец 24.12.2026): месяц при оплате за год, рядом зачёркнут обычный месяц и скидка.
 * Все суммы — из прайса службы (`/rubies/rules`). Годовой прайс только рублёвый: у другой валюты — обычный месяц.
 */
const useTerms = create<{ terms: PlusTerm[] | null }>(() => ({ terms: null }))
const FRESH_MS = 10 * 60_000
let askedAt = 0

function ensureTerms() {
  if (Date.now() - askedAt < FRESH_MS) return
  askedAt = Date.now()
  void loadRules()
    .then((r) => useTerms.setState({ terms: r.packs?.plus?.terms ?? [] }))
    .catch(() => {
      askedAt = 0
    })
}

export interface PlusOffer {
  /** Обычный месяц в валюте аккаунта. */
  month: string | null
  year: { deal: YearDeal; month: string; total: string; was: string; pct: number } | null
}

const rub = (kopecks: number) => formatMoney(kopecks, 'RUB')

export function usePlusOffer(tier: PlusTerm['tier']): PlusOffer {
  const money = useMoney()
  const terms = useTerms((s) => s.terms)
  useEffect(ensureTerms, [])
  const quote = plusQuote(tier)
  return useMemo(() => {
    const deal = quote?.displayCurrency === 'RUB' ? yearDeal(terms ?? undefined, tier) : null
    return {
      month: quoteText(quote),
      year: deal && { deal, month: rub(deal.perMonth), total: rub(deal.total), was: rub(deal.month), pct: deal.pct },
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote, terms, tier, money])
}
