import { track } from './telemetry'

/** The player opens the window full screen or moves its edge in the first seconds. */
const SETTLED_MS = 15_000

let sent = false

/**
 * The size of the launcher window in points of the page, once per start. A scale of 125–150 % in Windows makes a
 * usual window about 600 points high, and the screens that do not fit there are not seen in any other number.
 */
export function noteWindowSize(): void {
  if (sent) return
  sent = true
  setTimeout(() => {
    if (!innerWidth || !innerHeight) return
    track('perf', { what: 'window', w: Math.round(innerWidth), h: Math.round(innerHeight), dpr: Math.round((devicePixelRatio || 1) * 100) / 100 })
  }, SETTLED_MS)
}
