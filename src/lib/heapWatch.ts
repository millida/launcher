// Looks at the memory the launcher window uses once a minute. A window that fills up or grows while nobody touches it
// writes an event to statistics (telemetry.ts), if statistics are on. Loaded after the first screen (App.tsx).
import { track } from './telemetry'
import { heapEventDue, idleEventDue } from './heapPressure'
import { awakeInterval, untouchedMs } from './renderGate'

/// Chromium-only: the heap the UI holds and the ceiling the renderer dies at.
interface HeapInfo {
  usedJSHeapSize: number
  jsHeapSizeLimit: number
}

const SAMPLE_MS = 60_000
/** Память росла как раз в окне, которого никто не видит (24.12.2026: до 3 ГБ), поэтому замер идёт и там, но реже. */
const AWAY_SAMPLE_MS = 5 * 60_000
const MB = 1024 * 1024

function heap(): HeapInfo | null {
  const m = (performance as unknown as { memory?: HeapInfo }).memory
  if (!m || !m.jsHeapSizeLimit) return null
  return m
}

let sampleTimer: ReturnType<typeof setInterval> | null = null

export function watchHeap(tester = false): void {
  if (sampleTimer || !heap()) return
  let lastAt = Date.now()
  let highSent = false
  let idleAt = Date.now()
  let grownSent = false
  sampleTimer = awakeInterval(() => {
    const m = heap()
    if (!m) return
    const usedMb = Math.round(m.usedJSHeapSize / MB)
    const limitMb = Math.round(m.jsHeapSizeLimit / MB)
    const pct = Math.round((m.usedJSHeapSize / m.jsHeapSizeLimit) * 100)
    const idleMs = untouchedMs()
    const say = (level: string) =>
      track('perf', { what: 'memory', level, usedMb, limitMb, pct, upMin: Math.round(performance.now() / 60000), idleMin: Math.round(idleMs / 60000) })
    // Its own clock: the hourly sample must keep coming on time, 2.27.1 is compared by it.
    const idle = idleEventDue({ usedMb, idleMs, msSinceIdleReport: Date.now() - idleAt, grownSent, tester })
    if (idle) {
      if (idle === 'grown') grownSent = true
      idleAt = Date.now()
      say(idle)
    }
    const due = heapEventDue(pct, Date.now() - lastAt, highSent)
    if (!due) return
    if (due === 'high') highSent = true
    lastAt = Date.now()
    say(due)
  }, SAMPLE_MS, AWAY_SAMPLE_MS)
}
