// Live connection to the Millida server (wss://api.millida.net/v2/realtime, Centrifugo) for friends, statuses, calls and chats.
// Opens only after Millida account login. The API gives the socket token on request at /realtime/token. Channels: friends, presence, calls,
// inbox, hosting, account, party, rooms. The install id is sent only if statistics are on.
// Клиент сокета (≈60 КБ) приходит отдельным чанком: окно открывается без него, сокет поднимается следом.
import type { Centrifuge } from 'centrifuge'
import { hasTauri } from '../ipc/tauri'
import { getMillidaAccount, useAccounts } from '../state/accounts'
import { api, hasMillidaAccount } from './api'
import { SECRETS_CHANGED_EVENT } from './secure'
import { realtimeClientInfo } from './telemetry'
import {
  OUTAGE_RETRY_BASE_MS,
  OUTAGE_RETRY_CAP_MS,
  RECONNECT_CEILING_MS,
  STABLE_LINK_MS,
  REALTIME_CLIENT_NAME,
  REALTIME_ERROR_RETRY_MS,
  REALTIME_OFF_RETRY_MS,
  RELAY_TOPICS,
  carriesData,
  catchUpDelayMs,
  catchUpListeners,
  downSinceOnDrop,
  needsCatchUp,
  outlastedPatience,
  pokeTopic,
  presenceModeAfter,
  presenceRollback,
  readRealtimeGrant,
  realtimeTokenPath,
  reconnectFloorMs,
  type RealtimeGrant,
  type RealtimeTopic,
  type RelayMessage,
  socketPresence,
  type ServerSub,
} from './realtimePace'
import { noted } from './noted'
import { createBackoff } from './net/backoff'

export type { RealtimeTopic } from './realtimePace'

type Handler = () => void
type DataHandler = (data: unknown) => void
type LiveHandler = (live: boolean) => void
type RelaySink = (message: RelayMessage) => void

const handlers = new Map<RealtimeTopic, Set<Handler>>()
const dataHandlers = new Map<RealtimeTopic, Set<DataHandler>>()
const liveHandlers = new Set<LiveHandler>()
const settledHandlers = new Set<Handler>()
const catchUpHandlers = new Set<Handler>()
const presenceHandlers = new Set<LiveHandler>()

let client: Centrifuge | null = null
let owner = ''
let live = false
let presenceMode = false
let subs: ServerSub[] = []
let holders = 0
let generation = 0
let opening = false
let retryTimer: ReturnType<typeof setTimeout> | undefined
let catchUpTimer: ReturnType<typeof setTimeout> | undefined
// Ошибки выдачи токена растут вдвое с разбросом: 28.11.2026 /realtime/token под 503 бил фиксированной минутой от всех сразу.
const errorBackoff = createBackoff({ baseMs: REALTIME_ERROR_RETRY_MS, capMs: 600_000 })
const outageBackoff = createBackoff({ baseMs: OUTAGE_RETRY_BASE_MS, capMs: OUTAGE_RETRY_CAP_MS })
let downSince: number | null = null
let connectedAt: number | null = null
let watching = false
let relay: RelaySink | null = null

function safely(run: () => void) {
  try {
    run()
  } catch (e) {
    console.warn('[realtime] handler failed', e)
  }
}

function setLive(next: boolean) {
  if (!next) subs = []
  if (live === next) return
  live = next
  relay?.({ kind: 'live', live: next })
  liveHandlers.forEach((h) => safely(() => h(next)))
}

function emit(topic: RealtimeTopic) {
  handlers.get(topic)?.forEach((h) => safely(h))
}

function deliver(topic: RealtimeTopic, data: unknown) {
  if (relay && RELAY_TOPICS.includes(topic)) relay({ kind: 'pub', topic, data })
  dataHandlers.get(topic)?.forEach((h) => safely(() => h(data)))
  if (!carriesData(topic, data)) emit(topic)
}

function catchUp() {
  relay?.({ kind: 'catchup' })
  catchUpListeners<Handler>(handlers.values()).forEach((h) => safely(h))
  catchUpHandlers.forEach((h) => safely(h))
}

/** Fires once per (re)connect whose missed publications the server could not replay. */
export function onRealtimeCatchUp(handler: Handler): () => void {
  catchUpHandlers.add(handler)
  return () => void catchUpHandlers.delete(handler)
}

export function onRealtime(topic: RealtimeTopic, handler: Handler): () => void {
  let set = handlers.get(topic)
  if (!set) {
    set = new Set()
    handlers.set(topic, set)
  }
  set.add(handler)
  return () => void handlers.get(topic)?.delete(handler)
}

/** Receives the publication itself, for topics whose pokes carry their payload. */
export function onRealtimeData(topic: RealtimeTopic, handler: DataHandler): () => void {
  let set = dataHandlers.get(topic)
  if (!set) {
    set = new Set()
    dataHandlers.set(topic, set)
  }
  set.add(handler)
  return () => void dataHandlers.get(topic)?.delete(handler)
}

export function isRealtimeLive(): boolean {
  return live
}

/** The server counts this launcher as online from the socket itself, so periodic beats are not needed. */
export function isPresenceTracked(): boolean {
  return socketPresence(live, presenceMode)
}

/** A state change over the live socket; rejects whenever it is not up or the server refuses, so the caller falls back to HTTP. */
export async function realtimeRpc(method: string, data: unknown): Promise<unknown> {
  const c = client
  if (!c || !live) throw new Error('realtime is not live')
  return (await c.rpc(method, data)).data
}

/** Fires when the HTTP beat timer has to start or may stop while the socket stays as it is. */
export function onPresenceModeChange(handler: LiveHandler): () => void {
  presenceHandlers.add(handler)
  return () => void presenceHandlers.delete(handler)
}

function setPresenceMode(next: boolean) {
  const before = isPresenceTracked()
  presenceMode = next
  const after = isPresenceTracked()
  if (before !== after) presenceHandlers.forEach((h) => safely(() => h(after)))
}

function applyGrant(grant: RealtimeGrant) {
  setPresenceMode(presenceModeAfter({ kind: 'grant', presence: grant.enabled && grant.presence }))
}

export function onRealtimeLiveChange(handler: LiveHandler): () => void {
  liveHandlers.add(handler)
  return () => void liveHandlers.delete(handler)
}

/** Fires after every (re)connect, once the server-side subscriptions are known. */
export function onRealtimeSettled(handler: Handler): () => void {
  settledHandlers.add(handler)
  return () => void settledHandlers.delete(handler)
}

/** The main window hands friend publications to the overlay so it needs no socket of its own. */
export function setRealtimeRelay(sink: RelaySink | null) {
  relay = sink
  sink?.({ kind: 'live', live })
}

/** Overlay side of the relay: a relayed message behaves as if it came from a local socket. */
export function injectRealtime(message: RelayMessage) {
  if (message.kind === 'live') setLive(message.live)
  else if (message.kind === 'catchup') catchUp()
  else deliver(message.topic, message.data)
}

function wantedOwner(): string {
  if (!holders || !hasTauri() || !hasMillidaAccount()) return ''
  return getMillidaAccount()?.id || 'millida'
}

async function fetchGrant(): Promise<RealtimeGrant> {
  const info = await realtimeClientInfo().catch(() => ({}))
  return readRealtimeGrant(await api(realtimeTokenPath(info)))
}

function teardown() {
  generation += 1
  opening = false
  clearTimeout(retryTimer)
  retryTimer = undefined
  clearTimeout(catchUpTimer)
  catchUpTimer = undefined
  downSince = null
  connectedAt = null
  const c = client
  client = null
  owner = ''
  if (c) {
    c.removeAllListeners()
    c.disconnect()
  }
  setLive(false)
  presenceMode = false
}

function retryLater(ms: number) {
  clearTimeout(retryTimer)
  // Разброс ±20%: без него все лаунчеры возвращаются одной волной.
  retryTimer = setTimeout(() => {
    retryTimer = undefined
    sync()
  }, Math.round(ms * (0.8 + Math.random() * 0.4)))
}

function settle(c: Centrifuge) {
  if (client !== c || !live) return
  if (needsCatchUp(subs)) scheduleCatchUp(c)
  settledHandlers.forEach((h) => safely(h))
}

function scheduleCatchUp(c: Centrifuge) {
  clearTimeout(catchUpTimer)
  catchUpTimer = setTimeout(() => {
    catchUpTimer = undefined
    if (client === c) catchUp()
  }, catchUpDelayMs())
}

async function open(who: string) {
  const mine = ++generation
  opening = true
  owner = who
  // Чанк с клиентом качается, пока идёт запрос разрешения.
  const libLoad = import('centrifuge')
  libLoad.catch(noted('realtime-lib'))
  let grant: RealtimeGrant
  try {
    grant = await fetchGrant()
    errorBackoff.ok()
  } catch (e) {
    if (mine === generation) {
      opening = false
      retryLater(errorBackoff.fail(e))
    }
    return
  }
  if (mine !== generation) return
  opening = false
  applyGrant(grant)
  if (wantedOwner() !== who) {
    sync()
    return
  }
  if (!grant.enabled) {
    retryLater(REALTIME_OFF_RETRY_MS)
    return
  }
  let lib: typeof import('centrifuge')
  try {
    lib = await libLoad
  } catch {
    if (mine === generation) retryLater(REALTIME_ERROR_RETRY_MS)
    return
  }
  if (mine !== generation) return
  if (wantedOwner() !== who) {
    sync()
    return
  }
  const { Centrifuge, UnauthorizedError } = lib
  const c = new Centrifuge(grant.url, {
    token: grant.token,
    name: REALTIME_CLIENT_NAME,
    getToken: async () => {
      const next = await fetchGrant()
      // The rollout share can change between tokens, so every refresh re-decides socket presence.
      if (client === c) applyGrant(next)
      if (!next.enabled) throw new UnauthorizedError('realtime disabled')
      return next.token
    },
    // Every launcher reconnects after a server restart; a floor drawn per launcher keeps that from becoming a wave.
    minReconnectDelay: reconnectFloorMs(),
    maxReconnectDelay: RECONNECT_CEILING_MS,
  })
  // A connection does not end the outage clock by itself: only one that lives STABLE_LINK_MS does (see downSinceOnDrop),
  // otherwise a connect → drop loop never reaches the patience check and reconnects at the quick pace forever.
  c.on('connected', () => {
    connectedAt = Date.now()
    setLive(true)
    // Server-side subscriptions are reported right after 'connected' in the same call.
    queueMicrotask(() => settle(c))
  })
  c.on('connecting', () => {
    const now = Date.now()
    if (connectedAt !== null && now - connectedAt >= STABLE_LINK_MS) outageBackoff.ok()
    downSince = downSinceOnDrop(downSince, connectedAt, now)
    connectedAt = null
    setLive(false)
    if (client === c && outlastedPatience(downSince, now)) queueMicrotask(() => client === c && stepBack(c))
  })
  // Every failed attempt reports an error, so this is where a drop that has turned into an outage is noticed.
  c.on('error', () => {
    if (client === c && !live && outlastedPatience(downSince, Date.now())) stepBack(c)
  })
  c.on('subscribed', (ctx) => {
    subs = subs.filter((s) => s.channel !== ctx.channel).concat({ channel: ctx.channel, recovered: ctx.recovered })
  })
  c.on('unsubscribed', (ctx) => {
    subs = subs.filter((s) => s.channel !== ctx.channel)
  })
  c.on('disconnected', (ctx) => {
    if (client !== c) return
    client = null
    c.removeAllListeners()
    setLive(false)
    console.warn('[realtime] off:', ctx.reason)
    retryLater(REALTIME_OFF_RETRY_MS)
  })
  c.on('publication', (ctx) => {
    if (presenceRollback(ctx.channel, ctx.data)) {
      setPresenceMode(presenceModeAfter({ kind: 'rollback' }))
      return
    }
    const topic = pokeTopic(ctx.channel, ctx.data)
    if (topic) deliver(topic, ctx.data)
  })
  client = c
  c.connect()
}

function stepBack(c: Centrifuge) {
  client = null
  downSince = null
  connectedAt = null
  c.removeAllListeners()
  c.disconnect()
  retryLater(outageBackoff.fail())
}

function sync() {
  const who = wantedOwner()
  if (!who) {
    teardown()
    return
  }
  if (owner && owner !== who) teardown()
  if (client || opening || retryTimer) return
  void open(who)
}

function watch() {
  if (watching || typeof window === 'undefined') return
  watching = true
  window.addEventListener(SECRETS_CHANGED_EVENT, sync)
  useAccounts.subscribe(sync)
}

/** Keeps the connection up while at least one window part needs it; the returned function lets go. */
export function retainRealtime(): () => void {
  holders += 1
  watch()
  sync()
  let released = false
  return () => {
    if (released) return
    released = true
    holders -= 1
    sync()
  }
}
