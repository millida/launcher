// The lists the launcher asks for by itself. It starts together with the computer, often before the network is up:
// half of the «no connection» records of friends and servers fall into the first 30 seconds (23.12.2026).
import { classifyError, type ErrorKind } from './errorKind'
import { createBackoff, heldForMs, isBackoffError } from './net/backoff'

/** The player is told, and the statistics hear of it, only when this many attempts in a row have failed. */
export const QUIET_ATTEMPTS = 3
const BASE_MS = 3_000
const CAP_MS = 300_000
const MAX_RETRIES = 10

const PASSING: ReadonlySet<ErrorKind> = new Set(['network_dns', 'network_timeout', 'network_reset', 'network_other', 'http_5xx', 'rate_limited'])
/** Worth asking again by itself: the network, the service or a pause it named. A refusal (4xx) will not change. */
export const passing = (err: unknown): boolean => {
  const text = err instanceof Error ? err.message : String(err)
  return isBackoffError(text) || PASSING.has(classifyError(text))
}

export interface QuietRetry {
  /** An attempt failed. `true` — it will be repeated and nobody needs to know yet. */
  fail(err: unknown): boolean
  /** An attempt succeeded, or a newer request took its place. */
  stop(): void
}

export interface QuietDeps {
  setTimer: (run: () => void, ms: number) => unknown
  clearTimer: (id: unknown) => void
  onOnline: (run: () => void) => () => void
}

const browser: QuietDeps = {
  setTimer: (run, ms) => window.setTimeout(run, ms),
  clearTimer: (id) => window.clearTimeout(id as number),
  onOnline: (run) => {
    window.addEventListener('online', run)
    return () => window.removeEventListener('online', run)
  },
}

/** Repeats `again` after a passing failure: with a growing pause, and at once when the network comes back. */
export function quietRetry(again: () => void, deps: QuietDeps = browser): QuietRetry {
  const backoff = createBackoff({ baseMs: BASE_MS, capMs: CAP_MS })
  let timer: unknown = null
  let offOnline: (() => void) | null = null
  const disarm = () => {
    if (timer !== null) deps.clearTimer(timer)
    timer = null
    offOnline?.()
    offOnline = null
  }
  const run = () => {
    disarm()
    again()
  }
  return {
    fail(err) {
      disarm()
      if (!passing(err)) {
        backoff.ok()
        return false
      }
      // Our own gate turned the request away: the service was not asked, so this is not one more failure. It is
      // asked when the pause the gate named is over. Counted as failures, two minutes of a busy service became
      // «Сервер занят» on the screen and half of all error records (27.12.2026).
      const held = heldForMs(err)
      if (held) {
        offOnline = deps.onOnline(run)
        timer = deps.setTimer(run, held)
        return backoff.failures() < QUIET_ATTEMPTS
      }
      const pause = backoff.fail(err)
      // The network coming back is worth an attempt even after the timers have given up.
      offOnline = deps.onOnline(run)
      if (backoff.failures() <= MAX_RETRIES) timer = deps.setTimer(run, pause)
      return backoff.failures() < QUIET_ATTEMPTS
    },
    stop() {
      disarm()
      backoff.ok()
    },
  }
}
