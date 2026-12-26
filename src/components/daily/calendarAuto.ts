import { useEffect } from 'react'
import { hasMillidaAccount } from '../../lib/api'
import { openShopAt } from '../../lib/openShopAt'
import { dailyReady, useDaily } from '../../state/daily'
import { todayKey } from './track'

const SEEN_KEY = 'm-nycal-auto'

const seenToday = (day: number): boolean => {
  try {
    return localStorage.getItem(SEEN_KEY) === String(day)
  } catch {
    return true
  }
}
const markSeen = (day: number) => {
  try {
    localStorage.setItem(SEEN_KEY, String(day))
  } catch {}
}

/** Полка, на которой человек остаётся, закрыв окно: вещи дня. */
export const BONUS_SHELF = 'shop-day'
/** Магазин успевает встать под окном: лента едет к «Скидкам дня» плавно, а открытое окно её останавливает. */
const SHOP_MS = 420
const RIDE_MS = 1100

/**
 * Окно бонуса живёт в магазине и больше нигде (владелец 26.12.2026: «всплывающее окно должно всплывать, только если ты заходишь
 * в магазин»). В лобби о бонусе говорит плитка «Забери бонус».
 */
export function openBonus(): void {
  const { status } = useDaily.getState()
  if (status) markSeen(todayKey(status))
  openShopAt(BONUS_SHELF)
  window.setTimeout(() => useDaily.getState().setModal(true), RIDE_MS)
}

/** Зашёл в магазин сам, а бонус дня не забран — окно открывается само, раз в день. Ушёл из магазина — окна нет. */
export function useBonusInShop(here: boolean): void {
  const status = useDaily((s) => s.status)
  const ready = dailyReady(status) && hasMillidaAccount()
  const day = status ? todayKey(status) : 0
  useEffect(() => {
    if (!here) useDaily.getState().setModal(false)
  }, [here])
  useEffect(() => {
    if (!here || !ready || seenToday(day)) return
    const timer = window.setTimeout(() => {
      markSeen(day)
      useDaily.getState().setModal(true)
    }, SHOP_MS)
    return () => window.clearTimeout(timer)
  }, [here, ready, day])
}
