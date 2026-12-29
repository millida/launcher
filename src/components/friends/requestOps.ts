import { api } from '../../lib/api'
import { apiErrorText } from '../../lib/apiError'
import { trackFailure } from '../../lib/telemetry'
import { t } from '../../i18n'
import { hideRequest, loadFriends, type FriendRequest } from '../../state/friends'
import { showToast } from '../../state/ui'

/** Столько «Вернуть» стоит внизу; отказ уходит на службу после. */
export const UNDO_MS = 5000

const waiting = new Map<string, () => void>()

const send = (path: string, r: FriendRequest, back: () => void) =>
  api(path, { method: 'POST', body: JSON.stringify({ id: r.id }) })
    .catch((e) => {
      trackFailure('friends', e, { step: path })
      back()
      showToast(apiErrorText(e, t('Не получилось — попробуй ещё раз')), 'error')
    })
    .finally(() => void loadFriends())

/** Крестик у входящей: заявка уходит сразу, пять секунд её можно вернуть. Раньше отказ службы молчал, и кнопка казалась мёртвой. */
export function declineRequest(r: FriendRequest): void {
  const back = hideRequest(r)
  const go = () => {
    window.clearTimeout(timer)
    waiting.delete(r.id)
    void send('/friends/decline', r, back)
  }
  const timer = window.setTimeout(go, UNDO_MS)
  waiting.set(r.id, go)
  const undo = () => {
    window.clearTimeout(timer)
    waiting.delete(r.id)
    back()
  }
  showToast(t('Отклонено'), 'ok', undefined, { label: t('Вернуть'), run: undo }, UNDO_MS)
}

/** «Отменить» у своей заявки: уходит сразу, служба отказала — возвращается с причиной. */
export function cancelRequest(r: FriendRequest): void {
  void send('/friends/cancel', r, hideRequest(r))
}

// Закрыли окно раньше пяти секунд: отказ всё равно уходит.
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => waiting.forEach((go) => go()))
