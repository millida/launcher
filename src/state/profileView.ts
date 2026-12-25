import { create } from 'zustand'

/** Какой профиль открыт поверх экранов: свой (`own`) или чужой по id/нику. null — закрыт. */
export interface ProfileTarget {
  own: boolean
  uid: string
  nick: string
}

interface ProfileViewState {
  target: ProfileTarget | null
  open: (t: ProfileTarget) => void
  close: () => void
}

export const useProfileView = create<ProfileViewState>((set) => ({
  target: null,
  open: (target) => set({ target }),
  close: () => set({ target: null }),
}))

export const openOwnProfile = () => useProfileView.getState().open({ own: true, uid: '', nick: '' })
export const openPlayerProfile = (uid: string, nick: string) => useProfileView.getState().open({ own: false, uid, nick })
export const closeProfile = () => useProfileView.getState().close()
