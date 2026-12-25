// Usage statistics: collects events in a queue (localStorage, key m-telemetry-queue) and sends them in a batch every 5 minutes
// to api.millida.net/v2/launcher/telemetry. Also a "in lobby / in game" pulse to /launcher/heartbeat. What exactly is sent and how to turn it off:
// TELEMETRY.md in the root. The switch is m-telemetry-off in localStorage. The install id (a random UUID) is stored here too.
import { hasTauri } from '../ipc/tauri'
import { appVersion, deviceSpecs, diskKind, millidaApi, realtimeBeat, rememberBeat, rememberInstallId, setGameTelemetry } from '../ipc/commands'
import { LAUNCHER_API, apiHeaders } from './api'
import { apiGate, createBackoff } from './net/backoff'
import { detectGpu } from './gpu'
import { errorCode, scrubText } from './telemetryPrivacy'
import { classifyError, type ErrorKind } from './errorKind'
import { readPref, writePref } from './prefs'
import { noted } from './noted'
import { apiFetch } from './net/apiOrigins'
import { awakeInterval } from './renderGate'

export type TelemetryEventType =
  | 'app_start'
  | 'app_exit'
  | 'game_launch'
  | 'game_exit'
  | 'game_crash'
  | 'build_create'
  | 'build_import'
  | 'build_delete'
  | 'content_install'
  | 'content_update'
  | 'modpack_install'
  | 'screen_view'
  | 'server_join'
  | 'skin_apply'
  | 'account_link'
  | 'hosting_open'
  | 'hosting_create'
  | 'pvp_client_open'
  | 'hosting_action'
  | 'rating_open'
  | 'store_open'
  | 'pack_buy_click'
  | 'pack_picker_open'
  | 'pack_bought'
  | 'pay_step_open'
  | 'pay_step_done'
  | 'pay_item_open'
  | 'pay_item_done'
  | 'pay_qr_open'
  | 'pay_wallet_note'
  | 'afford_notice_shown'
  | 'afford_notice_click'
  | 'ui_click'
  | 'impression'
  | 'catalog_search'
  | 'catalog_install'
  | 'mode_open'
  | 'purchase_start'
  | 'purchase_result'
  | 'feedback_send'
  | 'update_applied'
  | 'error'
  | 'perf'
  | 'lag_detected'
  | 'lag_fixed'
  | 'crash_guard'
  | 'mods_set'

interface QueuedEvent {
  type: TelemetryEventType
  data?: Record<string, string | number | boolean>
  durationMs?: number
  ok?: boolean
  /// Когда событие случилось (мс): очередь уходит пачкой раз в 5 минут или
  /// на следующем запуске, и время приёма сервером — не время события.
  at?: number
  /// Версия, которая событие записала: очередь переживает обновление.
  appVersion?: string
}

interface Device {
  installId: string
  sessionId: string
  os: string
  osVersion?: string
  arch?: string
  appVersion: string
  locale?: string
  timezone?: string
  cpu?: string
  cpuCores?: number
  cpuThreads?: number
  ramMb?: number
  gpu?: string
  screen?: string
  buildsCount?: number
  modsCount?: number
}

const ID_KEY = 'm-install-id'
const OPT_OUT_KEY = 'm-telemetry-off'
const QUEUE_KEY = 'm-telemetry-queue'
const FORGET_KEY = 'm-telemetry-forget'
/** Какой набор модов уже отправлен (lib/modsSet.ts): стирается вместе со статистикой. */
export const MODS_SET_KEY = 'm-mods-set'
const FLUSH_MS = 300_000
const MAX_QUEUE = 200
const TELEMETRY_PATH = '/launcher/telemetry'
/** After a failed batch the next one waits at least a timer period, doubling up to this. */
export const TELEMETRY_PAUSE_CAP_MS = 30 * 60_000
const BEAT_MIN_MS = 40_000

let device: Device | null = null
let inventory: { buildsCount: number; modsCount: number } | null = null
let queue: QueuedEvent[] = []
let loaded = false
/// События, записанные до того, как ядро назвало версию: получат её в initDevice.
let unstamped: QueuedEvent[] = []
let flushing: Promise<void> | null = null
let flushAgain = false
const sendRetry = createBackoff({ baseMs: FLUSH_MS, capMs: TELEMETRY_PAUSE_CAP_MS })
let pausedUntil = 0
let inited = false
let exitTracked = false
let exitEvent: QueuedEvent | null = null
let timer: ReturnType<typeof setInterval> | null = null
let started = 0
let lastBeatAt = 0
let lastBeatStatus: 'idle' | 'playing' | null = null

/// Окно оверлея — та же страница под другим хэшем и с тем же localStorage:
/// его запись очереди затирала очередь главного окна, а само оно её не отправляет.
function isOverlayWindow(): boolean {
  try {
    return typeof location !== 'undefined' && location.hash.replace('#', '').split('?')[0] === 'overlay'
  } catch {
    return false
  }
}

function saveQueue() {
  try {
    if (queue.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(queue.slice(-MAX_QUEUE)))
    else localStorage.removeItem(QUEUE_KEY)
  } catch {}
}

/// Сохранённая очередь читается один раз и до первой записи: раньше track()
/// до initTelemetry перезаписывал её своими событиями, а init склеивал
/// сохранённое с памятью — и те же события уходили дважды.
function ensureLoaded() {
  if (loaded) return
  loaded = true
  try {
    const raw = localStorage.getItem(QUEUE_KEY)
    if (!raw) return
    const saved = JSON.parse(raw)
    if (Array.isArray(saved))
      queue = saved
        .filter((e) => e && typeof e.type === 'string')
        .slice(-MAX_QUEUE)
        .concat(queue)
  } catch {}
}

function uuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return 'i' + Math.random().toString(36).slice(2) + Date.now().toString(36)
}

export function telemetryEnabled(): boolean {
  try {
    return localStorage.getItem(OPT_OUT_KEY) !== '1'
  } catch {
    return true
  }
}

/** Мод в игре читает выключатель из файла, который пишет лаунчер: держим их вместе. */
function syncGame(on: boolean) {
  if (!hasTauri()) return
  try {
    void Promise.resolve(setGameTelemetry(on)).catch(() => {})
  } catch {}
}

function forgetPending(): boolean {
  try {
    return localStorage.getItem(FORGET_KEY) === '1'
  } catch {
    return false
  }
}

function setForgetPending(pending: boolean) {
  try {
    if (pending) localStorage.setItem(FORGET_KEY, '1')
    else localStorage.removeItem(FORGET_KEY)
  } catch (e) {
    noted('telemetry-forget')(e)
  }
}

async function postForget(body: { installId: string }): Promise<void> {
  if (hasTauri()) {
    await millidaApi('/launcher/telemetry/forget', 'POST', body)
    return
  }
  const res = await apiFetch(LAUNCHER_API + '/launcher/telemetry/forget', {
    method: 'POST',
    headers: apiHeaders(),
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new Error(`forget answered ${res.status}`)
}

/// Waits for a batch already in flight, or it would land after the server forgot the install.
/// A failed request stays pending and is retried on the next start, so being offline at the
/// moment of the switch does not leave the data on the server.
export async function forgetSentTelemetry(): Promise<void> {
  if (!forgetPending() || telemetryEnabled()) return
  await (flushing ?? Promise.resolve())
  try {
    await postForget({ installId: installId() })
    if (!telemetryEnabled()) setForgetPending(false)
  } catch (e) {
    noted('telemetry-forget')(e)
  }
}

export function setTelemetryEnabled(on: boolean) {
  writePref(OPT_OUT_KEY, on ? '0' : '1')
  syncGame(on)
  setForgetPending(!on)
  if (!on) {
    queue = []
    unstamped = []
    saveQueue()
    try {
      localStorage.removeItem(MODS_SET_KEY)
    } catch (e) {
      noted('mods-set')(e)
    }
    void forgetSentTelemetry()
  }
}

export function installId(): string {
  try {
    const cur = localStorage.getItem(ID_KEY)
    if (cur) return cur
    const next = uuid()
    localStorage.setItem(ID_KEY, next)
    return next
  } catch {
    return uuid()
  }
}

function fallbackOs(): string {
  const ua = navigator.userAgent.toLowerCase()
  if (ua.includes('win')) return 'windows'
  if (ua.includes('mac')) return 'macos'
  return 'linux'
}

async function initDevice(): Promise<Device> {
  if (device) return device
  const base: Device = {
    installId: installId(),
    sessionId: uuid(),
    os: fallbackOs(),
    appVersion: '0.0.0',
    locale: navigator.language?.slice(0, 16),
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone?.slice(0, 64),
    screen: `${window.screen?.width || 0}x${window.screen?.height || 0}`,
    gpu: detectGpu(),
  }
  if (hasTauri()) {
    if (telemetryEnabled()) void Promise.resolve(rememberInstallId(base.installId)).catch(() => {})
    try {
      base.appVersion = await appVersion()
    } catch {}
    try {
      const s = await deviceSpecs()
      base.os = s.os || base.os
      base.osVersion = s.os_version || undefined
      base.arch = s.arch || undefined
      base.cpu = s.cpu || undefined
      base.cpuCores = s.cpu_cores || undefined
      base.cpuThreads = s.cpu_threads || undefined
      base.ramMb = s.ram_mb || undefined
    } catch {}
  }
  if (inventory) {
    base.buildsCount = inventory.buildsCount
    base.modsCount = inventory.modsCount
  }
  device = base
  for (const e of unstamped) e.appVersion = base.appVersion
  unstamped = []
  return base
}

export function setInventory(buildsCount: number, modsCount: number) {
  inventory = { buildsCount, modsCount }
  if (!device) return
  device.buildsCount = buildsCount
  device.modsCount = modsCount
}

/// The collector still expects the appearance fields; the launcher has a single
/// dark look now, so they are constant.
const APPEARANCE = { themePack: '', themeMode: 'dark' } as const

/// Sent through the core (reqwest) rather than fetch: the webview origin tauri://localhost is
/// blocked by CORS.
function hasLicense(): boolean {
  try {
    const list: unknown = JSON.parse(localStorage.getItem('m-accounts') || '[]')
    return Array.isArray(list) && list.some((a) => !!a && (a as { kind?: unknown }).kind === 'microsoft')
  } catch {
    return false
  }
}

async function send(events: QueuedEvent[]): Promise<void> {
  const dev = await initDevice()
  const layout = readPref('m-layout', 'lobby') === 'classic' ? 'classic' : 'lobby'
  const payload = { device: { ...dev, ...APPEARANCE, layout, license: hasLicense() }, events }
  if (hasTauri()) {
    await millidaApi(TELEMETRY_PATH, 'POST', payload)
    return
  }
  const res = await apiFetch(LAUNCHER_API + TELEMETRY_PATH, {
    method: 'POST',
    headers: apiHeaders(),
    body: JSON.stringify(payload),
    keepalive: events.length <= 20,
  })
  if (!res.ok) throw new Error('http ' + res.status)
}

const sendPaused = (): boolean => Date.now() < pausedUntil || apiGate.wait(TELEMETRY_PATH) > 0

const trimQueue = () => {
  if (queue.length > MAX_QUEUE) queue = queue.slice(queue.length - MAX_QUEUE)
}

async function flushOnce(): Promise<void> {
  ensureLoaded()
  if (!telemetryEnabled() || queue.length === 0 || sendPaused()) return
  const batch = queue.slice(0, 100)
  try {
    await send(batch)
    sendRetry.ok()
    pausedUntil = 0
    apiGate.ok(TELEMETRY_PATH)
    // Убираем именно отправленные: пока шёл запрос, очередь могла подрезаться.
    const sent = new Set(batch)
    queue = queue.filter((e) => !sent.has(e))
  } catch (e) {
    pausedUntil = Date.now() + sendRetry.fail(e)
    apiGate.fail(TELEMETRY_PATH, e)
  }
  trimQueue()
  saveQueue()
}

/// Одна отправка за раз: таймер, скрытие окна, выход и переполнение очереди
/// звали её одновременно — одна пачка уходила дважды, а потом дважды
/// отрезалась от очереди и терялись чужие события. Вызов во время отправки
/// просит ещё один круг после неё.
export function flushTelemetry(): Promise<void> {
  if (flushing) {
    flushAgain = true
    return flushing
  }
  flushing = (async () => {
    try {
      do {
        flushAgain = false
        await flushOnce()
      } while (flushAgain && queue.length > 0 && telemetryEnabled() && !sendPaused())
    } finally {
      flushing = null
    }
  })()
  return flushing
}

export type LiveBeatPayload = {
  installId: string
  status: 'idle' | 'playing'
  os?: string
  appVersion?: string
  locale?: string
  timezone?: string
  build?: string
  mc?: string
  server?: string
}

/** The launcher heartbeat body, or null when telemetry is off or a beat was sent too recently. */
export async function liveBeatPayload(
  status: 'idle' | 'playing',
  meta?: { build?: string | null; mc?: string | null; server?: string | null },
  force = false,
): Promise<LiveBeatPayload | null> {
  if (!telemetryEnabled()) return null
  const now = Date.now()
  if (!force && status === lastBeatStatus && now - lastBeatAt < BEAT_MIN_MS) return null
  lastBeatAt = now
  lastBeatStatus = status
  return liveBeatBody(status, meta)
}

async function liveBeatBody(
  status: 'idle' | 'playing',
  meta?: { build?: string | null; mc?: string | null; server?: string | null },
): Promise<LiveBeatPayload> {
  const dev = await initDevice()
  return {
    installId: dev.installId,
    status,
    os: dev.os,
    appVersion: dev.appVersion,
    locale: dev.locale,
    timezone: dev.timezone,
    build: (meta && meta.build) || undefined,
    mc: (meta && meta.mc) || undefined,
    server: (meta && meta.server) || undefined,
  }
}

/** A signed-in page reports online through the socket, which dies with the window: the core repeats this beat instead. */
export async function rememberLiveBeat(
  status: 'idle' | 'playing',
  meta?: { build?: string | null; mc?: string | null; server?: string | null },
): Promise<void> {
  if (!hasTauri() || !telemetryEnabled()) return
  await rememberBeat('/launcher/heartbeat', await liveBeatBody(status, meta))
}

/** What the socket token names this launcher by; the install id stays home when telemetry is off. */
export async function realtimeClientInfo(): Promise<{ installId: string | null; version: string; os: string }> {
  const dev = await initDevice()
  return { installId: telemetryEnabled() ? dev.installId : null, version: dev.appVersion, os: dev.os }
}

/** The core's socket carries the state on a change and keeps the launcher online without beats; false: send it over HTTP. */
async function socketBeat(body: LiveBeatPayload): Promise<boolean> {
  let outcome: Awaited<ReturnType<typeof realtimeBeat>>
  try {
    outcome = await realtimeBeat(body)
  } catch {
    return false
  }
  if (outcome === 'http') return false
  void Promise.resolve(rememberBeat('/launcher/heartbeat', body)).catch(noted('telemetry-beat'))
  return true
}

export async function liveBeat(
  status: 'idle' | 'playing',
  meta?: { build?: string | null; mc?: string | null; server?: string | null },
  force = false,
): Promise<void> {
  if (hasTauri() && telemetryEnabled() && (await socketBeat(await liveBeatBody(status, meta)))) return
  const payload = await liveBeatPayload(status, meta, force)
  if (!payload) return
  if (hasTauri()) {
    void Promise.resolve(rememberBeat('/launcher/heartbeat', payload)).catch(noted('telemetry-beat'))
    // Ядерный вызов идёт мимо api(), поэтому затвор паузы после ошибки (net/backoff.ts) здесь свой.
    if (apiGate.wait('/launcher/heartbeat') > 0) return
    try {
      await millidaApi('/launcher/heartbeat', 'POST', payload)
      apiGate.ok('/launcher/heartbeat')
    } catch (e) {
      apiGate.fail('/launcher/heartbeat', e)
    }
    return
  }
  try {
    await apiFetch(LAUNCHER_API + '/launcher/heartbeat', {
      method: 'POST',
      headers: apiHeaders(),
      body: JSON.stringify(payload),
    })
  } catch {}
}

export function track(
  type: TelemetryEventType,
  data?: Record<string, string | number | boolean>,
  extra?: { durationMs?: number; ok?: boolean },
) {
  push(type, data, extra)
}

function push(
  type: TelemetryEventType,
  data?: Record<string, string | number | boolean>,
  extra?: { durationMs?: number; ok?: boolean },
): QueuedEvent | null {
  if (!telemetryEnabled() || isOverlayWindow()) return null
  ensureLoaded()
  // Домашняя папка и токены в любом текстовом поле (коды ошибок, пути) не уходят наружу.
  if (data)
    data = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, typeof v === 'string' ? scrubText(v) : v]))
  const ev: QueuedEvent = { type, data, durationMs: extra?.durationMs, ok: extra?.ok, at: Date.now() }
  if (device) ev.appVersion = device.appVersion
  else unstamped.push(ev)
  queue.push(ev)
  // A full queue drops its oldest events while sending is paused: a burst per event would hit an ailing API.
  trimQueue()
  saveQueue()
  if (queue.length >= MAX_QUEUE) void flushTelemetry()
  return ev
}

const DISK_KEY = 'm-disk-kind'

/// SSD or hard disk under the games folder, once per launcher version: slow launches on a spinning disk
/// look the same as slow launches on a bad network until the disk is told apart. The core reads the drive
/// itself (no admin rights); only the word goes out.
export async function reportDiskKind(): Promise<void> {
  if (!hasTauri() || !telemetryEnabled() || isOverlayWindow()) return
  try {
    const dev = await initDevice()
    if (localStorage.getItem(DISK_KEY)?.startsWith(dev.appVersion + ':')) return
    const kind = await diskKind()
    localStorage.setItem(DISK_KEY, dev.appVersion + ':' + kind)
    track('perf', { what: 'disk', kind })
  } catch (e) {
    // The core may not answer (a browser, an old core): the report is skipped, the reason is kept for the console.
    console.warn('[telemetry] disk kind was not reported', e)
  }
}

const EXIT_SURVIVED_MS = 1500

/// Выход из лаунчера — одно событие на запуск страницы. Зовётся из pagehide,
/// beforeunload, выхода из трея и перед установкой обновления.
export function trackAppExit(opts?: { maybeCancelled?: boolean; flush?: boolean }) {
  if (exitTracked || !started) return
  const seconds = Math.round((Date.now() - started) / 1000)
  const ev = push('app_exit', {}, { durationMs: seconds * 1000 })
  if (!ev) return
  exitTracked = true
  exitEvent = ev
  if (opts?.flush !== false) void flushTelemetry()
  if (!opts?.maybeCancelled) return
  // beforeunload срабатывает и на переход, который navguard потом отменяет
  // (ссылка без target в описании мода): окно живёт дальше. Если страница
  // пережила полторы секунды — выхода не было, событие забираем назад.
  setTimeout(cancelAppExit, EXIT_SURVIVED_MS)
}

/// Выхода не случилось (установка обновления сорвалась, переход отменён):
/// ещё не отправленный app_exit забираем.
export function cancelAppExit() {
  const ev = exitEvent
  if (!ev || !queue.includes(ev)) return
  queue = queue.filter((e) => e !== ev)
  exitEvent = null
  exitTracked = false
  saveQueue()
}

export function trackTimed(type: TelemetryEventType, startedAt: number, data?: Record<string, string | number | boolean>, ok = true) {
  track(type, data, { durationMs: Math.max(0, Math.round(performance.now() - startedAt)), ok })
}

const FAILURE_REPEAT_MS = 60_000
const failureSeen = new Map<string, number>()

// Ожидаемое состояние, а не сбой: игрок отменил или сессия кончилась.
const EXPECTED_FAILURE = /\bunauthorized\b|\bhttp 401\b|не авторизован/i

/// Сбой сценария одним событием `error {where, code, kind}`: текст без путей и
/// токенов, класс — из classifyError. Одинаковый where+code чаще раза в минуту
/// не пишется. Отмена и истёкшая сессия — не сбой.
export function trackFailure(
  where: string,
  err: unknown,
  extra?: Record<string, string | number | boolean | null | undefined>,
): ErrorKind | null {
  const text = errText(err)
  const kind = classifyError(text)
  if (kind === 'cancelled' || EXPECTED_FAILURE.test(text)) return null
  if (!telemetryEnabled()) return kind
  const code = errorCode(text)
  const key = where + '\n' + code
  const now = Date.now()
  const last = failureSeen.get(key)
  if (last !== undefined && now - last < FAILURE_REPEAT_MS) return kind
  failureSeen.set(key, now)
  const data: Record<string, string | number | boolean> = { where, code, kind }
  if (extra) for (const [k, v] of Object.entries(extra)) if (v !== null && v !== undefined && v !== '') data[k] = v
  track('error', data, { ok: false })
  return kind
}

function errText(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  if (err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string')
    return (err as { message: string }).message
  try {
    return JSON.stringify(err) ?? String(err)
  } catch {
    return String(err)
  }
}

/// Только для тестов: чистое состояние модуля.
export function __resetTelemetryForTests() {
  queue = []
  loaded = false
  unstamped = []
  flushing = null
  flushAgain = false
  sendRetry.ok()
  pausedUntil = 0
  apiGate.ok(TELEMETRY_PATH)
  inited = false
  exitTracked = false
  exitEvent = null
  started = 0
  device = null
  failureSeen.clear()
}

/// `reopened`: the page is a rebuilt window of a launcher that kept running (tray, game), not
/// a start of the launcher. It is counted apart, so the start dashboards and the cold-start
/// timing are not mixed with the opening of an already warm core.
export async function initTelemetry(bootMs: number, reopened = false): Promise<void> {
  // Отказ, сделанный до появления файла настроек, переезжает в него один раз.
  try {
    if (!isOverlayWindow() && localStorage.getItem(OPT_OUT_KEY) === '1') writePref(OPT_OUT_KEY, '1')
  } catch (e) {
    console.warn('[telemetry] the old opt-out was not moved to the settings file', e)
  }
  if (!isOverlayWindow()) syncGame(telemetryEnabled())
  if (!isOverlayWindow()) void forgetSentTelemetry()
  if (!telemetryEnabled() || inited || isOverlayWindow()) return
  // Один раз на страницу: повторный вызов вешал бы ещё один слушатель выхода.
  inited = true
  started = Date.now()
  ensureLoaded()
  await initDevice()
  if (reopened) track('perf', { what: 'window_reopen' }, { durationMs: Math.round(bootMs) })
  else track('app_start', {}, { durationMs: Math.round(bootMs) })
  void liveBeat('idle', undefined, true)
  void reportDiskKind()
  if (timer === null) {
    timer = awakeInterval(() => void flushTelemetry(), FLUSH_MS, 6 * FLUSH_MS)
  }
  // Раньше app_exit писался на каждый beforeunload, а тот срабатывает и на
  // отменённые navguard переходы — отсюда по нескольку app_exit в пачке.
  // beforeunload только записывает (на диск, уйдёт при следующем запуске, если
  // окно правда закрылось), отправка — на pagehide.
  window.addEventListener('beforeunload', () => trackAppExit({ maybeCancelled: true, flush: false }))
  window.addEventListener('pagehide', () => {
    trackAppExit()
    void flushTelemetry()
  })
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void flushTelemetry()
  })
  void flushTelemetry()
}
