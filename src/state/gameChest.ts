import { create } from 'zustand'
import { hasTauri } from '../ipc/tauri'
import { raiseRunning, runningProfile } from '../ipc/commands'
import type { ChestLink } from '../lib/chestLink'

interface GameChest {
  /** Сундук, с которым пришли из игры. Живёт, пока его не открыли или не закрыли: вход в аккаунт его не теряет. */
  link: ChestLink | null
  /** Сборка, в которую можно вернуться; null — игру запускал не этот лаунчер, и кнопки «Вернуться в игру» нет. */
  game: string | null
  come: (link: ChestLink) => void
  leave: () => void
}

export const useGameChest = create<GameChest>((set, get) => ({
  link: null,
  game: null,
  come: (link) => {
    set({ link, game: null })
    if (hasTauri())
      void runningProfile(link.pid).then(
        (game) => get().link === link && set({ game }),
        () => {},
      )
  },
  leave: () => set({ link: null, game: null }),
}))

/** «Вернуться в игру», Esc и стрелка из сундука, с которым пришли из игры. false — возвращаться некуда, экран закрывается как обычно. */
export async function backToGame(): Promise<boolean> {
  const { game, leave } = useGameChest.getState()
  leave()
  if (!game) return false
  return (await raiseRunning(game).catch(() => null)) === 'focused'
}
