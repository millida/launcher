import { create } from 'zustand'
import { api } from '../lib/api'

/**
 * Служба мессенджера: последняя строка всех чатов одним ответом, закреплённые и черновики на всех устройствах. Пока её
 * нет, всё это живёт на компьютере, а кнопки, которым нужна служба (кружок, жалоба, поиск по тексту), скрыты.
 */
export const useMessenger = create<{ on: boolean }>(() => ({ on: false }))

export interface ChatItem {
  id: string
  room: boolean
  last: { id: string; text: string; kind: string | null; me: boolean; ts: number; read: boolean; from: string } | null
  pinned: number
  draft: string
}

const ASK_AGAIN_MS = 10 * 60_000
let offUntil = 0

export const isMissing = (e: unknown): boolean => /^http 404/.test((e as Error | null)?.message || '')

/** Чаты со службы; null — службы ещё нет, спросим через десять минут. */
export async function fetchChats(): Promise<ChatItem[] | null> {
  if (Date.now() < offUntil) return null
  try {
    const r = await api<{ items?: ChatItem[] }>('/friends/chats')
    const on = Array.isArray(r?.items)
    if (on !== useMessenger.getState().on) useMessenger.setState({ on })
    return on ? r.items! : null
  } catch (e) {
    if (!isMissing(e)) throw e
    offUntil = Date.now() + ASK_AGAIN_MS
    useMessenger.setState({ on: false })
    return null
  }
}

/** `key` — «u:<id>» или «r:<id>», как во всём мессенджере. */
export async function saveChat(key: string, patch: { pinned?: boolean; draft?: string }): Promise<void> {
  if (!useMessenger.getState().on) return
  await api('/friends/chats/state', { method: 'PUT', body: JSON.stringify({ id: key.slice(2), room: key.startsWith('r:'), ...patch }) })
}

/** Адрес отправки в чат. */
export const chatPath = (id: string, room: boolean): string => (room ? '/friends/rooms/' + encodeURIComponent(id) + '/chat' : '/friends/chat/' + encodeURIComponent(id))

/** Сообщение, к которому надо прокрутить только что открытый чат. */
export const useJump = create<{ id: string }>(() => ({ id: '' }))
