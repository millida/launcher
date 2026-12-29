import { create } from 'zustand'
import { api } from '../lib/api'
import { quickJoin } from '../lib/joinServer'
import type { Room } from '../lib/rooms'
import { showToast } from './ui'
import { t } from '../i18n'
import { awakeInterval } from '../lib/renderGate'

/**
 * «Ждать место» в полной комнате: `POST /rooms/:id/queue`, дальше раз в 5 с `GET` → `{position, freeSlots, ready}`.
 * Место освободилось — уведомление и сразу вход. Очередь живёт и с закрытым окном комнат.
 */
interface QueueState {
  room: Room | null
  position: number
  join: (room: Room) => Promise<void>
  leave: () => void
}

const POLL_MS = 5_000
let timer: ReturnType<typeof setInterval> | null = null

const stop = () => {
  if (timer) clearInterval(timer)
  timer = null
}

const notify = (title: string) => {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification(title)
  } catch {}
}

export const useRoomQueue = create<QueueState>((set, get) => ({
  room: null,
  position: 0,
  join: async (room) => {
    get().leave()
    const base = '/rooms/' + encodeURIComponent(room.id) + '/queue'
    const first = await api<{ position?: number }>(base, { method: 'POST' })
    set({ room, position: Number(first?.position) || 1 })
    try {
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') void Notification.requestPermission()
    } catch {}
    timer = awakeInterval(() => {
      if (get().room?.id !== room.id) return stop()
      api<{ position?: number; ready?: boolean }>(base)
        .then((q) => {
          if (get().room?.id !== room.id) return
          if (!q?.ready) return set({ position: Number(q?.position) || get().position })
          stop()
          set({ room: null, position: 0 })
          const title = t('Место в «{name}» свободно — заходим', { name: room.name })
          showToast(title)
          notify(title)
          void quickJoin(room.address, room.name, room.onlineMode, room.version ? [room.version] : undefined).catch(() => {})
        })
        .catch(() => {})
    }, POLL_MS)
  },
  leave: () => {
    const room = get().room
    stop()
    if (!room) return
    set({ room: null, position: 0 })
    api('/rooms/' + encodeURIComponent(room.id) + '/queue', { method: 'DELETE' }).catch(() => {})
  },
}))
