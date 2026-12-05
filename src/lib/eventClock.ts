import { api } from './api'

/**
 * Тестовая дата события — только для аккаунтов команды: служба отвечает 403
 * всем остальным, поэтому в лаунчере нет ни кода, ни списка, кто это может.
 * Сдвиг действует на аккаунт сотрудника (сезон, недели, достижения), тему
 * и превью лаунчер двигает по `now` отсюда (lib/festive).
 */
export interface EventClock {
  now: string
  shifted: boolean
}

/** Локальная пометка «сдвиг включён»: тема спрашивает время здесь, а не в /rubies/rules. */
export const SHIFT_KEY = 'm-event-clock'

export const loadEventClock = () => api<EventClock>('/launcher/event-clock')
/** `null` — вернуть настоящее время. Диапазон службы — 30.11–11.01. */
export const setEventClock = (at: string | null) =>
  api<EventClock>('/launcher/event-clock', { method: 'PUT', body: JSON.stringify({ at }) })
/** Стирает тестовый прогресс события на аккаунте; служба принимает только до старта сезона. */
export const resetEventProgress = () => api<unknown>('/launcher/event-clock/reset', { method: 'POST' })

export function shiftOn(): boolean {
  try {
    return localStorage.getItem(SHIFT_KEY) === '1'
  } catch {
    return false
  }
}

export function markShift(on: boolean) {
  try {
    if (on) localStorage.setItem(SHIFT_KEY, '1')
    else localStorage.removeItem(SHIFT_KEY)
  } catch {
    /* без хранилища тема пойдёт по настоящему времени */
  }
}
