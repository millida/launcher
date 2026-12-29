import type { ReactNode } from 'react'
import { Icon } from '../Icon'
import { CallTool, InvitePlay, RoomCallTool } from '../Chat'
import { StreakFire } from '../friends/StreakFire'
import { LegendMark } from '../friends/LegendMark'
import { blockFriend, removeFriend } from '../friends/friendOps'
import { useFriendActions } from '../friends/useFriendActions'
import { plural } from '../../lib/format'
import { chatKey } from '../../lib/overlayChats'
import { statusText } from '../../lib/friendStatus'
import { togglePin, useChatLocal } from '../../state/chatLocal'
import { useChatSafety } from '../../state/chatSafety'
import { useFriendStreaks } from '../../state/friendStreaks'
import { useFriends, type Friend } from '../../state/friends'
import { openPlayerProfile } from '../../state/profileView'
import { openRoomManage, type Room } from '../../state/rooms'
import { useT } from '../../i18n'
import { Face } from './TalkRow'
import { MenuButton, type MenuItem } from './QuietMenu'
import { whereShort } from './talks'

function Shell({ face, title, sub, live, onTitle, children, onBack }: { face: ReactNode; title: ReactNode; sub: string; live: boolean; onTitle: () => void; children: ReactNode; onBack: () => void }) {
  const t = useT()
  return (
    <header className="tg-head" data-private>
      <button className="tg-ic tg-back" aria-label={t('Назад')} data-track="chat_back" onClick={onBack}>
        <Icon id="i-chev-l" flat />
      </button>
      <button className="tg-who" data-track="chat_profile" onClick={onTitle}>
        {face}
        <span>
          <b>{title}</b>
          <small className={live ? 'live' : ''}>{sub}</small>
        </span>
      </button>
      {children}
    </header>
  )
}

const useShared = (key: string): MenuItem[] => {
  const t = useT()
  const pinned = useChatLocal((s) => s.pins.includes(key))
  const { filter, setFilter } = useChatSafety()
  return [
    { icon: 'i-flag', label: pinned ? t('Открепить') : t('Закрепить'), track: 'chat_pin', run: () => togglePin(key) },
    { icon: 'i-shield', label: filter ? t('Показывать мат') : t('Скрывать мат'), track: 'chat_filter', run: () => setFilter(!filter) },
  ]
}

function Join({ f }: { f: Friend }) {
  const t = useT()
  const { canJoin, join } = useFriendActions(f)
  return canJoin ? (
    <button className="tg-go" data-track="friend_join" onClick={join}>
      {t('Зайти')}
    </button>
  ) : null
}

/** Шапка разговора с человеком: узкая, как в Telegram; всё редкое — под «⋯». */
export function PeerHead({ uid, nick, f, onBack }: { uid: string; nick: string; f?: Friend; onBack: () => void }) {
  const t = useT()
  const typing = useFriends((s) => s.chatTyping)
  const streak = useFriendStreaks((s) => s.byId[uid])
  const profile = () => openPlayerProfile(uid, nick)
  const live = !!f && !!(f.playing || f.room)
  const items: MenuItem[] = [
    { icon: 'i-user', label: t('Профиль'), track: 'chat_menu_profile', run: profile },
    ...useShared(chatKey(uid, false)),
    ...(f
      ? [
          { icon: 'i-x', label: t('Убрать из друзей'), track: 'friend_remove', run: () => void removeFriend(f) },
          { icon: 'i-ban', label: t('Заблокировать'), track: 'friend_block', danger: true, run: () => void blockFriend(f) },
        ]
      : []),
  ]
  return (
    <Shell
      face={<Face friend={f} nick={nick} size={40} />}
      title={
        <>
          <bdi>{nick}</bdi>
          <LegendMark id={uid} nick={nick} size={16} />
          <StreakFire n={streak} />
        </>
      }
      sub={typing ? t('печатает…') : f ? (live ? t('играет · {where}', { where: whereShort(f) }) : statusText(f)) : ''}
      live={typing || live}
      onTitle={profile}
      onBack={onBack}
    >
      {f ? <Join f={f} /> : null}
      <CallTool uid={uid} nick={nick} />
      <InvitePlay target={{ id: uid, nick }} />
      <MenuButton icon="i-dots" label={t('Ещё')} track="chat_more" items={items} />
    </Shell>
  )
}

/** «4 участника, 2 в сети»: в сети — я и мои друзья из этой группы. */
function membersText(room: Room, me: string, t: ReturnType<typeof useT>): string {
  const live = new Set(useFriends.getState().friends.filter((f) => f.online).map((f) => f.userId))
  const n = room.members.length
  const online = room.members.filter((m) => m.userId === me || live.has(m.userId)).length
  return n + ' ' + plural(n, t('участник'), t('участника'), t('участников')) + ', ' + t('{n} в сети', { n: online })
}

export function GroupHead({ room, me, onBack }: { room: Room; me: string; onBack: () => void }) {
  const t = useT()
  const typers = useFriends((s) => s.chatTypers)
  const inside = room.voice?.length || 0
  const manage = () => openRoomManage(room.id)
  const items: MenuItem[] = [{ icon: 'i-users', label: t('Участники группы'), track: 'room_manage', run: manage }, ...useShared(chatKey(room.id, true))]
  return (
    <Shell
      face={<Face group={room} size={40} me={me} />}
      title={<bdi>{room.title}</bdi>}
      sub={typers.length ? t('{name} печатает…', { name: typers[0]! }) : inside ? t('в разговоре {n}', { n: inside }) : membersText(room, me, t)}
      live={!!typers.length || !!inside}
      onTitle={manage}
      onBack={onBack}
    >
      <RoomCallTool room={room} />
      <InvitePlay target={{ id: room.id, nick: room.title, room: true }} />
      <MenuButton icon="i-dots" label={t('Ещё')} track="chat_more" items={items} />
    </Shell>
  )
}
