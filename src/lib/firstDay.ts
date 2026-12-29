import { readPref, writePref } from './prefs'

/**
 * Первый день без окон (владелец 26.12.2026: «слишком много окон»): всё, что лаунчер показывает сам, ждёт второго дня.
 * Отметка одна, спрашивают её обёртка окон (components/hosts, `quietFirstDay`) и напоминания.
 */
const KEY = 'm-first-day'
const HOUR = 3_600_000
/** Поставил поздно вечером — утро ещё первый день. */
const MIN_MS = 6 * HOUR
/** Второй день начинается в шесть утра, а не в полночь посреди игры. */
const MORNING_H = 6

export function firstDayEnds(start: number): number {
  const d = new Date(start + MIN_MS)
  const morning = new Date(d.getFullYear(), d.getMonth(), d.getDate(), MORNING_H).getTime()
  return morning > start + MIN_MS ? morning : new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, MORNING_H).getTime()
}

/** Первый день начался уже при открытом лаунчере: обёртки окон замолкают сразу. */
export const FIRST_DAY_EVENT = 'm-first-day'

export function startFirstDay(now = Date.now()): void {
  if (readPref(KEY, '')) return
  writePref(KEY, String(now))
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(FIRST_DAY_EVENT))
}

/** Лаунчер на этом компьютере начинали с нового первого запуска. */
export const newcomerHere = (): boolean => !!readPref(KEY, '')

export function firstDay(now = Date.now()): boolean {
  const start = Number(readPref(KEY, '')) || 0
  return start > 0 && now >= start - HOUR && now < firstDayEnds(start)
}
