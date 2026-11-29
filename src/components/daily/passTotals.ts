import { useMemo } from 'react'
import { useDaily } from '../../state/daily'
import type { Rules } from '../../lib/rubies'
import { plusPassOf, seasonTotalsOf, type PlusPassView, type SeasonTotals } from './plusPass'

/** Что обещает строка PLUS в этом сезоне: плитка PLUS в магазине и значки подписки. */
export function usePlusPass(): PlusPassView {
  const status = useDaily((s) => s.status)
  return useMemo(() => plusPassOf(status), [status])
}

/** Итоги обеих строк текущего сезона: экран PLUS и окно PLUS у Милли. */
export function useSeasonTotals(pub?: Rules['season']): SeasonTotals {
  const status = useDaily((s) => s.status)
  return useMemo(() => seasonTotalsOf(status, pub), [status, pub])
}
