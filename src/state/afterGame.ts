import { create } from 'zustand'
import { AFTER_GAME_KEY, afterGameDay, shouldShowAfterGame } from '../lib/afterGame'
import { DEMO_USER } from '../lib/demo'

export const useAfterGame = create<{ open: boolean }>(() => ({ open: false }))

/** Игра закрыта: `server` — адрес, на котором сидели (null — одиночный мир или не определили). */
export function afterGameExit(server: string | null | undefined) {
  let last: string | null = null
  try {
    last = localStorage.getItem(AFTER_GAME_KEY)
  } catch {}
  if (!shouldShowAfterGame(server, last, Date.now())) return
  try {
    localStorage.setItem(AFTER_GAME_KEY, afterGameDay(Date.now()))
  } catch {}
  useAfterGame.setState({ open: true })
}

/** Демо: `?aftergame=1` показывает карточку сразу. */
if (import.meta.env.DEV && DEMO_USER && typeof location !== 'undefined' && new URLSearchParams(location.search).get('aftergame') === '1') {
  useAfterGame.setState({ open: true })
}
