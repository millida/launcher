// Оплата хостинга и комнаты при нехватке баланса: пополнение с намерением, окно оплаты, ожидание покупки.
// Покупку доводит служба (намерение пополнения), лаунчер ничего не покупает второй раз: он ждёт, пока
// пополнение оплатят, находит готовый сервер и ставит на него то, что намерение не несёт (версию, карту, сборку).
import { create } from 'zustand'
import { useEffect } from 'react'
import { api } from './api'
import { liveInterval } from './liveInterval'
import { startPay } from './nyPay'
import { openPaymentUrl } from './openPayment'
import { closePayQr } from './payQr'
import { siteUrl } from './siteUrl'
import { track } from './telemetry'
import { paidNewServer, planReached, topupPhase, type HostIntent, type HostIntentKind, type ListedServer, type TopupPay } from './hostingPay'
import { showToast } from '../state/ui'
import { t } from '../i18n'

/** Что лаунчер ставит на новый сервер сам, когда служба его создала: в намерении едет только тариф. */
export interface AfterCreate {
  /** Название сервера: намерение его не несёт, служба даёт имя по нику. */
  name?: string
  version?: string
  install?: { path: string; body: Record<string, unknown> }
}

/** Какое окно ждёт оплату: мастер комнат, «Новый сервер» или «Сменить тариф». */
export type HostPayFrom = 'rooms' | 'hosting-new' | 'hosting-plan'

export interface HostPay {
  topupId: string
  kind: HostIntentKind
  from: HostPayFrom
  amountMinor: number
  currency: 'RUB' | 'USD'
  checkoutUrl: string
  /** Новый сервер: какие серверы были до оплаты. Первый другой — оплаченный. */
  known: string[]
  /** Смена тарифа: какой сервер и на какой тариф. */
  serverId?: string
  planCode?: string
  after?: AfterCreate
  at: number
}

/** pay — ждём оплату; making — оплачено, служба создаёт; ready — готово; late — служба не успела, сервер появится сам. */
export type HostPayPhase = 'pay' | 'making' | 'ready' | 'failed' | 'late'

interface HostPayState {
  pay: HostPay | null
  phase: HostPayPhase
  server: ListedServer | null
  /** Версия или содержимое на готовый сервер не встали: сервер есть, поставить можно в панели. */
  setupError: unknown
  paidAt: number
}

export const useHostPay = create<HostPayState>(() => ({ pay: null, phase: 'pay', server: null, setupError: null, paidAt: 0 }))

const KEY = 'm-host-pay'
const POLL_MS = 3_000
/** Ссылка СБП живёт ~16 минут, страница оплаты дольше: дальше не ждём, оплата дойдёт и без окна. */
const PAY_WAIT_MS = 30 * 60_000
/** Служба исполняет намерения раз в 30 с: пять минут после оплаты без сервера — он появится в списке сам. */
const MAKE_WAIT_MS = 5 * 60_000

const save = (p: HostPay) => {
  try {
    localStorage.setItem(KEY, JSON.stringify(p))
  } catch {}
}
const drop = () => {
  try {
    localStorage.removeItem(KEY)
  } catch {}
}
function read(): HostPay | null {
  try {
    const p = JSON.parse(localStorage.getItem(KEY) || 'null') as HostPay | null
    if (!p || typeof p.topupId !== 'string' || typeof p.at !== 'number' || !Array.isArray(p.known)) return null
    return Date.now() - p.at < PAY_WAIT_MS + MAKE_WAIT_MS ? p : null
  } catch {
    return null
  }
}

async function listServers(): Promise<ListedServer[]> {
  const l = await api<unknown>('/hosting/servers/me')
  if (!Array.isArray(l)) throw new Error('hosting: no server list')
  return l.filter((s): s is ListedServer => !!s && typeof (s as ListedServer).id === 'string')
}

/** Версия и содержимое на только что созданный сервер. Сервер уже оплачен: отказ здесь не повод покупать заново. */
export async function setupServer(id: string, after?: AfterCreate): Promise<unknown> {
  if (!after) return null
  const base = '/hosting/servers/' + encodeURIComponent(id)
  if (after.name) await api(base + '/name', { method: 'PATCH', body: JSON.stringify({ name: after.name }) }).catch(() => {})
  if (after.version) await api(base + '/core', { method: 'PATCH', body: JSON.stringify({ version: after.version }) }).catch(() => {})
  if (!after.install) return null
  return api(base + after.install.path, { method: 'POST', body: JSON.stringify(after.install.body) }).then(
    () => null,
    (e: unknown) => e ?? new Error('install'),
  )
}

let stop: (() => void) | null = null
let ticking = false
/** Сколько окон каждого вида показывают ожидание сами. */
const watchers: Record<HostPayFrom, number> = { rooms: 0, 'hosting-new': 0, 'hosting-plan': 0 }

function end(phase: HostPayPhase, server: ListedServer | null = null, setupError: unknown = null) {
  stop?.()
  stop = null
  const p = useHostPay.getState().pay
  drop()
  if (p) closePayQr(p.topupId)
  useHostPay.setState({ phase, server, setupError })
  if (p && !watchers[p.from]) away(p, phase)
}

/** Окно оплаты закрыли, а покупка закончилась: одна строка, и всё сброшено. */
function away(p: HostPay, phase: HostPayPhase) {
  if (phase === 'failed') showToast(t('Оплата не прошла'), 'error')
  else if (phase === 'ready') showToast(p.kind === 'hosting-plan' ? t('Тариф изменён') : t('Сервер создан'), 'ok')
  else if (phase === 'late') showToast(t('Сервер создаётся'), 'ok')
  clearHostPay()
}

async function tick() {
  const s = useHostPay.getState()
  const p = s.pay
  if (!p) {
    stop?.()
    stop = null
    return
  }
  if (ticking || s.phase === 'ready' || s.phase === 'failed' || s.phase === 'late') return
  ticking = true
  try {
    if (s.phase === 'pay') {
      if (Date.now() - p.at > PAY_WAIT_MS) return end('failed')
      const st = await api<{ status?: unknown }>('/core/wallet/topups/' + encodeURIComponent(p.topupId) + '/status')
      const phase = topupPhase(st?.status)
      if (phase === 'failed') return end('failed')
      if (phase === 'pending') return
      closePayQr(p.topupId)
      track('pay_step_done', { where: p.from, kind: p.kind })
      useHostPay.setState({ phase: 'making', paidAt: Date.now() })
    }
    const list = await listServers()
    const got = p.kind === 'hosting-new' ? paidNewServer(list, p.known) : planReached(list, p.serverId || '', p.planCode || '')
    if (got) {
      const err = p.kind === 'hosting-new' ? await setupServer(got.id, p.after) : null
      return end('ready', got, err)
    }
    if (Date.now() - (useHostPay.getState().paidAt || Date.now()) > MAKE_WAIT_MS) end('late')
  } catch {
    // Сеть моргнула: следующий тик спросит снова.
  } finally {
    ticking = false
  }
}

function watch() {
  if (stop) return
  stop = liveInterval(() => void tick(), POLL_MS)
  void tick()
}

/** Открыть оплату ещё раз: QR СБП в окне лаунчера, иначе страница оплаты в браузере. */
export async function openHostPay(): Promise<'qr' | 'browser' | false> {
  const p = useHostPay.getState().pay
  if (!p) return false
  if (p.currency !== 'RUB') return openPaymentUrl(p.checkoutUrl) ? 'browser' : false
  return startPay({ status: 'topup', kind: p.kind, topupId: p.topupId, checkoutUrl: p.checkoutUrl, amountKopecks: p.amountMinor, missingKopecks: p.amountMinor })
}

/**
 * Не хватает денег: пополнение на недостающее с намерением (тот же `POST /core/wallet/topup`, что у сайта), и сразу
 * оплата. Бросает, если служба не завела пополнение — тогда остаётся прежний путь.
 */
export async function beginHostPay(o: { intent: HostIntent; pay: TopupPay; from: HostPayFrom; after?: AfterCreate }): Promise<'qr' | 'browser' | false> {
  // Список до оплаты — чтобы потом узнать новый сервер. Без него не платим: иначе не отличить новый от старого.
  const known = o.intent.kind === 'hosting-new' ? (await listServers()).map((s) => s.id) : []
  const res = await api<{ topupId?: unknown }>('/core/wallet/topup', {
    method: 'POST',
    body: JSON.stringify({ amountKopecks: o.pay.amountMinor, currency: o.pay.currency, intent: o.intent }),
  })
  const topupId = typeof res?.topupId === 'string' ? res.topupId : ''
  if (!topupId) throw new Error('topup: no id')
  stop?.()
  stop = null
  const pay: HostPay = {
    topupId,
    kind: o.intent.kind,
    from: o.from,
    amountMinor: o.pay.amountMinor,
    currency: o.pay.currency,
    checkoutUrl: siteUrl('/checkout/topup/' + encodeURIComponent(topupId)),
    known,
    ...(o.intent.kind === 'hosting-plan' ? { serverId: o.intent.ref, planCode: String(o.intent.meta.code ?? '') } : {}),
    ...(o.after ? { after: o.after } : {}),
    at: Date.now(),
  }
  save(pay)
  useHostPay.setState({ pay, phase: 'pay', server: null, setupError: null, paidAt: 0 })
  track('pay_step_open', { where: o.from, kind: o.intent.kind, kopecks: o.pay.amountMinor })
  watch()
  return openHostPay()
}

/** «Отменить» на ожидании: окно забывает оплату. Если её всё же проведут, служба доведёт покупку сама. */
export function cancelHostPay() {
  const p = useHostPay.getState().pay
  stop?.()
  stop = null
  drop()
  if (p) closePayQr(p.topupId)
  clearHostPay()
}

export const clearHostPay = () => useHostPay.setState({ pay: null, phase: 'pay', server: null, setupError: null, paidAt: 0 })

/** Ожидание переживает закрытие окна и перезапуск: окно, открытое снова, показывает ту же оплату, а не выбор заново. */
function resume(from: HostPayFrom) {
  const cur = useHostPay.getState().pay
  if (cur) {
    if (cur.from === from) watch()
    return
  }
  const p = read()
  if (!p || p.from !== from) return
  useHostPay.setState({ pay: p, phase: 'pay', server: null, setupError: null, paidAt: 0 })
  watch()
}

/** Окно показывает ожидание само: пока держит, итог не уходит тостом. Возвращает «отпустить». */
export function holdHostPay(from: HostPayFrom): () => void {
  watchers[from]++
  resume(from)
  return () => {
    watchers[from]--
  }
}

/** Окно, которое показывает ожидание сам. Пока оно открыто, итог не уходит тостом. */
export function useHostPayFor(from: HostPayFrom): HostPayState & { mine: boolean } {
  useEffect(() => holdHostPay(from), [from])
  const s = useHostPay()
  return { ...s, mine: !!s.pay && s.pay.from === from }
}
