// Addresses of the Millida API in order of preference. One of them can lie under a DDoS while the other answers.
// The list is the single place to add a third address (and in the core: src-tauri/src/engine/core/api_hosts.rs,
// plus `connect-src` in tauri.conf.json). Only addresses of this list are ever asked: a foreign URL goes through as is.

export const API_ORIGINS = ['https://api.millida.net', 'https://api.millida.trade'] as const

/** Time to the first byte of the answer from an address that is not the last: then the next one is tried. */
export const FIRST_BYTE_MS = 5_000
/** An address that had to take over stays first this long; then the first one is asked again. */
export const REMEMBER_MS = 10 * 60_000

/** Statuses that mean the shield or the edge failed before the service: the next address may answer. */
export const failoverStatus = (status: number): boolean => status === 502 || status === 503 || status === 504 || (status >= 521 && status <= 523)

let takenOver: { index: number; since: number } | null = null

export function resetApiOrigins(): void {
  takenOver = null
}

function activeIndex(now: number): number {
  return takenOver && now - takenOver.since < REMEMBER_MS ? takenOver.index : 0
}

function split(url: string): { index: number; rest: string } | null {
  for (let index = 0; index < API_ORIGINS.length; index++) {
    const origin = API_ORIGINS[index]
    if (!url.startsWith(origin)) continue
    const rest = url.slice(origin.length)
    if (rest === '' || '/?#'.includes(rest[0])) return { index, rest }
  }
  return null
}

export const isApiUrl = (url: string): boolean => split(url) !== null

/** The same address on every origin of the list, the remembered one first. A foreign address stays alone. */
export function apiAlternates(url: string, now = Date.now()): string[] {
  const parts = split(url)
  if (!parts) return [url]
  const first = activeIndex(now)
  const order = [first, ...API_ORIGINS.map((_, i) => i).filter((i) => i !== first)]
  return order.map((i) => API_ORIGINS[i] + parts.rest)
}

function noteSuccess(url: string, now: number): void {
  const parts = split(url)
  if (parts && activeIndex(now) !== parts.index) takenOver = { index: parts.index, since: now }
}

/**
 * fetch to our API with a way round a dead address. It moves on only after a network error, no first byte in
 * `FIRST_BYTE_MS`, or a status of `failoverStatus`; 4xx and a plain 500 are the service's own answer.
 * A caller's own abort is never retried.
 */
export async function apiFetch(
  url: string,
  init?: RequestInit,
  impl: (url: string, init?: RequestInit) => Promise<Response> = (url, init) => fetch(url, init),
  now: () => number = Date.now,
): Promise<Response> {
  const targets = apiAlternates(url, now())
  const last = targets.length - 1
  for (let n = 0; n <= last; n++) {
    const target = targets[n]
    const timer = n < last ? new AbortController() : null
    const wait = timer ? setTimeout(() => timer.abort(), FIRST_BYTE_MS) : null
    const signal = timer && init?.signal ? AbortSignal.any([timer.signal, init.signal]) : (timer?.signal ?? init?.signal)
    try {
      const res = await impl(target, { ...init, signal })
      if (n < last && failoverStatus(res.status)) continue
      if (!failoverStatus(res.status)) noteSuccess(target, now())
      return res
    } catch (e) {
      if (n < last && !init?.signal?.aborted) continue
      throw e
    } finally {
      if (wait) clearTimeout(wait)
    }
  }
  throw new Error('no api address')
}
