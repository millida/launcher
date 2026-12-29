import { create } from 'zustand'
import { api } from '../lib/api'
import { chatKey } from '../lib/overlayChats'
import { idbGet, idbSet } from '../lib/idbCache'
import { messageLine } from '../lib/messageLine'
import { getMillidaAccount } from './accounts'
import { takeFromService } from './chatLocal'
import { fetchChats, type ChatItem } from './chatSync'
import type { ChatMessage, Friend } from './friends'
import type { Room } from './rooms'
import { t } from '../i18n'

/**
 * Последняя строка каждого чата. Служба мессенджера отдаёт все строки одним ответом; пока её нет, строку берём из самой
 * переписки — один раз на каждую новую отметку времени, у недавних чатов, по четыре сразу. Помним между запусками.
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

const kindText = (kind?: string | null): string => (kind === 'video' ? t('Видеосообщение') : kind === 'sticker' ? t('Стикер') : '')
/** У кружка в тексте стоит подпись для старых версий: своими словами она на языке игрока. */
const textOf = (text: string, kind?: string | null): string => (kind === 'video' ? kindText(kind) : messageLine({ text, attachment: kind ? { kind } : null }) || kindText(kind) || (kind ? '…' : ''))

export function lineOf(msgs: readonly ChatMessage[], at: number, peerReadAt = 0): Line | null {
  for (let i = msgs.length - 1; i >= 0; i--) {
    const m = msgs[i]!
    if (m.deleted || m.state === 'failed') continue
    const text = textOf(m.text, m.attachment?.kind)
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
  asked.clear()
  ready = false
  useChatLines.setState({ by: {} })
  const row = now ? await idbGet<Record<string, Line>>(copyKey()) : null
  if (row?.value && owner === now) useChatLines.setState((s) => ({ by: { ...row.value, ...s.by } }))
}

/** До какой отметки времени чат уже спросили у службы: у переписки из одних удалённых строки нет, и спрашивать её снова незачем. */
const asked = new Map<string, number>()
let ready = false
let asking: Promise<ChatItem[] | null> | null = null

/** true — строки пришли от службы или связи нет вовсе; false — службы ещё нет, дочитываем по чату. */
async function fromService(asks: readonly Ask[]): Promise<boolean> {
  if (ready && asks.every((a) => asked.get(a.key) === a.at)) return true
  // Ответ, который уже летит, спрошен раньше: свежего сообщения в нём может не быть.
  while (asking) await asking.catch(() => {})
  if (ready && asks.every((a) => asked.get(a.key) === a.at)) return true
  asking = fetchChats().finally(() => (asking = null))
  const items = await asking.catch(() => undefined)
  if (items === undefined) return true
  if (!items) return false
  ready = true
  const at = new Map(asks.map((a) => [a.key, a.at]))
  for (const a of asks) asked.set(a.key, a.at)
  const by = { ...useChatLines.getState().by }
  for (const x of items) {
    const key = chatKey(x.id, x.room)
    if (x.last) by[key] = { at: at.get(key) ?? x.last.ts, text: textOf(x.last.text, x.last.kind), me: x.last.me, read: x.last.read, from: x.last.from }
  }
  useChatLines.setState({ by })
  void idbSet(copyKey(), by)
  takeFromService(items)
  return true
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
  const all: Ask[] = [
    ...friends.filter((f) => f.lastMessageAt).map((f) => ({ key: chatKey(f.userId, false), at: f.lastMessageAt!, path: '/friends/chat/' + encodeURIComponent(f.userId) })),
    ...rooms.filter((r) => r.lastMessageAt).map((r) => ({ key: chatKey(r.id, true), at: r.lastMessageAt!, path: '/friends/rooms/' + encodeURIComponent(r.id) + '/chat' })),
  ]
  if (await fromService(all)) return
  const asks = all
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
