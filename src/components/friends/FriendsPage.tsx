import { Icon } from '../Icon'
import { Head } from '../Head'
import { api } from '../../lib/api'
import { apiErrorText } from '../../lib/apiError'
import { showToast } from '../../state/ui'
import { loadFriends } from '../../state/friends'
import type { FriendRequest } from '../../state/friends'
import { newFriend } from './RequestsTab'
import { useT } from '../../i18n'
import '../../styles/pixel/friends-page.css'

export type FpSection = 'friends' | 'requests' | 'invite'

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export const scrollToSection = (id: FpSection) =>
  document.getElementById('fp-' + id)?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' })

/** Входящая заявка одной строкой: принять или отклонить. */
export function ReqRow({ r }: { r: FriendRequest }) {
  const t = useT()
  return (
    <div className="fp-row req" data-private>
      <span className="mk-px-ring" />
      <Head nick={r.nickname} src={r.avatarUrl || undefined} size={36} />
      <span className="fp-txt">
        <b className="fp-nick"><bdi>{r.nickname || ''}</bdi></b>
      </span>
      <button
        className="btn sm primary"
        data-track="friend_accept"
        onClick={() =>
          void api('/friends/accept', { method: 'POST', body: JSON.stringify({ id: r.id }) })
            .then(() => newFriend(r.nickname || '', r.avatarUrl))
            .catch((e) => showToast(apiErrorText(e, t('Не удалось принять заявку')), 'error'))
            .finally(() => void loadFriends())
        }
      >
        <Icon id="i-check" />
        {t('Принять')}
      </button>
      <button
        className="btn sm secondary fp-x"
        aria-label={t('Отклонить')}
        data-track="friend_decline"
        onClick={() => void api('/friends/decline', { method: 'POST', body: JSON.stringify({ id: r.id }) }).catch(() => {}).finally(() => void loadFriends())}
      >
        <Icon id="i-x" />
      </button>
    </div>
  )
}

/** Отправленная заявка: ждёт ответа, можно отменить. */
export function SentRow({ r }: { r: FriendRequest }) {
  const t = useT()
  return (
    <div className="fp-row req off" data-private>
      <span className="mk-px-ring" />
      <Head nick={r.nickname} src={r.avatarUrl || undefined} size={36} />
      <span className="fp-txt">
        <b className="fp-nick"><bdi>{r.nickname || ''}</bdi></b>
        <span className="fp-st">{t('Ждёт ответа')}</span>
      </span>
      <button
        className="btn sm secondary"
        data-track="friend_request_cancel"
        onClick={() => void api('/friends/cancel', { method: 'POST', body: JSON.stringify({ id: r.id }) }).catch(() => {}).finally(() => void loadFriends())}
      >
        <Icon id="i-x" />
        {t('Отменить')}
      </button>
    </div>
  )
}
