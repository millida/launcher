import { api, hasMillidaAccount } from './api'
import { applyInviteCode, dropInviteCode, normalizeInviteCode, peekInviteCode, rememberInviteCode } from './referrals'
import { pickFriendsTab } from '../components/friends/friendsView'
import { loadFriends, openChat } from '../state/friends'
import { setScreen, showToast } from '../state/ui'
import { t } from '../i18n'

interface Befriended {
  userId: string
  nickname: string | null
  already?: boolean
  requested?: boolean
}

/** Ссылка друга открыта: сразу в друзьях и в чате с ним. Без входа код ждёт его, без службы — доска приглашений, как раньше. */
export async function openFriendLink(raw: string): Promise<void> {
  rememberInviteCode(raw)
  setScreen('friends')
  if (!(await befriendPending())) pickFriendsTab('invite')
}

/** Код, который ждал входа. false — дружбы по нему не вышло, код остаётся для доски приглашений. `quiet` — первый запуск: без чата и подсказок. */
export async function befriendPending(quiet = false): Promise<boolean> {
  const code = normalizeInviteCode(peekInviteCode())
  if (!code || !hasMillidaAccount()) return false
  const friend = await api<Befriended>('/friends/by-code', { method: 'POST', body: JSON.stringify({ code }) }).catch(() => null)
  if (!friend?.userId) return false
  // Новичку код засчитывает приглашение; давнему игроку служба откажет — ему достаточно дружбы.
  await applyInviteCode(code).catch(() => {})
  dropInviteCode()
  if (quiet) return loadFriends().then(() => true, () => true)
  const nick = friend.nickname || t('Друг')
  if (friend.requested) {
    showToast(t('Заявка отправлена'))
    return true
  }
  if (!friend.already) showToast(t('{nick} теперь в друзьях', { nick }), 'ok', 'achievement')
  await loadFriends().catch(() => {})
  void openChat(friend.userId, nick)
  return true
}
