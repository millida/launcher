import { create } from 'zustand'
import { useFriends, openChat, openRoomChat } from './friends'
import { useRooms } from './rooms'
import { setScreen, useUi, type ScreenId } from './ui'

/** Разговор открыли с другого экрана (хостинг, магазин) — «Назад» ведёт туда. */
export const useChatFrom = create<{ from: ScreenId | null }>(() => ({ from: null }))

/**
 * Переписка живёт на экране «Друзья» справа от списка (владелец 26.12.2026: «хуй пойми, где сообщение, где друзья» —
 * двух экранов больше нет). Все, кто открывает разговор — строка друга, уведомление, звонок, хостинг, ссылка
 * millida:// — зовут openChat / openRoomChat; экран включается здесь, по факту открытия, одним местом на лаунчер.
 *
 * `chatOpen` значит «разговор на экране»: пока он true, пришедшее сообщение считается прочитанным (App.tsx), поэтому
 * уход с экрана его снимает.
 */
/** Счётчик непрочитанного ведёт к тому, кто написал последним. */
export function openMessages() {
  const { friends } = useFriends.getState()
  const last = friends.filter((f) => f.unread).sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0))[0]
  const room = useRooms.getState().rooms.filter((r) => r.unread).sort((a, b) => (b.lastMessageAt || 0) - (a.lastMessageAt || 0))[0]
  if (last && (last.lastMessageAt || 0) >= (room?.lastMessageAt || 0)) return void openChat(last.userId, last.nickname || '')
  if (room) return void openRoomChat(room.id, room.title)
  setScreen('friends')
}

/** Закрыть разговор: справа снова те, кто играет. */
export const closeTalk = () => useFriends.getState().set({ chatOpen: false, chatWith: '', chatRoom: '' })

let wired = false

export function initChatScreen() {
  if (wired) return
  wired = true
  useFriends.subscribe((s, p) => {
    if (!s.chatOpen) return
    const moved = !p.chatOpen || s.chatWith !== p.chatWith || s.chatRoom !== p.chatRoom
    const now = useUi.getState().screen
    if (!moved || now === 'friends') return
    useChatFrom.setState({ from: now === 'play' ? null : now })
    setScreen('friends')
  })
  useUi.subscribe((s, p) => {
    if (p.screen !== 'friends' || s.screen === 'friends') return
    useChatFrom.setState({ from: null })
    if (useFriends.getState().chatOpen) closeTalk()
  })
}
