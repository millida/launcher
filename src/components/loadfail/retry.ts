export const RETRY_FIRST_S = 5
export const RETRY_MAX_S = 60
export const RETRY_FORGET_MS = 3 * 60_000

/** Every player who saw a screen fail during an outage saw it fail at the same moment; a spread keeps their retries apart. */
export const RETRY_SPREAD = 0.5

export const retryDelaySec = (attempt: number, random: () => number = Math.random): number =>
  Math.round(Math.min(RETRY_MAX_S, RETRY_FIRST_S * 2 ** Math.max(0, Math.floor(attempt))) * (1 + RETRY_SPREAD * random()))

const attempts = new Map<string, { attempt: number; at: number }>()

export function rememberAttempt(key: string | undefined, attempt: number, now = Date.now()) {
  if (key) attempts.set(key, { attempt, at: now })
}

export function recallAttempt(key: string | undefined, now = Date.now()): number {
  if (!key) return 0
  const seen = attempts.get(key)
  if (!seen || now - seen.at >= RETRY_FORGET_MS) return 0
  return seen.attempt
}
