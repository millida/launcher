import { api, hasMillidaAccount } from './api'
import { createBackoff } from './net/backoff'
import { SESSION_MS, mskDay, shouldCountDay } from './retention'
import { useDaily } from '../state/daily'
import { useGame } from '../state/game'
import { useWelcomeGift } from '../state/welcomeGift'

const TICK_MS = 15_000
export const STREAK_RETRY_BASE_MS = 30_000
export const STREAK_RETRY_CAP_MS = 30 * 60_000

let focusedSince: number | null = null
let sentDay: number | null = null
let sending = false
let gameDay: number | null = null
const retry = createBackoff({ baseMs: STREAK_RETRY_BASE_MS, capMs: STREAK_RETRY_CAP_MS })
let retryAt = 0

const onScreen = () => !document.hidden && document.hasFocus()

async function count(gameStarted: boolean) {
  const now = Date.now()
  // A game started during a pause still counts the day once the API answers again.
  if (gameStarted) gameDay = mskDay(now)
  if (sending || now < retryAt || !hasMillidaAccount()) return
  if (!shouldCountDay({ now, focusedSince, gameStarted: gameDay === mskDay(now), sentDay })) return
  sending = true
  try {
    await api('/rubies/daily/active', { method: 'POST' })
    retry.ok()
    retryAt = 0
    sentDay = mskDay(now)
    void useDaily.getState().load()
    // Со второго дня служба выдаёт незабранный нимб сама — на этом же заходе.
    void useWelcomeGift.getState().load()
  } catch (e) {
    // Старая служба ручки не знает и считает день сама — не повторяем.
    if (/\b404\b/.test(String((e as { message?: string } | null)?.message ?? e))) sentDay = mskDay(now)
    else retryAt = Date.now() + retry.fail(e)
  } finally {
    sending = false
  }
}

export function initStreakActivity(): () => void {
  const sync = () => {
    if (onScreen()) focusedSince ??= Date.now()
    else focusedSince = null
  }
  sync()
  window.addEventListener('focus', sync)
  window.addEventListener('blur', sync)
  document.addEventListener('visibilitychange', sync)
  const tick = window.setInterval(() => {
    sync()
    void count(false)
  }, TICK_MS)
  const first = window.setTimeout(() => void count(false), SESSION_MS + 500)
  let games = useGame.getState().list.length
  const stopGames = useGame.subscribe((s) => {
    if (s.list.length > games) void count(true)
    games = s.list.length
  })
  return () => {
    window.removeEventListener('focus', sync)
    window.removeEventListener('blur', sync)
    document.removeEventListener('visibilitychange', sync)
    window.clearInterval(tick)
    window.clearTimeout(first)
    stopGames()
  }
}
