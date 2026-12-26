import type { Market } from '../../i18n/locales'

/** Что порядку нужно знать о сервере. */
export interface OrderKeys {
  market?: string
  boostPoints?: number
  online?: number
  onlineUnknown?: boolean
}

/** Сколько мест брать за раз: у англичан первые страницы рейтинга почти целиком русские, свои надо собрать пошире. */
export const feedStep = (market: Market): number => (market === 'INTL' ? 90 : 30)

/**
 * Порядок рейтинга с двумя поправками лаунчера (штаб 24.12.2026): за пределами СНГ сначала серверы не русского рынка,
 * и пустой сервер — после непустых. Купленное место из-за нуля игроков не двигается. Внутри групп — как в рейтинге.
 */
export function feedOrder<T extends OrderKeys>(list: readonly T[], market: Market): T[] {
  const rank = (s: T) => {
    const foreign = market === 'INTL' && s.market === 'RU' ? 2 : 0
    const empty = !s.boostPoints && !s.online && !s.onlineUnknown ? 1 : 0
    return foreign + empty
  }
  return list.map((s, i) => ({ s, i, r: rank(s) })).sort((a, b) => a.r - b.r || a.i - b.i).map((x) => x.s)
}
