import { useMemo, useState } from 'react'
import { create } from 'zustand'
import { Overlay } from '../v8/Overlay'
import { Icon } from '../Icon'
import { offPlatformReason } from '../../lib/offPlatform'
import { ensureChatRules } from '../../state/chatSafety'
import { useChatLocal } from '../../state/chatLocal'
import { forwardChatMessage, useFriends, type ChatMessage } from '../../state/friends'
import { useRooms } from '../../state/rooms'
import { showToast } from '../../state/ui'
import { useT } from '../../i18n'
import { Face } from './TalkRow'
import { allTalks, people, talkMatches, talkOfFriend, type Talk } from './talks'

/** Какое сообщение пересылают; null — окно закрыто. */
export const useForward = create<{ m: ChatMessage | null }>(() => ({ m: null }))

/** «Переслать»: выбрать чат — и сообщение уже там. */
export function ForwardPicker() {
  const t = useT()
  const m = useForward((s) => s.m)
  const friends = useFriends((s) => s.friends)
  const rooms = useRooms((s) => s.rooms)
  const me = useRooms((s) => s.me)
  const pins = useChatLocal((s) => s.pins)
  const [q, setQ] = useState('')
  const list = useMemo(() => {
    const talks = allTalks(friends, rooms, pins)
    const seen = new Set(talks.map((x) => x.key))
    const rest = people(friends).map(talkOfFriend).filter((x) => !seen.has(x.key))
    const low = q.trim().toLowerCase()
    return [...talks, ...rest].filter((x) => !low || talkMatches(x, low))
  }, [friends, rooms, pins, q])
  if (!m) return null
  const close = () => {
    setQ('')
    useForward.setState({ m: null })
  }
  const send = async (to: Talk) => {
    close()
    if (!(await ensureChatRules())) return
    forwardChatMessage(m, to.id, to.room)
      .then(() => showToast(t('Переслано: {name}', { name: to.title })))
      .catch((e) => showToast(offPlatformReason(e) || t('Не удалось переслать'), 'error'))
  }
  return (
    <Overlay title={t('Переслать')} onClose={close} center size={440} backdrop>
      <div className="tg-forward" data-private>
        <label className="tg-find">
          <Icon id="i-search" flat />
          <input autoFocus placeholder={t('Кому')} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && list[0] && void send(list[0])} />
        </label>
        <div>
          {list.map((x) => (
            <button key={x.key} className="tg-row" data-track="msg_forward_to" onClick={() => void send(x)}>
              <Face friend={x.friend} group={x.group} size={40} me={me} />
              <span className="tg-row-t">
                <span>
                  <b>
                    <bdi>{x.title}</bdi>
                  </b>
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </Overlay>
  )
}
