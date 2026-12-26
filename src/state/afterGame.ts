import { create } from 'zustand'
import { AFTER_GAME_KEY, afterGameDay, shouldShowAfterGame } from '../lib/afterGame'
import { DEMO_USER } from '../lib/demo'
import type { VoteAsk } from '../lib/playedVote'

export const useAfterGame = create<{ open: boolean; vote: VoteAsk | null }>(() => ({ open: false, vote: null }))

/** Игра закрыта: `server` — адрес, на котором сидели (null — одиночный мир или не определили). */
export function afterGameExit(server: string | null | undefined) {
  if (server) {
    void import('../lib/playedVote')
      .then((m) => m.askVote(server))
      .then((vote) => vote && useAfterGame.setState({ vote }))
      .catch(() => undefined)
    return
  }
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

/** Демо: `?vote=1` — плашка «Голосовать» после выхода с сервера. */
if (import.meta.env.DEV && DEMO_USER && typeof location !== 'undefined' && new URLSearchParams(location.search).get('vote') === '1') {
  useAfterGame.setState({ vote: { addr: 'mc.example.net', name: 'MigosMc', logoUrl: null, reward: '3 алмаза' } })
}

/** Демо: `?aftergame=1` показывает карточку сразу. */
if (import.meta.env.DEV && DEMO_USER && typeof location !== 'undefined' && new URLSearchParams(location.search).get('aftergame') === '1') {
  useAfterGame.setState({ open: true })
}
