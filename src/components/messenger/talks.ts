import { friendServer, seenAgo, shownServerName, statusText } from '../../lib/friendStatus'
import { chatKey } from '../../lib/overlayChats'
import type { Friend } from '../../state/friends'
import type { Room } from '../../state/rooms'

/** Чат в левой колонке: человек или группа. */
export interface Talk {
  key: string
  id: string
  room: boolean
  title: string
  ts: number
  unread: number
  friend?: Friend
  group?: Room
}

const low = (s?: string | null) => (s || '').trim().toLowerCase()

export const talkOfFriend = (f: Friend): Talk => ({ key: chatKey(f.userId, false), id: f.userId, room: false, title: f.nickname || '', ts: f.lastMessageAt || 0, unread: f.unread || 0, friend: f })
export const talkOfRoom = (r: Room): Talk => ({ key: chatKey(r.id, true), id: r.id, room: true, title: r.title, ts: r.lastMessageAt || r.createdAt || 0, unread: r.unread || 0, group: r })

/**
 * Папка «Все»: только переписки, по времени последнего сообщения, закреплённые сверху в своём порядке.
 * Открытый разговор без единого сообщения тоже стоит здесь, иначе он пропал бы из колонки.
 */
export function allTalks(friends: readonly Friend[], rooms: readonly Room[], pins: readonly string[], open = ''): Talk[] {
  // Старая служба не присылает время — отличить «переписка есть» от «нет» нечем, показываем всех.
  const knows = friends.some((f) => 'lastMessageAt' in f)
  const list = [
    ...friends.filter((f) => !knows || f.lastMessageAt || f.unread || chatKey(f.userId, false) === open).map(talkOfFriend),
    ...rooms.map(talkOfRoom),
  ]
  const pin = (t: Talk) => pins.indexOf(t.key)
  return list.sort((a, b) => {
    const [pa, pb] = [pin(a), pin(b)]
    if (pa >= 0 || pb >= 0) return pa < 0 ? 1 : pb < 0 ? -1 : pa - pb
    if (a.key === open && !a.ts) return -1
    if (b.key === open && !b.ts) return 1
    return b.ts - a.ts || a.title.localeCompare(b.title, 'ru')
  })
}

const rank = (f: Friend) => (f.playing || f.room ? 0 : f.online ? 1 : 2)

/** Папка «Друзья»: играют, в сети, остальные — кто был позже, тот выше. */
export const people = (friends: readonly Friend[]): Friend[] =>
  [...friends].sort((a, b) => rank(a) - rank(b) || (b.lastSeen || 0) - (a.lastSeen || 0) || (a.nickname || '').localeCompare(b.nickname || '', 'ru'))

/** Под ником — одно место: сервер, сборка или когда был. */
export function whereShort(f: Friend): string {
  if (f.room?.name) return f.room.name
  if (f.playing) return shownServerName(f.serverName, friendServer(f)) || f.build || statusText(f)
  return f.online ? statusText(f) : seenAgo(f.lastSeen) || statusText(f)
}

export const talkMatches = (t: Talk, q: string): boolean =>
  low(t.title).includes(q) || low(t.friend?.gameNick).includes(q) || !!t.group?.members.some((m) => low(m.nickname).includes(q))
