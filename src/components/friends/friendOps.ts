import { api } from '../../lib/api'
import { apiErrorText } from '../../lib/apiError'
import { trackFailure } from '../../lib/telemetry'
import { t } from '../../i18n'
import { uiConfirm } from '../../state/confirm'
import { loadFriends, type Friend } from '../../state/friends'
import { showToast } from '../../state/ui'

/** Кого-то заблокировали: список на экране «Друзья» перечитывает себя. */
export const BLOCKED_EVENT = 'm-friends-blocked'

/** Убрать из друзей. `true` — человек подтвердил. */
export async function removeFriend(f: Friend): Promise<boolean> {
  const nick = f.nickname || ''
  if (!(await uiConfirm(t('Убрать {nick} из друзей?', { nick }), { confirmLabel: t('Убрать') }))) return false
  void api('/friends/remove', { method: 'POST', body: JSON.stringify({ userId: f.userId }) })
    .then(() => showToast(t('{nick} удалён из друзей', { nick }), 'ok', 'delete'))
    .catch((e) => {
      trackFailure('friends', e, { step: 'remove' })
      showToast(apiErrorText(e, t('Не удалось убрать из друзей')), 'error')
    })
    .finally(() => void loadFriends())
  return true
}

export async function blockFriend(f: Friend): Promise<boolean> {
  const nick = f.nickname || ''
  const ok = await uiConfirm(t('Заблокировать {nick}? Он пропадёт из друзей и не сможет писать.', { nick }), {
    confirmLabel: t('Заблокировать'),
  })
  if (!ok) return false
  try {
    await api('/friends/block', { method: 'POST', body: JSON.stringify({ userId: f.userId }) })
  } catch (e) {
    trackFailure('friends', e, { step: 'block' })
    showToast(apiErrorText(e, t('Не удалось заблокировать')), 'error')
    return false
  }
  // Служба пока только записывает блокировку, дружба остаётся (аудит F1):
  // убираем из друзей сами, чтобы обещание в вопросе было правдой.
  await api('/friends/remove', { method: 'POST', body: JSON.stringify({ userId: f.userId }) }).catch(() => {})
  showToast(t('{nick} заблокирован и убран из друзей', { nick }))
  void loadFriends()
  window.dispatchEvent(new Event(BLOCKED_EVENT))
  return true
}
