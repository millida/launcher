import { useMemo } from 'react'
import { useDaily } from '../../state/daily'
import type { Rules } from '../../lib/rubies'
import { plusPassOf, publicTotals, seasonTotalsOf, type PlusPassView, type SeasonTotals } from './plusPass'

/** Что обещает строка PLUS в этом сезоне: плитка PLUS в магазине и значки подписки. */
export function usePlusPass(): PlusPassView {
  const status = useDaily((s) => s.status)
  return useMemo(() => plusPassOf(status), [status])
}

/**
 * Итоги сезона для витрины подписки: сначала живые числа службы, общие для всех, и только без них — свой сезон игрока.
 * null — служба ещё не ответила ни там, ни там: рядом с ценой стоят заглушки, а не числа обычного сезона.
 */
export function useOfferTotals(pub?: Rules['season']): SeasonTotals | null {
  const own = useSeasonTotals(pub)
  return useMemo(() => publicTotals(pub) ?? (own.guess ? null : own), [pub, own])
}

/** Итоги обеих строк текущего сезона: экран PLUS и окно PLUS у Милли. */
export function useSeasonTotals(pub?: Rules['season']): SeasonTotals {
  const status = useDaily((s) => s.status)
  return useMemo(() => seasonTotalsOf(status, pub), [status, pub])
}
