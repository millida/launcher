import { create } from 'zustand'

/** Хвост серого манекена с «?»: до 26.12.2026 он стоял у человека без скина и остался в запомненных образах. */
const GREY_TAIL = 'yoIoev//wBGWnv3ErjXGQAAAABJRU5ErkJggg'

/** Серого манекена не видит никто (владелец 26.12.2026): запомненный с прошлой версии образ не показываем. */
export const isGreyLook = (look: string): boolean => look.includes('/skins/mannequin.png') || look.includes(GREY_TAIL)

/** null — гардероб ещё не отвечал. Легкий модуль: его читает и лобби, и путь новичка. */
export const useBareSkin = create<{ bare: boolean | null }>(() => ({ bare: null }))

export function noteBareSkin(bare: boolean) {
  if (useBareSkin.getState().bare !== bare) useBareSkin.setState({ bare })
}
