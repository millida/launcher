// Паузы после ошибок для фоновых опросов. 28.11.2026 api.millida.net полтора часа отвечал 503, а лаунчеры
// повторяли запросы каждые 1–3 с без нарастания и разброса: щит увидел это как HTTP-флуд. Здесь пауза растёт
// вдвое до потолка, берёт полный случайный разброс, не короче Retry-After сервера и сбрасывается после успеха.

export const BACKOFF_BASE_MS = 3_000
export const BACKOFF_CAP_MS = 120_000
/** Сколько ждать по Retry-After самое большее: чужое число не должно заморозить опрос навсегда. */
export const RETRY_AFTER_MAX_MS = 300_000

export interface BackoffOptions {
  baseMs?: number
  capMs?: number
  /** Названное сервером время ожидания: пауза не бывает короче. */
  retryAfterMs?: number | null
  random?: () => number
}

/**
 * Пауза перед следующей попыткой после `failures`-й подряд ошибки (1 — первая).
 * Потолок разброса удваивается: base, 2·base, 4·base… до capMs; внутри него пауза случайная
 * (full jitter), но не короче половины базовой, чтобы повтор не уходил почти сразу.
 */
export function backoffDelayMs(failures: number, opts: BackoffOptions = {}): number {
  const base = opts.baseMs ?? BACKOFF_BASE_MS
  const cap = opts.capMs ?? BACKOFF_CAP_MS
  const random = opts.random ?? Math.random
  const n = Math.max(1, Math.floor(failures) || 1)
  const ceiling = Math.min(cap, base * 2 ** Math.min(n - 1, 30))
  const jittered = Math.max(Math.round(Math.min(base, ceiling) / 2), Math.round(random() * ceiling))
  const server = Math.min(RETRY_AFTER_MAX_MS, Math.max(0, opts.retryAfterMs ?? 0))
  return Math.max(jittered, server)
}

const RETRY_AFTER = /;\s*Retry-After:\s*(\d{1,6})/i

/** Ядро кладёт ожидание сервера в текст ошибки («; Retry-After: 30»), как и в Rust-циклах. */
export function retryAfterFrom(err: unknown): number | null {
  const m = RETRY_AFTER.exec(err instanceof Error ? err.message : String(err))
  if (!m) return null
  const sec = Number(m[1])
  return Number.isFinite(sec) ? Math.min(RETRY_AFTER_MAX_MS, sec * 1000) : null
}

const errorText = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(/^error:\s*/i, '').trim()

const STATUS = /^http (\d{3})\b\s*:?\s*/i
const RETRY_AFTER_TAIL = /;\s*Retry-After:\s*\d{1,6}\s*$/i

/**
 * A bare 403 is the shield's own page: every 403 of the service carries its reason as text.
 * A meaningful 4xx (404 of `/party`, 400, 409 with a reason) and a sign-out are answers, not trouble.
 */
export function isServerTrouble(err: unknown): boolean {
  const text = errorText(err)
  if (/^unauthorized$/i.test(text)) return false
  if (/refresh-unavailable/i.test(text)) return true
  const status = STATUS.exec(text)
  // Unknown text without a status: an extra pause is cheaper than a storm.
  if (!status) return true
  const code = Number(status[1])
  if (code >= 500 || code === 429 || code === 408) return true
  return code === 403 && !text.slice(status[0].length).replace(RETRY_AFTER_TAIL, '').trim()
}

const NETWORK = /нет связи|error sending request|connection (?:refused|reset|closed|aborted)|timed out|deadline has elapsed|failed to fetch|networkerror|load failed/i
const NO_ROUTE = /dns|failed to lookup|resolve|os error (?:10050|10051|10065|11001|11004)|network is unreachable|no route to host|failed to fetch|networkerror|load failed/i

export function isNoInternet(err: unknown): boolean {
  const text = errorText(err)
  return NETWORK.test(text) && NO_ROUTE.test(text)
}

const BACKOFF_TEXT = /^backoff: retry in \d+s$/i

export const backoffError = (waitMs: number): Error => new Error('backoff: retry in ' + Math.ceil(waitMs / 1000) + 's')

export const isBackoffError = (err: unknown): boolean => BACKOFF_TEXT.test(errorText(err))

export interface Backoff {
  /** Ошибка: сколько ждать до следующей попытки. */
  fail: (err?: unknown) => number
  /** Успех: счётчик в ноль. */
  ok: () => void
  failures: () => number
}

export function createBackoff(opts: Omit<BackoffOptions, 'retryAfterMs'> = {}): Backoff {
  let failures = 0
  return {
    fail: (err) => {
      failures++
      return backoffDelayMs(failures, { ...opts, retryAfterMs: retryAfterFrom(err) })
    },
    ok: () => {
      failures = 0
    },
    failures: () => failures,
  }
}

/** Фоновые адреса, которые лаунчер опрашивает сам. Пользовательские действия сюда не входят. */
const POLLED_ROUTES = new Set([
  '/friends/call/poll',
  '/friends/poll',
  '/friends/presence/heartbeat',
  '/cosmetics/duo/poll',
  '/cosmetics/equipped',
  '/cosmetics/owned',
  '/launcher/heartbeat',
  '/launcher/plus',
  '/rubies/balance',
  '/rubies/shards',
  '/party',
  '/party/shared',
  '/realtime/token',
  '/launcher/telemetry',
  '/launcher/promo',
  '/rubies/daily/active',
])

export const isPolledRoute = (pathname: string): boolean => POLLED_ROUTES.has(pathname.split('?')[0]!)

export type Outage = 'offline' | 'down'

/** A single failed poll is a blip: the bar appears only when background routes keep failing. */
export const OUTAGE_AFTER_FAILURES = 2

export interface Gate {
  /** Секунд до разрешения запроса или 0, если можно слать. */
  wait: (pathname: string, now?: number) => number
  fail: (pathname: string, err: unknown, now?: number) => void
  ok: (pathname: string) => void
  outage: () => Outage | null
  subscribe: (listener: () => void) => () => void
}

/**
 * Общий затвор на запросы фоновых адресов: после ошибки тот же адрес не уходит в сеть, пока не кончится пауза.
 * Так любой цикл поверх api() (даже с фиксированным интервалом) не бьёт больного сервера чаще, чем растущая пауза.
 */
export function createGate(random: () => number = Math.random): Gate {
  const state = new Map<string, { until: number; backoff: Backoff }>()
  const listeners = new Set<() => void>()
  const key = (p: string) => p.split('?')[0]!
  let failuresInRow = 0
  let lastKind: Outage | null = null
  let shown: Outage | null = null
  const publish = () => {
    const next = failuresInRow >= OUTAGE_AFTER_FAILURES ? lastKind : null
    if (next === shown) return
    shown = next
    for (const listener of [...listeners]) listener()
  }
  return {
    wait: (pathname, now = Date.now()) => {
      const s = state.get(key(pathname))
      return s && s.until > now ? s.until - now : 0
    },
    fail: (pathname, err, now = Date.now()) => {
      if (!isPolledRoute(pathname) || !isServerTrouble(err)) return
      const k = key(pathname)
      let s = state.get(k)
      if (!s) state.set(k, (s = { until: 0, backoff: createBackoff({ random }) }))
      s.until = now + s.backoff.fail(err)
      failuresInRow++
      lastKind = isNoInternet(err) ? 'offline' : 'down'
      publish()
    },
    ok: (pathname) => {
      state.delete(key(pathname))
      failuresInRow = 0
      lastKind = null
      publish()
    },
    outage: () => shown,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export const apiGate: Gate = createGate()
