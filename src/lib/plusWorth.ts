import type { ShopPack } from './rubies'

/** Срок подписки из прайса службы (`packs.plus.terms`). */
export interface PlusTerm {
  tier: 'PLUS' | 'DIAMOND'
  months: number
  priceKopecks: number
  available?: boolean
  discountPct?: number
}

export type UsualPack = Pick<ShopPack, 'rubies' | 'kopecks' | 'oneTime'>

/** Обычный пакет, ближайший по размеру: с ним и сравниваются те же рубины. */
export function nearPack<P extends UsualPack>(rubies: number, packs: readonly P[]): P | null {
  const usual = packs.filter((p) => !p.oneTime && p.rubies > 0 && p.kopecks > 0)
  return usual.length ? usual.reduce((a, p) => (Math.abs(p.rubies - rubies) < Math.abs(a.rubies - rubies) ? p : a)) : null
}

/** Соседи по размеру: последний пакет меньше и первый не меньше. */
export function aroundPacks<P extends UsualPack>(rubies: number, packs: readonly P[]): P[] {
  const usual = packs.filter((p) => !p.oneTime && p.rubies > 0).sort((a, b) => a.rubies - b.rubies)
  const up = usual.findIndex((p) => p.rubies >= rubies)
  return up < 0 ? usual.slice(-1) : usual.slice(Math.max(0, up - 1), up + 1)
}

/** Сколько те же рубины стоят разово, в копейках (до рубля). 0 — пакетов нет, сравнивать не с чем. */
export function usualKopecks(rubies: number, packs: readonly UsualPack[]): number {
  const near = nearPack(rubies, packs)
  return near ? Math.round((rubies * near.kopecks) / near.rubies / 100) * 100 : 0
}

/** Месяц подписки при оплате за год, в копейках. */
export function yearMonth(terms: readonly PlusTerm[] | undefined, tier: PlusTerm['tier']): number | null {
  const year = terms?.find((x) => x.tier === tier && x.months === 12 && x.available !== false)
  return year && year.priceKopecks > 0 ? Math.round(year.priceKopecks / 12 / 100) * 100 : null
}

export interface YearDeal {
  /** Месяц обычной подпиской и месяц при оплате за год. */
  month: number
  perMonth: number
  /** Спишется сразу за год, столько же стоят двенадцать месяцев и разница. */
  total: number
  full: number
  save: number
  pct: number
}

/** Год против двенадцати месяцев: обе цены из прайса службы. null — года нет в продаже или он не дешевле. */
export function yearDeal(terms: readonly PlusTerm[] | undefined, tier: PlusTerm['tier']): YearDeal | null {
  const of = (months: number) => terms?.find((x) => x.tier === tier && x.months === months && x.available !== false && x.priceKopecks > 0)
  const month = of(1)?.priceKopecks
  const year = of(12)
  const perMonth = yearMonth(terms, tier)
  if (!month || !year || !perMonth) return null
  const full = month * 12
  const save = full - year.priceKopecks
  if (save <= 0) return null
  const own = year.discountPct
  return { month, perMonth, total: year.priceKopecks, full, save, pct: own && own > 0 && own < 100 ? own : Math.round((save / full) * 100) }
}

/** Во сколько раз дешевле, с одним знаком и вниз. Меньше 1,1 — не говорим: это та же цена. */
export function timesCheaper(once: number, month: number | null): number | null {
  if (!month || once <= 0) return null
  const n = Math.floor((once / month) * 10) / 10
  return n >= 1.1 ? n : null
}

/** Наград в неделю, если они приходят поровну весь сезон. */
export const perWeek = (count: number, days: number): number => (days > 0 ? Math.max(1, Math.round((count * 7) / days)) : 0)
