import { create } from 'zustand'
import { liteOn } from '../lib/liteMode'
import { hydratePrefs, writePref } from '../lib/prefs'
import { convertFileSrc } from '../ipc/commands'
import { stillOf } from '../lib/wallpaper'
import { showToast } from './ui'
import { t } from '../i18n'

const VIDS = ['bg1', 'bg2', 'bg3', 'bg4']
// Legacy canvas scenes were dropped; fall back if one is still stored.
const SCENE_IDS = ['taiga', 'sunset', 'cave', 'end']
const notScene = (id: string) => (SCENE_IDS.includes(id) ? 'bg4' : id)

export interface CustomWp {
  kind: string
  path: string
  name?: string
}
function readCustom(): CustomWp | null {
  try {
    const v = JSON.parse(localStorage.getItem('m-wp-custom') || 'null')
    return v && v.path ? v : null
  } catch {
    return null
  }
}
function readGallery(): CustomWp[] {
  try {
    const v = JSON.parse(localStorage.getItem('m-wp-gallery') || 'null')
    if (Array.isArray(v) && v.length) return v.filter((x) => x && x.path).slice(0, 4)
  } catch {}
  const single = readCustom()
  return single ? [single] : []
}
const initGallery = readGallery()
const initCustom = readCustom() || initGallery[0] || null

// A pick made before the lobby stopped drawing pictures may still sit in storage:
// it must not come back on screen by itself.
const PICTURES_BACK = 'm-wp-pictures'
if (localStorage.getItem(PICTURES_BACK) !== '1') {
  // Только в хранилище вебвью, не в копию на диске: та помнит выбор, сделанный уже после переезда на картинки.
  localStorage.setItem(PICTURES_BACK, '1')
  localStorage.setItem('m-wp', 'pixels')
  localStorage.setItem('m-wp-mode', 'fixed')
}

const firstRun = localStorage.getItem('m-wp-seen') !== '1'
localStorage.setItem('m-wp-seen', '1')
const initMode = firstRun ? 'fixed' : localStorage.getItem('m-wp-mode') || 'random'
// По умолчанию в лобби — живой фон «Пиксели» (PixelField, владелец 23.09.2026).
// Обои и видео остаются выбором: кто сам выбрал фон или включил «случайный»,
// тот его и видит.
const PIXELS = 'pixels'
const storedCur = localStorage.getItem('m-wp') || PIXELS
const explicitMode = localStorage.getItem('m-wp-mode')
const initCur = notScene(
  storedCur === 'custom'
    ? initCustom
      ? 'custom'
      : PIXELS
    : !firstRun && explicitMode && initMode === 'random'
      ? VIDS[Math.floor(Math.random() * 4)]
      : storedCur,
)
// WebKitGTK decodes video in software by default, so an animated wallpaper costs
// a full core on Linux. Default it to a still frame; the toggle still overrides.
const IS_LINUX =
  typeof navigator !== 'undefined' && /linux/i.test(navigator.userAgent) && !/android/i.test(navigator.userAgent)
const storedAnim = localStorage.getItem('m-wp-anim')
// Лёгкий режим (слабое железо) тоже по умолчанию отдаёт неподвижный кадр вместо ролика.
const initAnim =
  (storedAnim === null ? !IS_LINUX && !liteOn() : storedAnim !== '0') &&
  !matchMedia('(prefers-reduced-motion: reduce)').matches

interface WallpaperState {
  wpCur: string
  wpMode: string
  wpAnimOn: boolean
  custom: CustomWp | null
  gallery: CustomWp[]
  popOpen: boolean
  setPopOpen: (v: boolean) => void
  setCur: (id: string) => void
  pick: (id: string, name: string) => void
  setCustom: (c: CustomWp) => void
  addCustom: (c: CustomWp) => void
  removeCustom: (path: string) => void
  setMode: (m: string) => void
  toggleAnim: () => void
}

/** The picture the scene is painted over, or null for the plain scene in the button colour. */
export const backdropOf = (s: Pick<WallpaperState, 'wpCur' | 'custom'>): string | null => {
  if (s.wpCur !== 'custom') return stillOf(s.wpCur)?.src ?? null
  return s.custom && s.custom.kind !== 'video' ? convertFileSrc(s.custom.path) : null
}

export const useWallpaper = create<WallpaperState>((set) => ({
  wpCur: initCur,
  wpMode: initMode,
  wpAnimOn: initAnim,
  custom: initCustom,
  gallery: initGallery,
  popOpen: false,
  setPopOpen: (v) => set({ popOpen: v }),
  setCur: (id) => set({ wpCur: id }),
  pick: (id, name) => {
    writePref('m-wp', id)
    writePref('m-wp-mode', 'fixed')
    set({ wpCur: id, wpMode: 'fixed' })
    showToast(t('Фон: {name}', { name }))
  },
  setCustom: (c) => {
    writePref('m-wp-custom', JSON.stringify(c))
    writePref('m-wp', 'custom')
    writePref('m-wp-mode', 'fixed')
    set({ custom: c, wpCur: 'custom', wpMode: 'fixed' })
    showToast(t('Фон: {name}', { name: c.name || t('свой фон') }))
  },
  addCustom: (c) =>
    set((s) => {
      const gallery = [c, ...s.gallery.filter((x) => x.path !== c.path)].slice(0, 4)
      writePref('m-wp-gallery', JSON.stringify(gallery))
      writePref('m-wp-custom', JSON.stringify(c))
      writePref('m-wp', 'custom')
      writePref('m-wp-mode', 'fixed')
      showToast(t('Свой фон установлен'))
      return { gallery, custom: c, wpCur: 'custom', wpMode: 'fixed' }
    }),
  removeCustom: (path) =>
    set((s) => {
      const gallery = s.gallery.filter((x) => x.path !== path)
      writePref('m-wp-gallery', JSON.stringify(gallery))
      const wasActive = s.custom && s.custom.path === path
      const custom = wasActive ? gallery[0] || null : s.custom
      if (wasActive) {
        if (custom) writePref('m-wp-custom', JSON.stringify(custom))
        else {
          // 'null' вместо удаления: копия на диске тоже должна забыть картинку (readCustom читает его как «нет»).
          writePref('m-wp-custom', 'null')
          writePref('m-wp', PIXELS)
        }
      }
      return {
        gallery,
        custom,
        wpCur: wasActive && !custom ? PIXELS : s.wpCur,
      }
    }),
  setMode: (m) => {
    writePref('m-wp-mode', m)
    if (m === 'random') {
      const id = ['bg1', 'bg2', 'bg3', 'bg4'][Math.floor(Math.random() * 4)]
      set({ wpMode: m, wpCur: id })
      showToast(t('Фон теперь случайный при каждом запуске'))
    } else {
      set({ wpMode: m })
    }
  },
  toggleAnim: () =>
    set((s) => {
      const v = !s.wpAnimOn
      localStorage.setItem('m-wp-anim', v ? '1' : '0')
      return { wpAnimOn: v }
    }),
}))

/**
 * Выбор фона из копии на диске (lib/prefs): хранилище вебвью пишется лениво, и выход через трей или
 * перезапуск после обновления откатывал последний выбор — свой фон сменялся сценой. Копия на диске
 * побеждает при запуске; выбранное сейчас — `null`, если менять нечего.
 */
export function restoredPick(s: Pick<WallpaperState, 'wpCur' | 'wpMode'>, stored: string | null, custom: CustomWp | null): string | null {
  if (!stored || s.wpMode === 'random') return null
  const cur = notScene(stored === 'custom' ? (custom ? 'custom' : PIXELS) : stored)
  return cur === s.wpCur ? null : cur
}

void hydratePrefs().then(() => {
  const s = useWallpaper.getState()
  const custom = readCustom() || readGallery()[0] || null
  const cur = restoredPick(s, localStorage.getItem('m-wp'), custom)
  if (cur) useWallpaper.setState({ wpCur: cur, custom, gallery: readGallery() })
})
