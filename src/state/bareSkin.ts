import { create } from 'zustand'

/** Серый манекен с «?» вместо лица: стоит в лобби, пока у аккаунта нет своего скина. */
export const MANNEQUIN_URL = '/skins/mannequin.png'

/** null — гардероб ещё не отвечал. Легкий модуль: его читает и лобби, и путь новичка. */
export const useBareSkin = create<{ bare: boolean | null }>(() => ({ bare: null }))

export function noteBareSkin(bare: boolean) {
  if (useBareSkin.getState().bare !== bare) useBareSkin.setState({ bare })
}
