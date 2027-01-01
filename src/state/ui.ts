import { create } from 'zustand'
import { playSound } from '../lib/sound'
import { playUiSound } from '../lib/uiSound'
import { TOAST_TEXT_MAX, clipText } from '../lib/format'
import { screenClicked } from '../lib/screenOpen'
import { bus } from '../motion/bus'
import { tx } from '../i18n'
import type { SoundEvent } from '../lib/sound'

export type ScreenId =
  | 'play'
  | 'premium'
  | 'plus'
  | 'builds'
  | 'servers'
  | 'mods'
  | 'skins'
  | 'rubies'
  | 'friends'
  | 'top'
  | 'hosting'
  | 'playhub'
  | 'settings'
export type ModalId =
  | 'nbModal'
  | 'bsModal'
  | 'impModal'
  | 'pjModal'
  | 'setModal'
  | 'accModal'
  | 'amModal'
  | 'shotOverlay'
  | 'mpOverlay'
  | 'mgModal'
  | 'wnModal'
  | 'smModal'

export interface ModalState {
  open: boolean
  vis: boolean
}

export interface PrelaunchState {
  open: boolean
  sub: string
  stage: number
  msg: string | null
  pct: number
  mode: 'launch' | 'repair'
  label?: string | null
  /** Этап ядра как пришёл (files, java, assets, mod, content, launch, pack): экран загрузки светит нужный из четырёх. */
  raw?: string
  /** Игра запущена, ждём её окно: сборка, кнопка карточки — «Остановить». */
  waiting?: string
  /** Когда начали ждать окно и сколько оно обычно открывается у этой сборки, мс. */
  waitingSince?: number
  waitingMs?: number
}

export type ToastKind = 'ok' | 'error'
export type SettingsTab = 'look' | 'graphics' | 'sound' | 'notify' | 'game' | 'clips' | 'files' | 'window' | 'privacy' | 'about'
export type SettingsFocus = 'mic' | null

export interface ToastAction {
  label: string
  run: () => void
}

interface UiState {
  logged: boolean
  screen: ScreenId
  toastMsg: string
  toastKind: ToastKind
  toastShow: boolean
  toastAction: ToastAction | null
  settingsTab: SettingsTab | null
  settingsFocus: SettingsFocus
  modals: Record<ModalId, ModalState>
  prelaunch: PrelaunchState
  setLogged: (v: boolean) => void
  setScreen: (s: ScreenId) => void
  /** `ms` — сколько держать на экране, если по умолчанию мало (уведомление с «Вернуть» перед игрой). */
  showToast: (msg: string, kind?: ToastKind, sound?: SoundEvent | false, action?: ToastAction, ms?: number) => void
  hideToast: () => void
  openSettings: (tab: SettingsTab, focus?: SettingsFocus) => void
  takeSettingsTab: () => void
  clearSettingsFocus: () => void
  openModal: (id: ModalId) => void
  closeModal: (id: ModalId) => void
  setPrelaunch: (p: Partial<PrelaunchState>) => void
}

const emptyModal = (): ModalState => ({ open: false, vis: false })

function hasStoredMillidaAccount(): boolean {
  try {
    const list = JSON.parse(localStorage.getItem('m-accounts') || 'null')
    if (Array.isArray(list) && list.length) return list.some((a: { kind?: string } | null) => a?.kind === 'millida' || a?.kind === 'tg')
    const legacy = JSON.parse(localStorage.getItem('m-account') || 'null')
    return !!(legacy && legacy.nick)
  } catch {
    return false
  }
}

const ERROR_RE =
  /(ошибк|не удалось|не удаётся|отклон|устарел|истек|истёк|время вышло|недоступ|не настроен|не найден|нет лицензии|отказал|failed|error|AADSTS)/i

const TOAST_MS = 2600
const TOAST_ACTION_MS = 7000

let toastTimer: ReturnType<typeof setTimeout> | undefined
const closeTimers: Partial<Record<ModalId, ReturnType<typeof setTimeout>>> = {}

export const useUi = create<UiState>((set, get) => ({
  logged: hasStoredMillidaAccount(),
  screen: 'play',
  toastMsg: 'Скопировано',
  toastKind: 'ok',
  toastShow: false,
  toastAction: null,
  settingsTab: null,
  settingsFocus: null,
  modals: {
    nbModal: emptyModal(),
    bsModal: emptyModal(),
    impModal: emptyModal(),
    pjModal: emptyModal(),
    setModal: emptyModal(),
    accModal: emptyModal(),
    amModal: emptyModal(),
    shotOverlay: emptyModal(),
    mpOverlay: emptyModal(),
    mgModal: emptyModal(),
    wnModal: emptyModal(),
    smModal: emptyModal(),
  },
  prelaunch: { open: false, sub: 'Fabulously Optimized · Fabric', stage: 0, msg: null, pct: 0, mode: 'launch' },
  setLogged: (v) => set({ logged: v }),
  // Меню и шапка меняются сразу; сам экран рисует переходом App (motion/useShown), старый в это время уходит.
  setScreen: (s) => {
    // Отдельного гардероба нет (владелец 18.12.2026): «Скины/Гардероб» — блок скинов внутри магазина.
    if (s === 'skins') {
      void import('../lib/openShopAt').then((m) => m.openShopAt('shop-skins'))
      return
    }
    if (s !== get().screen) playUiSound('nav')
    screenClicked(s, get().screen)
    bus.leave?.(s, get().screen)
    set({ screen: s })
  },
  showToast: (msg, kind, sound, action, ms) => {
    const k = kind || (ERROR_RE.test(msg) ? 'error' : 'ok')
    // A build name or a server answer can be arbitrarily long; the toast is a
    // notice, not a place to read one, so it carries a bounded text.
    set({ toastMsg: clipText(tx(msg), TOAST_TEXT_MAX), toastKind: k, toastShow: true, toastAction: action || null })
    if (sound !== false) playSound(sound || (k === 'error' ? 'error' : 'success'))
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => get().hideToast(), ms || (action ? TOAST_ACTION_MS : TOAST_MS))
  },
  hideToast: () => set({ toastShow: false, toastAction: null }),
  openSettings: (tab, focus) => {
    set({ settingsTab: tab, settingsFocus: focus || null })
    get().setScreen('settings')
  },
  takeSettingsTab: () => set({ settingsTab: null }),
  clearSettingsFocus: () => set({ settingsFocus: null }),
  openModal: (id) => {
    clearTimeout(closeTimers[id])
    closeTimers[id] = undefined
    if (!get().modals[id].open) playSound('open')
    set({ modals: { ...get().modals, [id]: { open: true, vis: false } } })
    requestAnimationFrame(() => {
      if (!get().modals[id].open) return
      set({ modals: { ...get().modals, [id]: { open: true, vis: true } } })
    })
  },
  closeModal: (id) => {
    const cur = get().modals[id]
    if (!cur.open || (!cur.vis && closeTimers[id])) return
    playUiSound('back')
    set({ modals: { ...get().modals, [id]: { open: true, vis: false } } })
    clearTimeout(closeTimers[id])
    closeTimers[id] = setTimeout(() => {
      closeTimers[id] = undefined
      set({ modals: { ...get().modals, [id]: { open: false, vis: false } } })
    }, 240)
  },
  // A card opened afresh must not inherit the label of a launch that was cancelled mid-update.
  setPrelaunch: (p) => {
    const cur = get().prelaunch
    set({ prelaunch: { ...cur, ...(p.open && !cur.open ? { label: null } : {}), ...p } })
  },
}))

export const showToast = (msg: string, kind?: ToastKind, sound?: SoundEvent | false, action?: ToastAction, ms?: number) =>
  useUi.getState().showToast(msg, kind, sound, action, ms)
export const openSettings = (tab: SettingsTab, focus?: SettingsFocus) =>
  useUi.getState().openSettings(tab, focus)
export const openModal = (id: ModalId) => useUi.getState().openModal(id)
export const closeModal = (id: ModalId) => useUi.getState().closeModal(id)
export const setScreen = (s: ScreenId) => useUi.getState().setScreen(s)
export const enterApp = () => useUi.getState().setLogged(true)
export const logoutToLogin = () => useUi.getState().setLogged(false)
