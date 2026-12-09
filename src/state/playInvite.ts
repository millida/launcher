import { create } from 'zustand'
import { api, hasMillidaAccount } from '../lib/api'
import { encodeInvite } from '../lib/invite'
import { openChat, openRoomChat } from './friends'
import { showToast } from './ui'
import { openHosting } from './hostingEntry'
import { t } from '../i18n'

/**
 * «Позвать играть» (владелец 24.09.2026, 13:33): есть свой сервер Millida —
 * приглашение уходит сразу; нет — человек попадает в создание сервера, а
 * приглашение ждёт и уходит само, как только у нового сервера появится адрес.
 *
 * Отдельной ручки приглашения у сервера нет: приглашение — сообщение в чат
 * формата lib/invite (карточка «Зайти» у получателя), как и из «Хостинга».
 */
export interface MyServer {
  id: string
  name?: string
  address?: string
  status?: string
  version?: string
}

export interface InviteTarget {
  id: string
  nick: string
  /// Группа: приглашение уходит в её переписку.
  room?: boolean
}

interface PlayInviteState {
  servers: MyServer[] | null
  at: number
  /// Кого позвать, когда сервер будет готов. Живёт до перезапуска лаунчера:
  /// через час «позови Кирпича» уже ничего не значит.
  pending: (InviteTarget & { at: number })[]
}

export const usePlayInvite = create<PlayInviteState>(() => ({ servers: null, at: 0, pending: [] }))

const PENDING_TTL = 60 * 60_000

/** Хостинг сам грузит список — отдаёт его сюда, чтобы не спрашивать дважды. */
export function noteMyServers(list: MyServer[]) {
  usePlayInvite.setState({ servers: list, at: Date.now() })
  void deliverPendingInvite(list)
}

export async function loadMyServers(maxAgeMs = 60_000): Promise<MyServer[]> {
  const s = usePlayInvite.getState()
  if (s.servers && Date.now() - s.at < maxAgeMs) return s.servers
  if (!hasMillidaAccount()) return []
  try {
    const r = await api<MyServer[]>('/hosting/servers/me')
    const list = Array.isArray(r) ? r : []
    usePlayInvite.setState({ servers: list, at: Date.now() })
    return list
  } catch {
    return s.servers || []
  }
}

/** Куда звать: запущенный сервер с адресом, иначе любой с адресом. */
export const inviteServer = (list: MyServer[]): MyServer | null =>
  list.find((x) => x.address && x.status === 'RUNNING') || list.find((x) => x.address) || null

export const serverTitle = (s: MyServer) => s.name || t('Мой сервер')

async function postInvite(t: InviteTarget, s: MyServer) {
  const text = encodeInvite(s.address || '', serverTitle(s).slice(0, 48), s.version)
  const path = t.room
    ? '/friends/rooms/' + encodeURIComponent(t.id) + '/chat'
    : '/friends/chat/' + encodeURIComponent(t.id)
  await api(path, { method: 'POST', body: JSON.stringify({ text }) })
}

const openTarget = (t: InviteTarget) => void (t.room ? openRoomChat(t.id, t.nick) : openChat(t.id, t.nick))

export async function sendServerInvite(target: InviteTarget, s: MyServer): Promise<boolean> {
  try {
    await postInvite(target, s)
  } catch {
    showToast(t('Приглашение не ушло — попробуй ещё раз'), 'error')
    return false
  }
  showToast(t('Позвали {nick} на «{server}»', { nick: target.nick, server: serverTitle(s) }), 'ok', undefined, {
    label: t('Открыть чат'),
    run: () => openTarget(target),
  })
  return true
}

/** Своего сервера нет — в создание, приглашение подождёт. */
export function inviteViaNewServer(t: InviteTarget) {
  queueInvites([t])
  openHosting('invite_new_server')
}

export function queueInvites(targets: InviteTarget[]) {
  const at = Date.now()
  usePlayInvite.setState((s) => ({
    pending: [...s.pending.filter((p) => !targets.some((x) => x.id === p.id)), ...targets.map((x) => ({ ...x, at }))],
  }))
}

export async function invitePlay(t: InviteTarget) {
  const list = await loadMyServers(15_000)
  const s = inviteServer(list)
  if (s) {
    await sendServerInvite(t, s)
    return
  }
  inviteViaNewServer(t)
}

export const cancelPendingInvite = (id?: string) =>
  usePlayInvite.setState((s) => ({ pending: id ? s.pending.filter((p) => p.id !== id) : [] }))

let delivering = false

/** Вызывается с каждым свежим списком серверов (хостинг опрашивает его сам). */
export async function deliverPendingInvite(list: MyServer[]) {
  if (!usePlayInvite.getState().pending.length || delivering) return
  const s = inviteServer(list)
  delivering = true
  try {
    for (const p of usePlayInvite.getState().pending) {
      if (Date.now() - p.at > PENDING_TTL) cancelPendingInvite(p.id)
      else if (s && (await sendServerInvite(p, s))) cancelPendingInvite(p.id)
    }
  } finally {
    delivering = false
  }
}
