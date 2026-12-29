import { create } from 'zustand'
import { identityOf, sameIdentity, type PartyTarget } from '../lib/party'

/**
 * Столько после старта пати повторное «Играть» на ту же цель ничего не запускает: игра ещё поднимается,
 * и её не видно. За шесть дней 185 пати жали раз в секунду, рекорд — 302 запуска у одной (25.12.2026),
 * и каждый начинал игру заново у всех.
 */
const HOLD_MS = 15_000

/** Куда пати заходит прямо сейчас; null — никуда. */
export const usePartyStarting = create<{ target: PartyTarget | null }>(() => ({ target: null }))

let timer: ReturnType<typeof setTimeout> | undefined

export function markPartyStarting(target: PartyTarget, holdMs = HOLD_MS) {
  clearTimeout(timer)
  usePartyStarting.setState({ target })
  timer = setTimeout(() => usePartyStarting.setState({ target: null }), holdMs)
}

/** Запуск не вышел: сразу можно пробовать снова. */
export function dropPartyStarting() {
  clearTimeout(timer)
  usePartyStarting.setState({ target: null })
}

export function partyStarting(target: PartyTarget): boolean {
  const now = usePartyStarting.getState().target
  return !!now && sameIdentity(identityOf(now), identityOf(target))
}
