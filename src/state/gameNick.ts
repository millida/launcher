import { create } from 'zustand'
import { gameProfile } from '../lib/gameProfile'
import { hasMillidaAccount } from '../lib/api'
import { GAME_NICK_KEY, PROFILE_SLUG_KEY, settlePlayer } from './accounts'

interface GameNickState {
  name: string
  accountNick: string
  conflict: boolean
  load: () => Promise<void>
}

export const useGameNick = create<GameNickState>((set) => ({
  name: localStorage.getItem(GAME_NICK_KEY) || '',
  accountNick: '',
  conflict: false,
  load: async () => {
    if (!hasMillidaAccount()) {
      localStorage.removeItem(GAME_NICK_KEY)
      localStorage.removeItem(PROFILE_SLUG_KEY)
      set({ name: '', accountNick: '', conflict: false })
      return
    }
    try {
      const p = await gameProfile()
      const name = p.name || ''
      set({ name, accountNick: p.accountNick || '', conflict: !!p.nameConflict })
      if (name) localStorage.setItem(GAME_NICK_KEY, name)
      const slug = p.publicSlug || ''
      if (slug) localStorage.setItem(PROFILE_SLUG_KEY, slug)
      else localStorage.removeItem(PROFILE_SLUG_KEY)
      settlePlayer({ name, uuid: p.uuid || '' })
    } catch {}
  },
}))

export const refreshGameNick = () => useGameNick.getState().load()

/// A cached nick and slug belong to the account that was signed in; showing them
/// under the next one would name the wrong player until the server answers.
export function resetGameNick() {
  localStorage.removeItem(GAME_NICK_KEY)
  localStorage.removeItem(PROFILE_SLUG_KEY)
  useGameNick.setState({ name: '', accountNick: '', conflict: false })
}
