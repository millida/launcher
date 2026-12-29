import { deviceSpecs } from '../ipc/commands'
import { useUi } from '../state/ui'
import type { ScreenId } from '../state/ui'
import { webviewGpu } from './deviceTier'
import { keepSmooth, renderLive } from './renderGate'
import { track } from './telemetry'

/**
 * Linux: how many frames a second the window gets in the lobby and in the shop, next to how it is drawn
 * (src-tauri/src/linux_window.rs). A report «two frames a second in the shop» comes without a card, a driver or a
 * session, and none of them can be guessed from here. Once per screen and session, five seconds of an active window.
 */
const SCREENS: readonly ScreenId[] = ['play', 'rubies']
const SETTLE_MS = 4000
export const MEASURE_MS = 5000

export interface Pace {
  fps: number
  worstMs: number
}

const last = new Map<ScreenId, Pace>()

/** Frames between the first and the last stamp; null — too few to say anything. */
export function paceOf(stamps: readonly number[]): Pace | null {
  if (stamps.length < 2) return null
  const span = stamps[stamps.length - 1]! - stamps[0]!
  if (span <= 0) return null
  let worst = 0
  for (let i = 1; i < stamps.length; i++) worst = Math.max(worst, stamps[i]! - stamps[i - 1]!)
  return { fps: Math.round(((stamps.length - 1) * 10_000) / span) / 10, worstMs: Math.round(worst) }
}

/** Lines for the support report. */
export const linuxPaces = (): string => [...last].map(([s, p]) => `${s === 'rubies' ? 'магазин' : 'лобби'} ${p.fps} к/с, худший кадр ${p.worstMs} мс`).join(' · ')

/** Whether a frame is wanted right now: an unfocused or covered window is held still on purpose. */
const active = (screen: ScreenId) => useUi.getState().screen === screen && renderLive() && document.hasFocus()

function measure(screen: ScreenId, done: (p: Pace | null) => void): void {
  const stamps: number[] = []
  // Without hands on the mouse the window draws half the frames on purpose; that is not what is asked here.
  const release = keepSmooth()
  const finish = (p: Pace | null) => {
    release()
    done(p)
  }
  const tick = (now: number) => {
    if (!active(screen)) return finish(null)
    stamps.push(now)
    if (now - stamps[0]! < MEASURE_MS) requestAnimationFrame(tick)
    else finish(paceOf(stamps))
  }
  requestAnimationFrame(tick)
}

let started = false

export function watchLinuxWindow(): void {
  if (started) return
  started = true
  let timer = 0
  const enter = (screen: ScreenId) => {
    window.clearTimeout(timer)
    if (!SCREENS.includes(screen) || last.has(screen)) return
    timer = window.setTimeout(() => {
      if (!active(screen)) return
      measure(screen, (pace) => {
        if (!pace || last.has(screen)) return
        last.set(screen, pace)
        void deviceSpecs()
          .then((s) => track('perf', { what: 'linux_window', screen, ...pace, gpu: webviewGpu(), view: s.window ?? '' }))
          .catch(() => {})
      })
    }, SETTLE_MS)
  }
  enter(useUi.getState().screen)
  // A measurement dropped because the person looked away starts over when they come back.
  window.addEventListener('focus', () => enter(useUi.getState().screen))
  useUi.subscribe((next, prev) => {
    if (next.screen !== prev.screen) enter(next.screen)
  })
}
