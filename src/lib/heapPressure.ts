const HIGH_PCT = 70
const ROUTINE_MS = 3_600_000
/** A healthy window holds 40-120 MB however long it stands: more than this is something piling up. */
const GROWN_MB = 300
const IDLE_EVERY_MS = 600_000

/**
 * Whether a heap sample is worth a telemetry event. A heap close to the ceiling
 * is reported once — that is the state the render process dies in, and it is the
 * only way to tell a leak in the UI from a machine that ran out of memory on its
 * own. Everything else is a slow routine sample, enough to see a session grow.
 */
export function heapEventDue(pct: number, msSinceLast: number, highSent: boolean): 'high' | 'routine' | null {
  if (pct >= HIGH_PCT && !highSent) return 'high'
  if (msSinceLast >= ROUTINE_MS) return 'routine'
  return null
}

export interface IdleSample {
  usedMb: number
  /** How long nobody has touched the window. */
  idleMs: number
  msSinceIdleReport: number
  grownSent: boolean
  /** Test builds report every ten minutes of standing idle, everyone else only a window that has grown. */
  tester: boolean
}

/**
 * The leak of December 2026 lived in a window nobody touched: 38 MB at the 61st minute, 3 GB at the 80th.
 * The hourly sample sees it too late or not at all, so a grown window says so once, and test builds
 * draw the whole curve. Asked from the once-a-minute sample: no timer of its own.
 */
export function idleEventDue(s: IdleSample): 'grown' | 'idle' | null {
  if (s.usedMb >= GROWN_MB && !s.grownSent) return 'grown'
  if (s.tester && s.idleMs >= IDLE_EVERY_MS && s.msSinceIdleReport >= IDLE_EVERY_MS) return 'idle'
  return null
}
