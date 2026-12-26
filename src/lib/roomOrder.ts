// «Создать комнату» на новом сервере: тот же заказ хостинга, что в мастере «Новый сервер» (HostPlanPicker):
// `POST /hosting/servers` с тарифом, оплата с кошелька Millida, нехватка — пополнение. Здесь только то,
// что нужно комнате поверх заказа: срок, версия, содержимое и сама комната, когда сервер встанет.
import { api } from './api'
import { roomErrorCode } from './rooms'
import { sitePath } from './remoteUiRules'
import { installRequest, type PlayChoice } from './roomCatalog'
import { setupServer, type AfterCreate } from './hostingPayWatch'
import { hostingNewIntent, type HostIntent } from './hostingPay'

export interface RoomOrder {
  planCode: string
  months: 1 | 12
  playKind: 'vanilla' | 'modpack'
  name: string
  version: string
  /** Что ставится на сервер сразу после создания: карта, режим (плагин) или сборка из каталога. */
  target?: PlayChoice['target']
  /** С телефонов и консолей (Geyser): как на сайте, только для сервера без модов. */
  crossplay?: boolean
  /** Кто может войти и есть ли голос: только при включённом шаге «Кто войдёт» (ROOM_ACCESS_STEP). */
  access?: 'all' | 'friends' | 'code'
  voice?: boolean
}

export interface OrderedServer {
  id: string
  name: string
  address: string
}

export async function orderRoomServer(o: RoomOrder): Promise<OrderedServer> {
  const body: Record<string, unknown> = { playKind: o.playKind, planCode: o.planCode, months: o.months }
  if (o.name.trim()) body.name = o.name.trim()
  if (o.crossplay && o.playKind === 'vanilla') body.crossplay = true
  const srv = await api<{ id?: string; name?: string; address?: string }>('/hosting/servers', { method: 'POST', body: JSON.stringify(body) })
  if (!srv?.id) throw new Error('no-server')
  // Сервер уже оплачен: версия и содержимое ставятся как получится, повтор заказа здесь не нужен.
  await setupServer(srv.id, orderAfter(o))
  return { id: srv.id, name: srv.name || o.name, address: srv.address || '' }
}

/** Что ставим на сервер после создания — одно и то же при оплате с баланса и после оплаты нехватки. */
export function orderAfter(o: RoomOrder): AfterCreate {
  return { ...(o.version ? { version: o.version } : {}), ...(o.target ? { install: installRequest(o.target) } : {}) }
}

/** Намерение пополнения под этот заказ: тариф, срок, вид игры и сама комната — служба создаст сервер после оплаты. */
export const orderIntent = (o: RoomOrder, lang: string): HostIntent =>
  hostingNewIntent({ planCode: o.planCode, months: o.months, playKind: o.playKind, crossplay: o.crossplay, room: { name: o.name, lang, access: o.access, voice: o.voice } })

export interface OpenedRoom {
  address: string
  code: string
}

const ROOM_WAIT_MS = 4 * 60_000
const ROOM_POLL_MS = 5_000

/** Новый сервер поднимается минуту-две: служба отвечает ROOM_SERVER_NOT_RUNNING, пока он не встал. */
export async function openRoomWhenUp(
  serverId: string,
  alive: () => boolean,
  sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)),
  /** Поля доступа и голоса: пусто, пока шаг «Кто войдёт» выключен флагом. */
  extra: Record<string, unknown> = {},
): Promise<OpenedRoom> {
  const until = Date.now() + ROOM_WAIT_MS
  for (;;) {
    try {
      const res = await api<{ room?: { address?: string; code?: string } }>('/rooms', { method: 'POST', body: JSON.stringify({ serverId, ...extra }) })
      return { address: res?.room?.address || '', code: res?.room?.code || '' }
    } catch (e) {
      const why = roomErrorCode(e) || String((e as Error)?.message || '')
      const starting = /ROOM_SERVER_NOT_RUNNING|\bhttp 409\b|PARTY_SHOWCASE_PAID_ONLY|\bhttp 403\b|\bhttp 404\b/.test(why)
      if (!starting || Date.now() > until || !alive()) throw e
    }
    await sleep(ROOM_POLL_MS)
  }
}

/** Брошенная или не прошедшая оплата — тот же заказ на сайте («Оплатить один раз»), выбор уже в адресе. */
export function siteOrderUrl(o: RoomOrder): string | null {
  const q = new URLSearchParams({ plan: o.planCode, months: String(o.months), kind: o.playKind, resume: '1', utm_source: 'launcher', utm_medium: 'rooms_create' })
  if (o.target) q.set('na-server', o.target.section + '/' + o.target.slug)
  return sitePath('/hosting/new?' + q.toString())
}
