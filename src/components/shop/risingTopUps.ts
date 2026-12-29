import type { FragmentCard } from '../../lib/rubies'
import { intlTag } from '../../i18n'
import { missingOf } from './almostDone'

/** Начатая вещь, докупка которой подорожает (служба, `topUpNext` и `topUpNextAt` в /rubies/shards). */
export interface RiseCard {
  card: FragmentCard
  missing: number
  now: number
  next: number
}
export interface Rise {
  /** Когда подорожает, ISO: полночь по Москве. */
  at: string
  items: RiseCard[]
}

/** «10 января»: день подорожания по Москве. */
export const riseDay = (at: string) => new Date(at).toLocaleDateString(intlTag(), { day: 'numeric', month: 'long', timeZone: 'Europe/Moscow' })

/** Что подорожает и когда; null — нечего показывать. Первой идёт вещь, на которой человек теряет больше. */
export function riseOf(list: readonly FragmentCard[] | undefined, now = Date.now()): Rise | null {
  const rows = (list ?? []).filter(
    (f): f is FragmentCard & { topUp: number; topUpNext: number; topUpNextAt: string } =>
      f.buyable !== false && !!f.topUp && f.topUp > 0 && !!f.topUpNext && f.topUpNext > f.topUp && !!f.topUpNextAt && Date.parse(f.topUpNextAt) > now,
  )
  if (!rows.length) return null
  const at = rows.map((f) => f.topUpNextAt).sort((a, b) => Date.parse(a) - Date.parse(b))[0]!
  const items = rows
    .map((card) => ({ card, missing: missingOf(card), now: card.topUp, next: card.topUpNext }))
    .sort((a, b) => b.next - b.now - (a.next - a.now) || (a.card.item.code < b.card.item.code ? -1 : 1))
  return { at, items }
}

/** Окно само открывается один раз на каждую дату; дальше к нему ведёт строка в «Почти собрано». */
const SEEN = 'm-topup-rise'
export function riseUnseen(at: string): boolean {
  try {
    return localStorage.getItem(SEEN) !== at
  } catch {
    return false
  }
}
export function markRiseSeen(at: string): void {
  try {
    localStorage.setItem(SEEN, at)
  } catch {}
}
