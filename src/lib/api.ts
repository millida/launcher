// UI requests to the Millida API (api.millida.net/v2) and the site addresses. In the app a request goes through the core, which adds
// the token itself. The direct fetch below has no token, it is a fallback for the browser in development. The Modrinth catalog goes through our API (/launcher/mr).
import { hasTauri } from '../ipc/tauri'
import { millidaApi, openUrl, type ApiMarket } from '../ipc/commands'
import { getLocale, getMarket } from '../i18n'
import { hasMillidaSession } from './secure'
import { sellsPaidPacks } from './paidPacks'
import { shortfallMarker } from './money'
import { webviewTimeZone } from './timeZone'
import { DEMO_USER, ECONOMY_SHOWCASE, demoAnswer } from './demo'
import { apiGate, backoffError, isPolledRoute } from './net/backoff'
import { apiFetch } from './net/apiOrigins'
import { siteUrl } from './siteUrl'

// Dev-приложение открыто с http://localhost:5173, а прод по CORS пускает только
// tauri://localhost — прямые запросы (каталог Modrinth, скины в WebGL) падали.
// В dev с localhost ходим через прокси Vite (/papi → api.millida.net).
const DEV_LOCAL =
  import.meta.env.DEV && typeof location !== 'undefined' && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)
// Подмена адреса API через localStorage — только в dev: в релизе запись в
// localStorage (XSS, чужое расширение) иначе увела бы все запросы с токеном.
const API_OVERRIDE = import.meta.env.DEV ? localStorage.getItem('m-api') : null
export const LAUNCHER_API = API_OVERRIDE || (DEV_LOCAL ? '/papi/v2' : 'https://api.millida.net/v2')

/// Modrinth и CurseForge недоступны в России без VPN, поэтому и каталог, и
/// картинки идут через наш API: он же отдаёт их с собственного адреса.
export const MODRINTH_API = LAUNCHER_API + '/launcher/mr'

const SHARED_PREFIXES = [MODRINTH_API + '/', LAUNCHER_API + '/launcher/cf/']

/// Modrinth and CurseForge answers are the same for every player. In the app they go through the core, which sends
/// them without the account token and with a conditional header: only such a request lets the shield cache the answer.
export async function sharedFetch(url: string, init?: RequestInit): Promise<Response> {
  if (!hasTauri() || !SHARED_PREFIXES.some((p) => url.startsWith(p))) return fetch(url, init)
  try {
    const body = await millidaApi(url.slice(LAUNCHER_API.length), 'GET')
    return new Response(JSON.stringify(body ?? null), { status: 200, headers: { 'Content-Type': 'application/json' } })
  } catch (e) {
    const status = /^http (\d{3})$/.exec(String(e))
    return new Response(JSON.stringify({ error: String(e) }), { status: status ? Number(status[1]) : 502 })
  }
}

const MIRRORED_ASSET_HOSTS = [
  'cdn.modrinth.com',
  'edge.forgecdn.net',
  'mediafilez.forgecdn.net',
  'media.forgecdn.net',
]

/// Адрес картинки с заблокированного CDN — через наш API; всё остальное как есть.
export function mirrorAsset(url: string | undefined | null): string | undefined {
  if (!url) return undefined
  let host = ''
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:') return url
    host = parsed.hostname.toLowerCase()
  } catch {
    return url
  }
  if (!MIRRORED_ASSET_HOSTS.includes(host)) return url
  return LAUNCHER_API + '/launcher/dl?url=' + encodeURIComponent(url)
}

// Called at the press, not once at start: the language may be changed meanwhile.
export const plusManageUrl = () => siteUrl('/profile#plus')

export const supportUrl = () => siteUrl('/chats?tab=support')

// No Authorization here: authenticated calls go through the core, which holds
// the token. The plain fetch path is the unauthenticated browser fallback.
export function apiHeaders(): Record<string, string> {
  return { 'Content-Type': 'application/json', ...langHeaders() }
}

export function langHeaders(): Record<string, string> {
  const lang = getLocale()
  const tz = webviewTimeZone()
  return { 'Accept-Language': lang, 'X-Lang': lang, ...(tz ? { 'X-Tz': tz } : {}) }
}

/// The API keeps a separate server rating per market and picks it by header, the
/// same way cobblo.net asks for the English one. The CIS reads the Russian-speaking one. The premium shelf follows the
/// paid-pack market: abroad it holds only the packs of worldwide partners.
export function marketFor(pathname: string): ApiMarket | undefined {
  if (pathname.startsWith('/launcher/premium')) return sellsPaidPacks() ? undefined : 'EN'
  if (!pathname.startsWith('/rating/')) return undefined
  return getMarket() === 'INTL' ? 'EN' : undefined
}

export function hasMillidaAccount(): boolean {
  return hasMillidaSession()
}

/// Signalled by event rather than calling session.ts directly, which would be a circular import.
export const SESSION_EXPIRED_EVENT = 'millida-session-expired'

/**
 * Вход действительно кончился: ядро отвечает ровно `unauthorized` только на 401 продления или
 * без refresh-токена. Раньше хватало этого слова в любом тексте ошибки сервера — и игрока
 * выкидывало на чужой 403 или 5xx с таким словом в сообщении.
 */
export const isUnauthorized = (e: unknown): boolean => /^(error:\s*)?unauthorized$/i.test(String(e).trim())

/**
 * Локальный режим новогоднего события (раздел «Новый год · тест», lib/nyLocal): запросы магазина,
 * сезона и приглашения считает этот ПК, действия на сервер не уходят. Включает тестировщик;
 * флаг читается один раз — раздел перезапускает интерфейс при смене.
 */
const NY_LOCAL_PATHS = /^\/(rubies|launcher\/referrals\/me)(\/|\?|$)/
let nyLocal: boolean | undefined
function nyLocalOn(): boolean {
  if (nyLocal === undefined) {
    try {
      nyLocal = localStorage.getItem('m-ny-local') !== null
    } catch {
      nyLocal = false
    }
  }
  return nyLocal
}

export async function api<T = any>(pathname: string, opts?: RequestInit): Promise<T> {
  if (nyLocalOn() && NY_LOCAL_PATHS.test(pathname))
    return import('./nyLocal').then((m) => m.nyLocalAnswer<T>(pathname, opts, (p) => apiOnce<unknown>(p)))
  const method = ((opts && opts.method) || 'GET').toUpperCase()
  if (!isPolledRoute(pathname, method)) {
    const r = await apiOnce<T>(pathname, opts)
    apiGate.ok(pathname)
    return r
  }
  // Фоновый адрес после ошибки сервера молчит, пока идёт растущая пауза: см. net/backoff.ts.
  const wait = apiGate.wait(pathname)
  if (wait > 0) throw backoffError(wait)
  try {
    const r = await apiOnce<T>(pathname, opts)
    apiGate.ok(pathname)
    return r
  } catch (e) {
    apiGate.fail(pathname, e, Date.now(), method)
    throw e
  }
}

async function apiOnce<T = any>(pathname: string, opts?: RequestInit): Promise<T> {
  // Витрина экономики в dev-приложении (VITE_ECONOMY_SHOWCASE): на проде новых
  // адресов магазина ещё нет, поэтому подменяем их и в Tauri, а не только в
  // браузере — иначе магазин в приложении пустой. Только dev-сборка.
  if (import.meta.env.DEV && ECONOMY_SHOWCASE && !DEMO_USER) {
    const demo = demoAnswer(pathname, opts)
    if (demo) {
      const answer = await demo // сначала ответ: отказ демо не должен висеть без обработчика, пока грузится demoText
      return (await import('./demoText')).localizeDemoAnswer(answer as T)
    }
  }
  if (hasTauri()) {
    let body: unknown
    if (opts && typeof opts.body === 'string') {
      try {
        body = JSON.parse(opts.body)
      } catch {
        body = undefined
      }
    }
    try {
      const method = ((opts && opts.method) || 'GET').toUpperCase()
      const market = marketFor(pathname)
      const lang = getLocale()
      const run = () => millidaApi<T>(pathname, method, body, market, lang, webviewTimeZone() ?? undefined)
      // The core already hedges a hung request on its spare pool; a second copy from here would double the load.
      return await (method === 'GET' ? sharedGet(pathname, (market ?? '') + '|' + (lang ?? ''), run, false) : run())
    } catch (e) {
      if (isUnauthorized(e)) window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT))
      throw e
    }
  }
  // Демо-просмотр в браузере (?preview=user, только dev): подменяем лишь то,
  // что сервер отдаёт вошедшему. Для всего остального ответа нет, и запрос
  // уходит на прод живым — рейтинг, каталог, тарифы и цены остаются настоящими.
  if (import.meta.env.DEV && (DEMO_USER || ECONOMY_SHOWCASE)) {
    const demo = demoAnswer(pathname, opts)
    if (demo) {
      const answer = await demo // сначала ответ: отказ демо не должен висеть без обработчика, пока грузится demoText
      return (await import('./demoText')).localizeDemoAnswer(answer as T)
    }
  }
  const market = marketFor(pathname)
  const lang = getLocale()
  const run = async (): Promise<T> => {
    const r = await apiFetch(LAUNCHER_API + pathname, {
      ...opts,
      headers: {
        ...apiHeaders(),
        ...(market ? { 'X-Market': market } : {}),
        ...((opts && (opts.headers as Record<string, string>)) || {}),
      },
    })
    if (!r.ok) {
      const body = await r.json().catch(() => null)
      const wait = r.headers.get('Retry-After')
      const err = new Error((shortfallMarker(body) ?? 'http ' + r.status) + (wait && (r.status === 429 || r.status === 503) && /^\d{1,6}$/.test(wait) ? '; Retry-After: ' + wait : ''))
      // Код службы (`{code,message}`) — экранам, которые различают ответы по нему, а не по статусу.
      const code = body && typeof (body as { code?: unknown }).code === 'string' ? (body as { code: string }).code : ''
      // SUB_REQUIRED несёт нужный тир подписки (`tier`): экран сразу открывает окно подписки этого тира.
      const tier = body && typeof (body as { tier?: unknown }).tier === 'string' ? (body as { tier: string }).tier : ''
      // PRICE_CHANGED несёт новую цену (`price`): экран ящика показывает её в тосте и обновляет карточку.
      const price = body && typeof (body as { price?: unknown }).price === 'number' ? (body as { price: number }).price : undefined
      throw code ? Object.assign(err, tier ? { code, tier } : { code }, price !== undefined ? { price } : {}) : err
    }
    return r.json()
  }
  return !opts || !opts.method || opts.method.toUpperCase() === 'GET'
    ? opts && opts.headers
      ? hedged(run)
      : sharedGet(pathname, (market ?? '') + '|' + (lang ?? ''), run)
    : run()
}

const SHARED_GET = /^\/(?:hosting|vds)\//
const inflightGets = new Map<string, Promise<unknown>>()
let sessionEpoch = 0

/** A request started under the previous Millida session must never answer a caller of the next one. */
export function forgetSharedGets(): void {
  sessionEpoch++
  inflightGets.clear()
}

// A mutation can finish while an earlier snapshot is still in flight.
export function invalidateSharedGet(pathname: string): void {
  for (const key of inflightGets.keys()) if (key.endsWith('|' + pathname)) inflightGets.delete(key)
}

const sharedRoute = (pathname: string): boolean => SHARED_GET.test(pathname) || isPolledRoute(pathname, 'GET')

/** Each waiting caller keeps an answer of its own: one shared object would let one screen's edit leak into another. */
const ownCopy = <T,>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T))

/**
 * Хостинг: список и карточка сервера просят одни и те же адреса из нескольких мест сразу (родной экран,
 * экран с сайта, прогрев при наведении). Пока первый запрос в пути, остальные ждут его ответ, а не шлют свой.
 * Background routes join the same way: a catch-up after a reconnect fires several listeners of one address
 * at once, and a fixed-rate poll would otherwise stack a new request on top of a hung one.
 */
export function sharedGet<T>(pathname: string, variant: string, run: () => Promise<T>, hedge = true): Promise<T> {
  const send = () => (hedge ? hedged(run) : run())
  if (!sharedRoute(pathname)) return send()
  const key = sessionEpoch + '|' + variant + '|' + pathname
  const live = inflightGets.get(key)
  if (live) return (live as Promise<T>).then(ownCopy)
  const p = send().finally(() => {
    if (inflightGets.get(key) === p) inflightGets.delete(key)
  })
  inflightGets.set(key, p)
  return p
}

/** Через сколько без ответа уходит второй такой же запрос. */
export const HEDGE_AFTER_MS = 6_000

/**
 * Запрос на чтение, который не зависает из-за одного зависшего соединения:
 * нет ответа за 6 с — уходит второй такой же, берём первый успешный. Щит
 * перед API (12.10.2026) подвешивал примерно каждое 6–10-е соединение на
 * 1–18 с: списки висели на скелетах, а в «Добавить моды» не появлялись версии
 * и кнопка «Выбрать» оставалась выключенной. Быстрая ошибка возвращается
 * сразу, как раньше; повторяются только GET.
 */
export function hedged<T>(run: () => Promise<T>, afterMs = HEDGE_AFTER_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let done = false
    let pending = 0
    let timer = 0
    const start = () => {
      pending++
      run().then(
        (v) => {
          if (done) return
          done = true
          clearTimeout(timer)
          resolve(v)
        },
        (e) => {
          pending--
          if (done || pending > 0) return
          done = true
          clearTimeout(timer)
          reject(e)
        },
      )
    }
    timer = setTimeout(() => {
      if (!done) start()
    }, afterMs) as unknown as number
    start()
  })
}

export function openExt(u: string) {
  if (hasTauri()) openUrl(u)
  else window.open(u, '_blank')
}
