import { useEffect, useState } from 'react'
import { api } from '../../lib/api'
import { chatWhen } from '../../lib/overlayChats'
import { useJump, useMessenger } from '../../state/chatSync'
import { openChat, openRoomChat, type Friend } from '../../state/friends'
import type { Room } from '../../state/rooms'
import { useT } from '../../i18n'
import { Face } from './TalkRow'

interface Found {
  id: string
  room: boolean
  messageId: string
  text: string
  ts: number
  me: boolean
  from: string
}

const PAUSE_MS = 350
const BEFORE = 24

/** Сообщения с этими словами: спрашиваем службу, когда человек перестал печатать. */
export function useFoundMessages(q: string): Found[] {
  const on = useMessenger((s) => s.on)
  const query = q.trim()
  const [res, setRes] = useState<{ q: string; list: Found[] }>({ q: '', list: [] })
  useEffect(() => {
    if (!on || query.length < 2) return
    let alive = true
    const id = window.setTimeout(() => {
      api<{ results?: Found[] }>('/friends/chats/search?q=' + encodeURIComponent(query))
        .then((r) => alive && setRes({ q: query, list: r?.results || [] }))
        .catch(() => alive && setRes({ q: '', list: [] }))
    }, PAUSE_MS)
    return () => {
      alive = false
      window.clearTimeout(id)
    }
  }, [on, query])
  return res.q === query ? res.list : []
}

/** Кусок сообщения вокруг найденного, само слово — ярко. */
function Snippet({ text, q }: { text: string; q: string }) {
  const at = text.toLowerCase().indexOf(q.toLowerCase())
  if (at < 0) return <>{text}</>
  const from = Math.max(0, at - BEFORE)
  return (
    <>
      {from ? '…' : ''}
      {text.slice(from, at)}
      <mark>{text.slice(at, at + q.length)}</mark>
      {text.slice(at + q.length)}
    </>
  )
}

export function FoundMessages({ list, q, friends, rooms, me, onOpen }: { list: Found[]; q: string; friends: Friend[]; rooms: Room[]; me: string; onOpen: () => void }) {
  const t = useT()
  return (
    <>
      {list.map((m) => {
        const friend = m.room ? undefined : friends.find((f) => f.userId === m.id)
        const group = m.room ? rooms.find((r) => r.id === m.id) : undefined
        const title = friend?.nickname || group?.title || ''
        if (!title) return null
        const open = () => {
          void (m.room ? openRoomChat(m.id, title) : openChat(m.id, title))
          useJump.setState({ id: m.messageId })
          onOpen()
        }
        return (
          <button key={m.messageId} className="tg-row" data-private data-track="chat_open_found" onClick={open}>
            <Face friend={friend} group={group} size={48} me={me} />
            <span className="tg-row-t">
              <span>
                <b>
                  <bdi>{title}</bdi>
                </b>
                <time>{chatWhen(m.ts)}</time>
              </span>
              <span>
                <span className="tg-line">
                  {m.me ? <em>{t('Ты')}: </em> : m.room ? <em>{m.from}: </em> : null}
                  <Snippet text={m.text} q={q.trim()} />
                </span>
              </span>
            </span>
          </button>
        )
      })}
    </>
  )
}
