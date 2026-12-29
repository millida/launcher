import { create } from 'zustand'
import { api, hasMillidaAccount } from '../lib/api'
import { DEMO_USER } from '../lib/demo'
import type { HostServer } from '../screens/Hosting'

interface OwnServers {
  /** null — ещё не знаем; [] — своих серверов нет. */
  list: HostServer[] | null
  /** Момент ответа: пробуждение меряем от него, а не от перерисовки. */
  at: number
}

export const useOwnServers = create<OwnServers>(() => ({ list: null, at: 0 }))

let flight: Promise<HostServer[] | null> | null = null

/** Список своих серверов. Одновременные вопросы (плитка, экран, счётчик) идут одним запросом. */
export function loadOwnServers(): Promise<HostServer[] | null> {
  if (!hasMillidaAccount() && !DEMO_USER) return Promise.resolve(null)
  flight ??= api<HostServer[]>('/hosting/servers/me')
    .then((l) => {
      const list = Array.isArray(l) ? l : null
      if (list) useOwnServers.setState({ list, at: Date.now() })
      return list
    })
    .catch(() => null)
    .finally(() => {
      flight = null
    })
  return flight
}

/** Свежая карточка одного сервера — в общий список. */
export function noteOwnServer(s: HostServer) {
  const { list } = useOwnServers.getState()
  if (list) useOwnServers.setState({ list: list.map((x) => (x.id === s.id ? { ...x, ...s } : x)), at: Date.now() })
}
