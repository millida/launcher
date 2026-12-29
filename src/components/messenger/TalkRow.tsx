import { useState } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { Ticks } from '../Ticks'
import { EltText } from '../../lib/eltaller'
import { chatWhen } from '../../lib/overlayChats'
import { togglePin, useChatLocal } from '../../state/chatLocal'
import { useChatLines } from '../../state/chatLines'
import { useFriends, type Friend } from '../../state/friends'
import { nickInRooms, type Room } from '../../state/rooms'
import { openPlayerProfile } from '../../state/profileView'
import { useT } from '../../i18n'
import { LegendMark } from '../friends/LegendMark'
import { useFriendActions } from '../friends/useFriendActions'
import { MenuAt, type MenuItem } from './QuietMenu'
import { whereShort, type Talk } from './talks'

/** Лицо в списке: голова и точка «в сети»; у группы — лица участников. */
export function Face({ friend, group, nick, size, me }: { friend?: Friend; group?: Room; nick?: string; size: number; me?: string }) {
  if (group) {
    const others = group.members.filter((m) => m.userId !== me).slice(0, 4)
    return (
      <span className="tg-face group" style={{ width: size, height: size }}>
        {others.length ? others.map((m) => <Head key={m.userId} nick={m.nickname} size={Math.round(size / 2)} />) : <Icon id="i-users" />}
      </span>
    )
  }
  return (
    <span className="tg-face" style={{ width: size, height: size }}>
      <Head nick={friend?.nickname || nick} src={friend?.avatarUrl} size={size} />
      {friend?.online ? <i className={friend.playing || friend.room ? 'play' : ''} /> : null}
    </span>
  )
}

/** Вторая строка чата: печатает → черновик → последнее сообщение. */
function Preview({ t: talk, me }: { t: Talk; me: string }) {
  const t = useT()
  const line = useChatLines((s) => s.by[talk.key])
  const draft = useChatLocal((s) => s.drafts[talk.key])
  const typing = useFriends((s) => (talk.room ? s.chatRoom === talk.id && s.chatTypers.length > 0 : s.chatWith === talk.id && s.chatTyping))
  const active = useFriends((s) => (talk.room ? s.chatRoom : s.chatWith) === talk.id)
  const inside = talk.group?.voice || []
  if (typing) return <span className="tg-line live">{t('печатает…')}</span>
  if (inside.length) return <span className="tg-line live">{t('В разговоре: {names}', { names: inside.map((v) => nickInRooms(v.userId) || '…').join(', ') })}</span>
  if (draft && !active)
    return (
      <span className="tg-line">
        <em className="draft">{t('Черновик:')}</em> <EltText text={draft} />
      </span>
    )
  if (!line) return <span className="tg-line">{talk.friend ? whereShort(talk.friend) : talk.group?.members.filter((m) => m.userId !== me).map((m) => m.nickname).join(', ')}</span>
  const who = talk.room ? (line.me ? t('Ты') : line.from) : ''
  return (
    <span className="tg-line">
      {who ? <em>{who}: </em> : null}
      <EltText text={line.text} />
    </span>
  )
}

export function TalkRow({ talk, on, me, onOpen }: { talk: Talk; on: boolean; me: string; onOpen: () => void }) {
  const t = useT()
  const pinned = useChatLocal((s) => s.pins.includes(talk.key))
  const line = useChatLines((s) => s.by[talk.key])
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  const items: MenuItem[] = [
    { icon: 'i-flag', label: pinned ? t('Открепить') : t('Закрепить'), track: 'chat_pin', run: () => togglePin(talk.key) },
    ...(talk.friend ? [{ icon: 'i-user', label: t('Профиль'), track: 'chat_row_profile', run: () => openPlayerProfile(talk.id, talk.title) }] : []),
  ]
  return (
    <>
      <button
        className={'tg-row' + (on ? ' on' : '')}
        data-private
        data-track={talk.room ? 'chat_open_room' : 'chat_open_dm'}
        data-key={talk.key}
        aria-current={on || undefined}
        onClick={onOpen}
        onContextMenu={(e) => {
          e.preventDefault()
          setMenu({ x: e.clientX, y: e.clientY })
        }}
      >
        <Face friend={talk.friend} group={talk.group} size={48} me={me} />
        <span className="tg-row-t">
          <span>
            <b>
              {talk.room ? <Icon id="i-users" flat /> : null}
              <bdi>{talk.title}</bdi>
              {talk.friend ? <LegendMark id={talk.id} nick={talk.title} size={16} /> : null}
            </b>
            {line?.me && !talk.unread ? <Ticks read={line.read} /> : null}
            {talk.ts ? <time>{chatWhen(talk.ts)}</time> : null}
          </span>
          <span>
            <Preview t={talk} me={me} />
            {talk.unread ? <em className="tg-n">{talk.unread > 99 ? '99+' : talk.unread}</em> : pinned ? <Icon id="i-flag" flat className="tg-pin" /> : null}
          </span>
        </span>
      </button>
      {menu ? <MenuAt {...menu} items={items} close={() => setMenu(null)} /> : null}
    </>
  )
}

/** Папка «Друзья»: человек, чем занят, «Зайти». Нажатие по строке открывает разговор. */
export function PersonRow({ f, on, onOpen }: { f: Friend; on: boolean; onOpen: () => void }) {
  const t = useT()
  const { canJoin, join } = useFriendActions(f)
  const live = f.playing || f.room
  return (
    <div className={'tg-row person' + (on ? ' on' : '')} data-private>
      <button className="tg-hit" data-track="friend_row" aria-label={t('Написать') + ' ' + (f.nickname || '')} onClick={onOpen} />
      <Face friend={f} size={48} />
      <span className="tg-row-t">
        <span>
          <b>
            <bdi>{f.nickname}</bdi>
            <LegendMark id={f.userId} nick={f.nickname} size={16} />
          </b>
        </span>
        <span>
          <span className={'tg-line' + (live ? ' live' : '')}>{live ? t('Играет · {where}', { where: whereShort(f) }) : whereShort(f)}</span>
        </span>
      </span>
      {canJoin ? (
        <button className="tg-quiet" data-track="friend_join" onClick={join}>
          {t('Зайти')}
        </button>
      ) : null}
    </div>
  )
}
