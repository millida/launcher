import { create } from 'zustand'
import type { Friend, FriendRequest } from '../../state/friends'

/** С чем открыть «Друзья»: заявки или приглашение. Экран ленивый: он забирает просьбу, когда появится, — событие, посланное раньше, терялось. */
export type FriendsTab = 'requests' | 'invite'
export const useFriendsTab = create<{ tab: FriendsTab | null }>(() => ({ tab: null }))
export const pickFriendsTab = (tab: FriendsTab) => useFriendsTab.setState({ tab })

/// Ник Minecraft: 3–16 символов латиницы, цифр и подчёркивания. Только такую
/// строку поле предлагает отправить заявкой — «вася петя» заявкой не станет.
const MC_NICK = /^[A-Za-z0-9_]{3,16}$/
export const isMcNick = (s: string): boolean => MC_NICK.test(s.trim())

export const norm = (s?: string | null): string => (s || '').trim().toLowerCase()

/**
 * Строка «Добавить «ник»» появляется, когда набранное похоже на ник и такого
 * человека нет ни в друзьях, ни в отправленных заявках, и это не свой ник.
 */
export function addCandidate(
  q: string,
  friends: Friend[],
  reqOut: FriendRequest[],
  myNick: string,
): string {
  const nick = q.trim()
  if (!isMcNick(nick)) return ''
  const n = norm(nick)
  if (n === norm(myNick)) return ''
  if (friends.some((f) => norm(f.nickname) === n || norm(f.gameNick) === n)) return ''
  if (reqOut.some((r) => norm(r.nickname) === n)) return ''
  return nick
}
