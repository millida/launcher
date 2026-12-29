import { useEffect } from 'react'
import { hasMillidaAccount } from '../../lib/api'
import { dailyReady, useDaily } from '../../state/daily'
import { isNewYear, todayKey } from './track'
import { ladderOf } from './streak'
import { hasPlayedOnce } from './playedOnce'

const SEEN_KEY = 'm-nycal-auto'

const seenToday = (day: number): boolean => {
  try {
    return localStorage.getItem(SEEN_KEY) === String(day)
  } catch {
    return true
  }
}

/**
 * Окно календаря-пропуска открывается само один раз в день, если в нём лежит незабранная награда
 * (владелец 30.11.2026: «не понимаю, где этот календарь»). Вход один: кнопка магазина в лобби.
 * Новичку — только после первой игры: на телефоне окно уводило с «Играть», и вошедшие за рубежом
 * так и не запускали игру (17.12.2026, последний экран «Магазин» у 45–52 % не игравших).
 */
export function useCalendarAutoOpen(): void {
  const status = useDaily((s) => s.status)
  const calendar = hasMillidaAccount() && (isNewYear(status) || !!ladderOf(status))
  const ready = dailyReady(status)
  const day = status ? todayKey(status) : 0
  useEffect(() => {
    if (!calendar || !ready || seenToday(day) || !hasPlayedOnce()) return
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(SEEN_KEY, String(day))
      } catch {}
      useDaily.getState().setModal(true)
    }, 1800)
    return () => window.clearTimeout(timer)
  }, [calendar, ready, day])
}
