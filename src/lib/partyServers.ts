import { useEffect, useState } from 'react'
import { loadRooms } from './rooms'
import type { PartyTarget } from './party'

/**
 * Куда пати может зайти вместе: серверы Millida и серверы клиентов хостинга на платном тарифе,
 * которые сами включили «Показывать сервер в лобби и пати». Берётся из `GET /v2/rooms`;
 * пока служба его не знает, список — наши серверы (запасной ниже).
 */
export interface PartyServer {
  id: string
  name: string
  /** Адрес для входа: host или host:port. */
  ip: string
  /** Последняя версия Minecraft, на которой сервер пускает. */
  version: string
  online: number
  /** 'millida' — наш сервер, 'hosting' — сервер клиента хостинга. */
  source: 'millida' | 'hosting'
  /** Режим одной-двумя словами: «Анархия», «SkyBlock». */
  mode?: string
  icon?: string | null
}

export const FALLBACK_SERVERS: PartyServer[] = [
  { id: 'millida-smp', name: 'Millida SMP', ip: 'mpvp.millida.host', version: '26.2', online: 0, source: 'millida', mode: 'PvP' },
  { id: 'mcru-anarchy', name: 'Анархия MCRU', ip: 'mcru.me', version: '1.21.11', online: 0, source: 'millida', mode: 'Анархия' },
]

const str = (v: unknown, max = 64): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** Ответ службы в список строк: битые записи выпадают, наши серверы идут первыми. */
export function parsePartyServers(raw: unknown): PartyServer[] {
  const items = Array.isArray((raw as { servers?: unknown })?.servers) ? (raw as { servers: unknown[] }).servers : []
  const out: PartyServer[] = []
  const seen = new Set<string>()
  for (const it of items) {
    const o = (it || {}) as Record<string, unknown>
    const ip = str(o.ip, 255).toLowerCase()
    const name = str(o.name)
    if (!ip || !name || seen.has(ip)) continue
    seen.add(ip)
    out.push({
      id: str(o.id) || ip,
      name,
      ip,
      version: str(o.version, 16),
      online: Math.max(0, Math.floor(Number(o.online) || 0)),
      source: o.source === 'hosting' ? 'hosting' : 'millida',
      mode: str(o.mode, 24) || undefined,
      icon: str(o.icon, 512) || null,
    })
  }
  return out.sort((a, b) => (a.source === b.source ? b.online - a.online : a.source === 'millida' ? -1 : 1))
}

export const serverTarget = (s: PartyServer): PartyTarget => ({ kind: 'server', ref: s.ip, version: '', title: s.name, game: s.version })

/** Сервер, на который пати уже идёт. */
export const isTargetServer = (target: PartyTarget | null | undefined, s: PartyServer): boolean =>
  !!target && target.kind === 'server' && target.ref.toLowerCase().replace(/:25565$/, '') === s.ip.replace(/:25565$/, '')

let cache: { at: number; list: PartyServer[] } | null = null
const FRESH_MS = 60_000

/** Список серверов для пати: раз в минуту со службы, до ответа и при ошибке — наши серверы. */
export function usePartyServers(): PartyServer[] {
  const [list, setList] = useState<PartyServer[]>(cache?.list || FALLBACK_SERVERS)
  useEffect(() => {
    if (cache && Date.now() - cache.at < FRESH_MS) return
    let live = true
    loadRooms()
      .then((rooms) => {
        const got = rooms.map((r) => ({ id: r.address, name: r.name, ip: r.address, version: r.version, online: r.online, source: r.source }))
        const next = got.length ? got : FALLBACK_SERVERS
        cache = { at: Date.now(), list: next }
        if (live) setList(next)
      })
      .catch(() => {
        cache = { at: Date.now(), list: FALLBACK_SERVERS }
      })
    return () => {
      live = false
    }
  }, [])
  return list
}
