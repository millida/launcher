// Паузы после ошибок для фоновых опросов. 28.11.2026 api.millida.net полтора часа отвечал 503, а лаунчеры
// повторяли запросы каждые 1–3 с без нарастания и разброса: щит увидел это как HTTP-флуд. Здесь пауза растёт
// вдвое до потолка, берёт полный случайный разброс, не короче Retry-After сервера и сбрасывается после успеха.

export const BACKOFF_BASE_MS = 3_000
export const BACKOFF_CAP_MS = 120_000
/** Сколько ждать по Retry-After самое большее: чужое число не должно заморозить опрос навсегда. */
export const RETRY_AFTER_MAX_MS = 300_000
/** Every launcher hit by one 503 hears the same Retry-After; without a spread they would all return in the same second. */
export const RETRY_AFTER_SPREAD = 0.2
/** No answer from the service at all for this long is an outage, not a blip: background traffic drops to rare probes. */
export const RARE_AFTER_MS = 5 * 60_000
export const RARE_FLOOR_MS = 2 * 60_000
export const RARE_CAP_MS = 10 * 60_000
/** After an outage the first answer reopens the other routes somewhere inside this window, not all in one tick. */
export const RECOVERY_SPREAD_MS = 30_000

export interface BackoffOptions {
  /** The request's own rhythm. A retry never comes sooner than the next regular attempt would. */
  baseMs?: number
  capMs?: number
  /** Названное сервером время ожидания: пауза не бывает короче. */
  retryAfterMs?: number | null
  /** How long the service as a whole has gone without a single answer. */
  troubleForMs?: number
  random?: () => number
}

/**
 * Пауза перед следующей попыткой после `failures`-й подряд ошибки (1 — первая).
 *
 * The window starts at [base, 2·base] and doubles up to the cap; the pause is uniform inside it. Its floor is the
 * request's own rhythm, so a failed beat waits for its next slot and an ailing API is never asked more often than a
 * healthy one (28.11.2026: retries sooner than the regular cadence raised the load by 1.4–1.7×). A long outage moves
 * every request into the rare window. Retry-After raises the pause, with a spread of its own.
 */
export function backoffDelayMs(failures: number, opts: BackoffOptions = {}): number {
  const random = opts.random ?? Math.random
  const n = Math.max(1, Math.floor(failures) || 1)
  const rare = (opts.troubleForMs ?? 0) >= RARE_AFTER_MS
  const base = Math.max(1, opts.baseMs ?? BACKOFF_BASE_MS)
  const floor = rare ? Math.max(base, RARE_FLOOR_MS) : base
  const cap = Math.max(opts.capMs ?? BACKOFF_CAP_MS, 2 * floor, rare ? RARE_CAP_MS : 0)
  const ceiling = rare ? cap : Math.min(cap, floor * 2 ** Math.min(n, 30))
  const jittered = floor + random() * (ceiling - floor)
  const asked = Math.min(RETRY_AFTER_MAX_MS, Math.max(0, opts.retryAfterMs ?? 0))
  const server = asked > 0 ? asked * (1 + RETRY_AFTER_SPREAD * random()) : 0
  return Math.round(Math.max(jittered, server))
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

/** How long the gate asked to wait, in ms; 0 — this is not the gate's refusal. */
export const heldForMs = (err: unknown): number => (isBackoffError(err) ? Number(/\d+/.exec(errorText(err))?.[0] ?? 0) * 1000 : 0)

export interface Backoff {
  /** Ошибка: сколько ждать до следующей попытки. */
  fail: (err?: unknown) => number
  /** Успех: счётчик в ноль. */
  ok: () => void
  failures: () => number
}

export function createBackoff(opts: Omit<BackoffOptions, 'retryAfterMs' | 'troubleForMs'> = {}): Backoff {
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

interface BackgroundRoute {
  method: 'GET' | 'POST'
  path: RegExp
  /** The regular rhythm of the loop that asks it: after a failure the route stays shut at least this long. */
  everyMs: number
}

const exact = (path: string) => new RegExp('^' + path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$')
const route = (method: BackgroundRoute['method'], path: string | RegExp, everyMs: number): BackgroundRoute => ({
  method,
  path: typeof path === 'string' ? exact(path) : path,
  everyMs,
})

/**
 * Фоновые адреса, которые лаунчер опрашивает сам. Пользовательские действия сюда не входят.
 * The method is part of the route: a chat thread is read in the background, while a POST to the same address sends
 * a message and must never wait behind a pause.
 */
const BACKGROUND_ROUTES: readonly BackgroundRoute[] = [
  route('GET', '/friends/poll', 20_000),
  route('GET', '/friends/call/poll', 20_000),
  route('POST', '/friends/presence/heartbeat', 45_000),
  route('POST', '/launcher/heartbeat', 40_000),
  route('POST', '/launcher/telemetry', 300_000),
  route('GET', '/realtime/token', 60_000),
  route('POST', '/rubies/daily/active', 30_000),
  route('GET', '/launcher/promo', 180_000),
  route('GET', '/mod/server-events', 900_000),
  route('GET', '/cosmetics/duo/poll', 15_000),
  route('POST', '/cosmetics/equipped', 15_000),
  route('GET', '/cosmetics/owned', 15_000),
  route('GET', '/launcher/plus', 15_000),
  route('GET', '/rubies/balance', 15_000),
  route('GET', '/rubies/shards', 15_000),
  route('GET', '/rubies/gifts', 15_000),
  route('GET', '/rubies/play-chests', 60_000),
  route('GET', '/rubies/daily', 15_000),
  route('GET', '/rubies/chests', 15_000),
  route('GET', '/party', 15_000),
  route('GET', '/party/shared', 15_000),
  route('GET', '/party/lfg', 10_000),
  route('GET', '/party/lfg/requests', 10_000),
  route('GET', '/friends', 20_000),
  route('GET', '/friends/requests', 20_000),
  route('GET', '/friends/rooms', 20_000),
  route('GET', '/rating/servers', 15_000),
  route('GET', '/cosmetics/catalog', 15_000),
  route('GET', /^\/friends\/chat\/[^/]+$/, 10_000),
  route('GET', /^\/friends\/rooms\/[^/]+\/chat$/, 10_000),
  route('POST', /^\/(?:party|friends\/rooms\/[^/]+)\/voice\/beat$/, 15_000),
  route('POST', '/friends/stats', 600_000),
  route('POST', '/hosting/auth-fallback/claim', 50_000),
  route('GET', '/hosting/servers/me', 20_000),
  route('GET', '/hosting/played-servers', 30_000),
  route('GET', /^\/hosting\/servers\/[^/]+(?:\/stats|\/online)?$/, 10_000),
]

const routeKey = (pathname: string): string => pathname.split('?')[0]!

/** Without a method any method of the route matches: the core's own beats name only the address. */
function backgroundRoute(pathname: string, method?: string): BackgroundRoute | undefined {
  const path = routeKey(pathname)
  const verb = method?.toUpperCase()
  return BACKGROUND_ROUTES.find((r) => (!verb || r.method === verb) && r.path.test(path))
}

export const isPolledRoute = (pathname: string, method?: string): boolean => !!backgroundRoute(pathname, method)

export type Outage = 'offline' | 'down'

/** A single failed poll is a blip: the bar appears only when background routes keep failing. */
export const OUTAGE_AFTER_FAILURES = 2

export interface Gate {
  /** Миллисекунд до разрешения запроса или 0, если можно слать. */
  wait: (pathname: string, now?: number) => number
  fail: (pathname: string, err: unknown, now?: number, method?: string) => void
  ok: (pathname: string, now?: number) => void
  outage: () => Outage | null
  /** How long background routes have kept failing with no answer of the service in between; 0 while it answers. */
  troubleForMs: (now?: number) => number
  subscribe: (listener: () => void) => () => void
}

/**
 * Общий затвор на запросы фоновых адресов: после ошибки тот же адрес не уходит в сеть, пока не кончится пауза.
 * Так любой цикл поверх api() (даже с фиксированным интервалом) не бьёт больного сервера чаще, чем растущая пауза.
 */
export function createGate(random: () => number = () => Math.random()): Gate {
  const state = new Map<string, { until: number; failures: number }>()
  const listeners = new Set<() => void>()
  let failuresInRow = 0
  let troubleSince: number | null = null
  let lastKind: Outage | null = null
  let shown: Outage | null = null
  const publish = () => {
    const next = failuresInRow >= OUTAGE_AFTER_FAILURES ? lastKind : null
    if (next === shown) return
    shown = next
    for (const listener of [...listeners]) listener()
  }
  const troubleFor = (now: number) => (troubleSince === null ? 0 : Math.max(0, now - troubleSince))
  return {
    wait: (pathname, now = Date.now()) => {
      const s = state.get(routeKey(pathname))
      return s && s.until > now ? s.until - now : 0
    },
    fail: (pathname, err, now = Date.now(), method) => {
      const bg = backgroundRoute(pathname, method)
      if (!bg || !isServerTrouble(err)) return
      const k = routeKey(pathname)
      const s = state.get(k) ?? { until: 0, failures: 0 }
      s.failures++
      if (troubleSince === null) troubleSince = now
      s.until =
        now +
        backoffDelayMs(s.failures, { baseMs: bg.everyMs, retryAfterMs: retryAfterFrom(err), troubleForMs: troubleFor(now), random })
      state.set(k, s)
      failuresInRow++
      lastKind = isNoInternet(err) ? 'offline' : 'down'
      publish()
    },
    ok: (pathname, now = Date.now()) => {
      state.delete(routeKey(pathname))
      // Waits of the rare window run to ten minutes; the service is back, but every route coming back in the same
      // tick would be a wave of its own, so each one is pulled in to a random point of a short window.
      if (troubleFor(now) >= RARE_AFTER_MS) {
        for (const s of state.values()) s.until = Math.min(s.until, now + Math.round(random() * RECOVERY_SPREAD_MS))
      }
      troubleSince = null
      failuresInRow = 0
      lastKind = null
      publish()
    },
    outage: () => shown,
    troubleForMs: (now = Date.now()) => troubleFor(now),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}

export const apiGate: Gate = createGate()
