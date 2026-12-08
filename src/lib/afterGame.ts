// Карточка «Позови друга в этот мир» после одиночной игры: не чаще раза в день.
export const AFTER_GAME_KEY = 'm-after-game-host'

const dayOf = (now: number) => new Date(now).toISOString().slice(0, 10)

/** Показывать ли: играли не на сервере (одиночный мир) и сегодня ещё не показывали. */
export function shouldShowAfterGame(server: string | null | undefined, lastShownDay: string | null, now: number): boolean {
  if (server) return false
  return lastShownDay !== dayOf(now)
}

export const afterGameDay = dayOf
