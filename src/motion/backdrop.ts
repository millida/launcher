import type { ScreenId } from '../state/ui'
import { useUi } from '../state/ui'
import { focusedTile, onFocusTile } from './focus'
import { after } from './play'
import { colorsOf } from './palette'
import { mountScene, setDusk, showScene, tint } from './scene'
import { useScenes } from '../stage/scenes'
import { LOBBY_WAVE, coverWave, mountWave, setWave, waveOwner } from './wave'

/**
 * Фон — про то, что выбрано. У экрана есть сцена (лобби, «Сборки») — она во всё окно; нет — волна цвета открытой
 * страницы, выбранной плитки или раздела.
 */

const tone = (h: number, s = 42) => [`hsl(${h} ${s}% 42%)`, `hsl(${(h + 32) % 360} ${s}% 44%)`, `hsl(${(h + 330) % 360} ${s}% 46%)`]
const SCREEN: Partial<Record<ScreenId, string[]>> = {
  playhub: tone(158),
  builds: tone(158),
  mods: tone(172),
  servers: tone(262, 48),
  friends: tone(206),
  chat: tone(206),
  premium: tone(42, 50),
  plus: tone(42, 50),
  hosting: tone(140),
  top: tone(24, 46),
}
const PLAIN = tone(220, 34)

/** Рамка летит по ряду — фон не мигает за каждой плиткой, а ждёт, пока она остановится. */
const REST_MS = 180

let host: HTMLElement | null = null
let shown = ''
let page: string | null = null
let cancel: (() => void) | null = null

function paint(key: string, colors: string[], strong = false) {
  if (key === shown) return
  shown = key
  setWave(colors, strong)
}

/** На экране список без сцены: арт под ним в тени с первого экрана. */
let listed = false
/** Насколько лента уехала вверх: от этого глубина тени под плитками. Помним с последней прокрутки: чтение scrollTop при смене экрана считало бы раскладку. */
let depth = 0

export function refreshWave() {
  const win = document.getElementById('win')
  if (win && host && host.parentElement !== win) win.insertBefore(host, win.firstChild)
  const screen = useUi.getState().screen
  const { by, page: open, shade } = useScenes.getState()
  const own = by[screen]
  // «Сборки» ещё собираются: сцена лобби уже про ту же сборку, она просто входит в фокус.
  const under = own ?? (own === undefined && screen === 'playhub' ? by.play : null) ?? null
  const scene = !open ? under : open.src ? open : null
  host?.setAttribute('data-look', open ? 'page' : screen)
  void showScene(scene)
  coverWave(!!scene)
  const list = !!scene && !open && !!shade[screen]
  if (list !== listed) {
    listed = list
    setDusk(list ? 1 : depth, true)
  }
  tint()
  if (screen === 'play') return paint('play', LOBBY_WAVE, true)
  if (waveOwner.colors && waveOwner.id === 's-' + screen) return paint('own:' + waveOwner.colors.join(), waveOwner.colors, true)
  const tile = focusedTile()
  const img = !page && tile && !tile.matches('.ht') ? tile.querySelector<HTMLImageElement>('img') : null
  const src = page ?? (img ? img.currentSrc || img.src : '')
  if (!src) return paint('screen:' + screen, SCREEN[screen] ?? PLAIN)
  if (shown === src) return
  void colorsOf(src).then((c) => {
    const still = page ?? (focusedTile()?.querySelector<HTMLImageElement>('img')?.currentSrc || '')
    if (still === src) paint(src, c)
  })
}

/** Открыта страница с обложкой — фон её цвета, пока страница открыта. */
export function pageWave(src: string | null) {
  page = src || null
  refreshWave()
}

export function initBackdrop() {
  host = document.createElement('div')
  host.id = 'mo-bg'
  host.setAttribute('aria-hidden', 'true')
  mountWave(host)
  mountScene(host)
  useScenes.subscribe(refreshWave)
  document.addEventListener(
    'scroll',
    (e) => {
      const box = e.target
      if (!(box instanceof HTMLElement) || !box.classList.contains('content')) return
      depth = (box.scrollTop - 40) / 320
      if (!listed) setDusk(depth)
    },
    { capture: true, passive: true },
  )
  refreshWave()
  for (const ms of [300, 1200]) after(ms, refreshWave)
  onFocusTile(() => {
    cancel?.()
    cancel = after(REST_MS, refreshWave)
  })
  useUi.subscribe((s, p) => {
    if (s.screen === p.screen) return
    page = null
    depth = 0
    if (!listed) setDusk(0)
    // Экран со своим цветом ставит его после отрисовки.
    refreshWave()
    after(120, refreshWave)
    after(500, refreshWave)
  })
}
