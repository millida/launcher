import { create } from 'zustand'
import type { BisectView } from '../ipc/commands'
import type { AutoSearch } from '../lib/bisectAuto'

/** Событие для вкладки модов: поиск виновника переключил моды сборки (detail — имя сборки). */
export const BISECT_MODS_EVENT = 'm-bisect-mods'

interface BisectState {
  /** Сборка, для которой открыт мастер поиска мода-виновника; '' — закрыт. */
  profile: string
  view: BisectView | null
  /** Вылет пришёл, пока окно было закрыто: ответ «вылетело» мастер отправит сам. */
  crashed: boolean
  /** Ищет сам лаунчер; null — запускает и отвечает игрок. */
  auto: AutoSearch | null
  open: (profile: string, view?: BisectView | null, auto?: AutoSearch | null) => void
  close: () => void
}

export const useBisect = create<BisectState>((set) => ({
  profile: '',
  view: null,
  crashed: false,
  auto: null,
  open: (profile, view = null, auto = null) => set({ profile, view, crashed: false, auto }),
  close: () => set({ profile: '', view: null, crashed: false, auto: null }),
}))

export const openBisect = (profile: string, auto: AutoSearch | null = null) => useBisect.getState().open(profile, null, auto)

/** Мастер открыт: ход поиска живёт в странице, под игру её не выгружаем (window.ts). */
export const bisecting = () => !!useBisect.getState().profile

export const announceBisectMods = (profile: string) => window.dispatchEvent(new CustomEvent(BISECT_MODS_EVENT, { detail: profile }))

/**
 * Вылет во время проверки — это ответ мастеру, а не повод для окна вылета и авто-починки
 * (починка вернула бы выключенные на проверку моды). `true` — вылет забрал мастер.
 */
export function bisectTakesCrash(profile: string): boolean {
  const s = useBisect.getState()
  if (!profile || s.profile !== profile || (s.view?.phase !== 'test' && s.auto?.stage !== 'check')) return false
  useBisect.setState({ crashed: true })
  return true
}
