import { create } from 'zustand'
import { hasTauri } from '../ipc/tauri'
import { pingServer } from '../ipc/commands'
import { roomPingStats } from './roomPingStats'
import { track } from './telemetry'
import type { Room } from './rooms'

/** Что сказал о себе сам сервер: онлайн, слоты, значок и кто внутри. Служба комнат знает только число, и то с опозданием. */
export interface Live {
  ms: number
  online: number
  max: number
  icon: string
  names: string[]
}

const FRESH_MS = 60_000
const AT_ONCE = 24

export const useRoomLive = create<{ by: Record<string, Live> }>(() => ({ by: {} }))
const asked = new Map<string, number>()

const put = (address: string, live: Live) => useRoomLive.setState((s) => ({ by: { ...s.by, [address]: live } }))

async function demo(rooms: Room[]) {
  const { demoInRoom } = await import('./demo')
  for (const r of rooms) if (r.online) put(r.address, { ms: r.ping || 0, online: r.online, max: r.max, icon: r.icon, names: demoInRoom(r.address, r.online) })
}

/** Спросить комнаты; одну и ту же — не чаще раза в минуту. `stats` — медиана пинга в телеметрию, один раз на список. */
export async function askRooms(rooms: readonly Room[], stats = false): Promise<void> {
  const now = Date.now()
  const todo = rooms.filter((r) => r.address && now - (asked.get(r.address) ?? 0) > FRESH_MS).slice(0, AT_ONCE)
  if (!todo.length) return
  for (const r of todo) asked.set(r.address, now)
  if (!hasTauri()) return import.meta.env.DEV ? demo(todo) : undefined
  const got: { address: string; ms: number }[] = []
  for (const r of todo) {
    const res = await pingServer(r.address).catch(() => null)
    if (!res || res.ms <= 0) continue
    got.push({ address: r.address, ms: res.ms })
    put(r.address, { ms: Math.round(res.ms), online: res.online, max: res.max, icon: res.favicon || '', names: res.sample || [] })
  }
  if (!stats) return
  let tz = ''
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || ''
  } catch {}
  const sum = roomPingStats(got, tz, todo.map((r) => r.address))
  if (sum) track('perf', { ...sum })
}

/** Комната с живыми числами: ноль службы у своих серверов не значит «пусто». */
export const withLive = (r: Room, live?: Live): Room => (live ? { ...r, online: Math.max(r.online, live.online), max: r.max || live.max, icon: r.icon || live.icon } : r)
