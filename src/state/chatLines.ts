import { create } from 'zustand'
import { api } from '../lib/api'
import { chatKey } from '../lib/overlayChats'
import { idbGet, idbSet } from '../lib/idbCache'
import { messageLine } from '../lib/messageLine'
import { getMillidaAccount } from './accounts'
import type { ChatMessage, Friend } from './friends'
import type { Room } from './rooms'

/**
 * Последняя строка каждого чата. Список друзей отдаёт только время, поэтому строку берём из самой переписки — один раз
 * на каждую новую отметку времени, у недавних чатов, по четыре сразу, и помним между запусками.
 */
export interface Line {
  at: number
  text: string
  me: boolean
  read: boolean
  from: string
}

const RECENT = 30
const AT_ONCE = 4

export const useChatLines = create<{ by: Record<string, Line> }>(() => ({ by: {} }))
const flying = new Set<string>()
let owner = ''
const copyKey = () => 'chat-lines:' + owner

export function lineOf(msgs: readonly ChatMessage[], at: number, peerReadAt = 0): Line | null {
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i]!
    if (m.deleted || m.state === 'failed') continue
    const text = messageLine(m) || (m.attachment ? '…' : '')
    if (text) return { at, text, me: !!m.me, read: !!m.me && !!m.ts && m.ts <= peerReadAt, from: m.fromNick || '' }
  }
  return null
}

const keep = (key: string, line: Line) => {
  useChatLines.setState((s) => ({ by: { ...s.by, [key]: line } }))
  void idbSet(copyKey(), useChatLines.getState().by)
}

async function restore() {
  const now = getMillidaAccount()?.id || ''
  if (now === owner) return
  owner = now
  useChatLines.setState({ by: {} })
  const row = now ? await idbGet<Record<string, Line>>(copyKey()) : null
  if (row?.value && owner === now) useChatLines.setState((s) => ({ by: { ...row.value, ...s.by } }))
}

interface Ask {
  key: string
  at: number
  path: string
}

/** Дочитать строки, которых нет или которые устарели. `before` обязателен: страница без него помечает чат прочитанным. */
export async function loadLines(friends: readonly Friend[], rooms: readonly Room[]): Promise<void> {
  await restore()
  const { by } = useChatLines.getState()
  const asks: Ask[] = [
    ...friends.filter((f) => f.lastMessageAt).map((f) => ({ key: chatKey(f.userId, false), at: f.lastMessageAt!, path: '/friends/chat/' + encodeURIComponent(f.userId) })),
    ...rooms.filter((r) => r.lastMessageAt).map((r) => ({ key: chatKey(r.id, true), at: r.lastMessageAt!, path: '/friends/rooms/' + encodeURIComponent(r.id) + '/chat' })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, RECENT)
    .filter((a) => by[a.key]?.at !== a.at && !flying.has(a.key))
  for (const a of asks) flying.add(a.key)
  const next = async (): Promise<void> => {
    const a = asks.shift()
    if (!a) return
    try {
      const p = await api<{ messages?: ChatMessage[]; peerReadAt?: number | null }>(a.path + '?limit=5&before=' + (Date.now() + 60_000))
      const line = lineOf(p.messages || [], a.at, p.peerReadAt || 0)
      if (line) keep(a.key, line)
    } catch {
      /* останется прежняя строка */
    } finally {
      flying.delete(a.key)
    }
    return next()
  }
  await Promise.all(Array.from({ length: AT_ONCE }, next))
}

/** Открытый чат знает свою последнюю строку сам: своё сообщение видно в списке сразу. */
export function lineFromOpen(key: string, msgs: readonly ChatMessage[], peerReadAt: number) {
  const last = msgs[msgs.length - 1]
  const line = last ? lineOf(msgs, last.ts || 0, peerReadAt) : null
  const old = useChatLines.getState().by[key]
  if (line && (!old || old.text !== line.text || old.read !== line.read || old.me !== line.me || old.at !== line.at)) keep(key, line)
}
