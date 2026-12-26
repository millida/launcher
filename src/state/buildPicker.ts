import { create } from 'zustand'
import { t } from '../i18n'

export interface PickOpts {
  title?: string
  sub?: string
  /** Версии сервера: подходящие сборки идут первыми, остальные помечены. */
  wanted?: string[]
  /// Имена подходящих сборок (установка из каталога). Не задано — показываем
  /// все: без этого мод под 1.21 уходил в сборку на 1.12.
  only?: string[]
  /// С чем открыть «Новую сборку», когда своей подходящей нет.
  preset?: { version?: string; loader?: string; name?: string }
  /** false — всегда окном по центру (вход на сервер: там важен заголовок и пояснение). */
  anchor?: false
}

/** Прямоугольник кнопки, у которой открыть выбор (установка из каталога: «на месте», владелец 15.12.2026). */
export interface PickAnchor {
  left: number
  top: number
  width: number
  height: number
}

/*
 * Кнопка, нажатая последней: выбор сборки открывается рядом с ней, а не окном посреди экрана.
 * Запоминаем при pointerdown (в WebKit кнопка по клику фокус не получает) и забываем через секунду.
 */
let lastPress: { el: Element; at: number } | null = null
if (typeof document !== 'undefined') {
  document.addEventListener(
    'pointerdown',
    (e) => {
      const el = e.target instanceof Element ? e.target.closest('button, [role="button"], a') : null
      lastPress = el ? { el, at: performance.now() } : null
    },
    true,
  )
}
function pressedAnchor(): PickAnchor | null {
  if (!lastPress || performance.now() - lastPress.at > 1500 || !lastPress.el.isConnected) return null
  const r = lastPress.el.getBoundingClientRect()
  return r.width > 0 ? { left: r.left, top: r.top, width: r.width, height: r.height } : null
}

interface State {
  open: boolean
  /** Есть — список у этой кнопки поповером; нет — окном по центру. */
  anchor: PickAnchor | null
  kindLabel: string
  title: string
  sub: string
  wanted: string[]
  only: string[] | null
  preset: PickOpts['preset'] | null
  resolve: ((name: string | null) => void) | null
  show: (kindLabel: string, opts?: PickOpts) => Promise<string | null>
  choose: (name: string | null) => void
}

export const useBuildPicker = create<State>((set, get) => ({
  open: false,
  anchor: null,
  kindLabel: t('контент'),
  title: '',
  sub: '',
  wanted: [],
  only: null,
  preset: null,
  resolve: null,
  show: (kindLabel, opts) =>
    new Promise((res) => {
      const prev = get().resolve
      if (prev) prev(null)
      set({
        open: true,
        anchor: opts?.anchor === false ? null : pressedAnchor(),
        kindLabel,
        title: opts?.title || '',
        sub: opts?.sub || '',
        wanted: opts?.wanted || [],
        only: opts?.only || null,
        preset: opts?.preset || null,
        resolve: res,
      })
    }),
  choose: (name) => {
    const r = get().resolve
    set({ open: false, resolve: null, anchor: null })
    if (r) r(name)
  },
}))

export const pickBuild = (kindLabel: string, opts?: PickOpts): Promise<string | null> =>
  useBuildPicker.getState().show(kindLabel, opts)

export const pickBuildForJoin = (serverName: string, wanted: string[]): Promise<string | null> =>
  useBuildPicker.getState().show(t('сборку'), {
    anchor: false,
    title: t('Чем зайти на «{server}»?', { server: serverName }),
    sub: wanted.length
      ? t('Сервер работает на {versions} — выбери сборку этой версии.', { versions: wanted.join(', ') })
      : t('Версию сервера узнать не удалось — выбери сборку сам.'),
    wanted,
  })
