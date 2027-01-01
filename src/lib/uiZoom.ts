import { isLinuxDesktop, webkit } from './linuxWebkit'
import { hasTauri } from '../ipc/tauri'
import type { TextScale } from './a11y'
import '../styles/pixel/ui-zoom.css'

/// The whole interface scales, not only the text: most sizes in the launcher are in px,
/// so a bigger font alone would overflow every button.
/// In the app the webview itself is zoomed, like Ctrl+ in a browser: the viewport shrinks in CSS pixels
/// and every 100vw/100vh layout reflows into the window. CSS `zoom` on the root multiplies those units
/// instead, so the window grew a horizontal scrollbar; it stays only for the browser preview, where
/// --ui-zoom divides the window box back.
/// The zoom never shrinks the layout below the window's own minimum size: past that the lobby and the
/// play bar get cut off, so a small window gets as much of the chosen size as fits.
/// Kept out of the startup bundle: at 100% nothing here runs.
const LAYOUT_MIN_W = 980
const LAYOUT_MIN_H = 640

export function fittedZoom(scale: TextScale, windowW: number, windowH: number): number {
  const want = scale / 100
  if (want <= 1 || windowW <= 0 || windowH <= 0) return 1
  const fit = Math.min(windowW / LAYOUT_MIN_W, windowH / LAYOUT_MIN_H)
  // Down, never to the nearest: rounded up, the viewport lands at 639 px and the lobby hides what it keeps at 640.
  return Math.floor(Math.max(1, Math.min(want, fit)) * 100 + 1e-6) / 100
}

/// Own copy of a11y's list: importing it would tie this chunk to the startup one. The test keeps them equal.
export const ZOOM_SCALES: readonly TextScale[] = [100, 115, 130, 150]

/// A size that gives no more than the one before it has nothing to offer in this window.
export function usefulScales(windowW: number, windowH: number): TextScale[] {
  const fit = hasTauri() && isLinuxDesktop() && webkit() ? stableWebkitZoom : fittedZoom
  return ZOOM_SCALES.filter((s, i) => i === 0 || fit(s, windowW, windowH) > fit(ZOOM_SCALES[i - 1]!, windowW, windowH))
}

let applied = 1
let pageZoomed = false

/// The window in CSS pixels as it is at 100%.
export const windowBox = (): { w: number; h: number } => {
  const k = pageZoomed ? 1 : applied
  return { w: window.innerWidth * k, h: window.innerHeight * k }
}

/// The lobby grows with the window by steps (lobby.css: 1.3 from 1800 px, 1.6 from 2400). Zooming the webview takes the
/// window below those steps, so a bigger interface made the lobby smaller. The step follows the real window here, as
/// far as it fits, and never drops under the size the lobby has at 100%.
export function lobbyZoom(windowW: number, windowH: number, zoom: number): { panels: number; left: number } {
  const step = windowW >= 2400 ? 1.6 : windowW >= 1800 ? 1.3 : 1
  const w = windowW / zoom
  const h = windowH / zoom
  const panels = Math.max(1, step / zoom, Math.min(step, w / 1200, h / 650))
  // The left column is 0.78 of the panels and needs 941 px of height at its own size.
  return { panels, left: Math.max(0.68, (step * 0.78) / zoom, Math.min(panels * 0.78, h / 941)) }
}

const CW_STEP = 20
/// Window padding and scrollbar of the screen area in the layout without a side panel: there the steps equal the window's.
const CW_PADDING = 46

/// Steps of html[data-cw] the screen area is below; scripts/content-width-css.mjs rounds its thresholds the same way.
export function contentSteps(width: number): string {
  const out: number[] = []
  for (let n = 500; n <= 1400; n += CW_STEP) if (width + CW_PADDING <= n) out.push(n)
  return out.join(' ')
}

/// A scrollbar appearing after a reflow must not flip the step back and forth.
const CW_SLACK = 12
let watching: ResizeObserver | null = null
let lookAgain: ReturnType<typeof setTimeout> | undefined
let lastWidth = -1

function unwatchContent() {
  watching?.disconnect()
  watching = null
  clearTimeout(lookAgain)
  lastWidth = -1
  delete document.documentElement.dataset.cw
}

function watchContent() {
  if (watching || typeof ResizeObserver === 'undefined') return
  const el = document.querySelector('.content')
  if (!el) {
    clearTimeout(lookAgain)
    lookAgain = setTimeout(watchContent, 400)
    return
  }
  watching = new ResizeObserver((entries) => {
    if (!el.isConnected) {
      unwatchContent()
      watchContent()
      return
    }
    const width = entries[entries.length - 1]!.contentRect.width
    if (width <= 0 || Math.abs(width - lastWidth) <= CW_SLACK) return
    lastWidth = width
    const steps = contentSteps(width)
    if (document.documentElement.dataset.cw !== steps) document.documentElement.dataset.cw = steps
  })
  watching.observe(el)
}

function mark(zoom: number, box: { w: number; h: number }) {
  applied = zoom
  const root = document.documentElement
  if (zoom === 1) {
    delete root.dataset.uiZoom
    root.style.removeProperty('--lobby-z')
    root.style.removeProperty('--lobby-left-z')
    unwatchContent()
    return
  }
  const z = lobbyZoom(box.w, box.h, zoom)
  // На каждом кадре ресайза — только то, что поменялось: запись в корень пересчитывает стили всего окна.
  const put = (name: string, value: string) => root.style.getPropertyValue(name) !== value && root.style.setProperty(name, value)
  if (root.dataset.uiZoom !== String(zoom)) root.dataset.uiZoom = String(zoom)
  put('--lobby-z', z.panels.toFixed(3))
  put('--lobby-left-z', z.left.toFixed(3))
  watchContent()
}

export function stableWebkitZoom(scale: TextScale, width: number, height: number): number {
  const max = fittedZoom(scale, width, height)
  return ZOOM_SCALES.reduce<number>((best, step) => step / 100 <= max ? step / 100 : best, 1)
}

let zoomPending: Promise<unknown> = Promise.resolve()

function zoomWebview(scale: TextScale) {
  zoomPending = zoomPending
    .then(async () => {
      const box = windowBox()
      const fit = isLinuxDesktop() && webkit() ? stableWebkitZoom : fittedZoom
      const next = fit(scale, box.w, box.h)
      if (next !== applied) {
        const m = await import('@tauri-apps/api/webview')
        await m.getCurrentWebview().setZoom(next)
      }
      mark(next, box)
    })
    .catch((e) => console.warn('[a11y] webview zoom', e))
}

function zoomPage(scale: TextScale) {
  pageZoomed = true
  const root = document.documentElement
  const box = windowBox()
  const z = fittedZoom(scale, box.w, box.h)
  root.style.setProperty('zoom', z === 1 ? '' : String(z))
  root.style.setProperty('--ui-zoom', String(z))
  mark(z, box)
}

let resizeWatched = false

export function applyUiZoom(scale: TextScale, current: () => TextScale) {
  if (hasTauri()) zoomWebview(scale)
  else zoomPage(scale)
  if (resizeWatched) return
  resizeWatched = true
  let frame = 0
  window.addEventListener('resize', () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => applyUiZoom(current(), current))
  })
}
