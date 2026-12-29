import { useEffect, useState } from 'react'
import { api, hasMillidaAccount } from '../../lib/api'
import { useRooms } from '../../lib/rooms'
import { RoomsBrowser } from './RoomsBrowser'
import { useRoomsIntent } from '../../state/roomsIntent'
import { RoomWizard, type WizardPick, type WizardRoom } from './RoomWizard'
import { openHosting } from '../../state/hostingEntry'
import '../../styles/18-v8-servers.css'
import '../../styles/pixel/party-invite.css'
import '../../styles/pixel/rooms.css'
import '../../styles/pixel/rooms-v4.css'
import '../../styles/pixel/v8-chat.css'
import '../../styles/pixel/host-wizard.css'
import '../../styles/pixel/hosting-funnel.css'
import '../../styles/pixel/v8-rooms.css'

/** Мой сервер хостинга в выборе «Создать комнату»: `GET /v2/rooms/mine`. */
interface MineServer {
  id: string
  name: string
  address: string
  /** Платный тариф: из сервера можно сделать комнату. */
  canCreateRoom: boolean
  /** Сервер уже стоит в комнатах. */
  isRoom: boolean
  running: boolean
  /** id комнаты, если сервер уже в комнатах. */
  roomId: string
  /** Конец оплаченного срока, мс; 0 — неизвестно. */
  tariffEndsAt: number
}

const parseMine = (raw: unknown): MineServer[] => {
  const list = Array.isArray((raw as { servers?: unknown })?.servers) ? (raw as { servers: unknown[] }).servers : []
  return list
    .map((x) => (x || {}) as Record<string, unknown>)
    .filter((o) => typeof o.id === 'string')
    .map((o) => ({
      id: String(o.id),
      name: typeof o.name === 'string' && o.name ? o.name : String(o.id),
      address: typeof o.address === 'string' ? o.address : '',
      canCreateRoom: o.canCreateRoom === true,
      isRoom: o.isRoom === true,
      running: o.running !== false,
      roomId: typeof o.roomId === 'string' ? o.roomId : '',
      tariffEndsAt: Number(o.tariffEndsAt) || Date.parse(String(o.tariffEndsAt || '')) || 0,
    }))
}

/**
 * «Найти друзей»: список живых комнат и мастер своей. Оба — страницы на сцене; комната открывается своей страницей (RoomPage).
 */
export function RoomsMenu({ close }: { close: () => void }) {
  const { rooms, failed, reload } = useRooms(true)
  const [mine, setMine] = useState<MineServer[] | null>(null)
  const [wizard, setWizard] = useState(false)

  useEffect(() => {
    if (!useRoomsIntent.getState().wizard) return
    useRoomsIntent.setState({ wizard: false })
    void pickServer()
    // Только при открытии окна.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  /**
   * «Создать комнату» открывает мастер сразу: новый сервер — главный путь, вход в Millida нужен только на оплате.
   * Свои серверы подтягиваются фоном для ссылки «На моём сервере» и без входа просто пусты. Раньше мастер ждал
   * `/rooms/mine` и без сессии Millida (активный игровой аккаунт — офлайн) не открывался совсем (09.12.2026).
   */
  const pickServer = async () => {
    setWizard(true)
    setMine((m) => m || [])
    if (!hasMillidaAccount()) return
    try {
      setMine(parseMine(await api<unknown>('/rooms/mine')))
    } catch {}
  }

  const createFromWizard = async (w: { id: string }, pick: WizardPick): Promise<WizardRoom | null> => {
    const sv = (mine || []).find((x) => x.id === w.id)
    if (!sv) return null
    try {
      const res = await api<{ room?: { address?: string; name?: string; code?: string } }>('/rooms', {
        method: 'POST',
        body: JSON.stringify({ serverId: sv.id, name: pick.name, lang: pick.lang, version: pick.version, slots: pick.slots, kind: pick.kind, item: pick.item, ...(pick.access ? { access: pick.access, voice: pick.voice } : {}) }),
      })
      reload()
      return { address: res?.room?.address || sv.address, code: res?.room?.code || '', name: pick.name || sv.name }
    } catch {
      return null
    }
  }

  const toHosting = () => {
    close()
    openHosting('rooms_create')
  }

  return wizard ? (
    <RoomWizard
      servers={mine || []}
      create={createFromWizard}
      toHosting={toHosting}
      back={() => {
        setMine(null)
        setWizard(false)
      }}
      close={close}
    />
  ) : (
    <RoomsBrowser rooms={rooms} failed={failed} reload={reload} onCreate={() => void pickServer()} onBuy={toHosting} close={close} />
  )
}
