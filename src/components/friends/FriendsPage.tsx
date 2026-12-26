import { useState } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { api } from '../../lib/api'
import { apiErrorText } from '../../lib/apiError'
import { showToast } from '../../state/ui'
import { loadFriends } from '../../state/friends'
import type { FriendRequest } from '../../state/friends'
import { newFriend } from './newFriend'
import { cancelRequest, declineRequest } from './requestOps'
import { useT } from '../../i18n'
import '../../styles/pixel/friends-page.css'

export type FpSection = 'friends' | 'requests' | 'invite'

const reduced = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

export const scrollToSection = (id: FpSection) =>
  document.getElementById('fp-' + id)?.scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' })

const OUT_MS = 160
/** Плашка гаснет, потом уходит из списка: нажатие видно сразу, а не после ответа службы. */
function useLeave() {
  const [out, setOut] = useState(false)
  const leave = (then: () => void) => {
    if (out) return
    setOut(true)
    window.setTimeout(then, reduced() ? 0 : OUT_MS)
  }
  return { out, leave }
}

/** Входящая заявка одной строкой: принять или отклонить. */
export function ReqRow({ r }: { r: FriendRequest }) {
  const t = useT()
  const { out, leave } = useLeave()
  return (
    <div className={'fp-row req' + (out ? ' is-out' : '')} data-private>
      <span className="mk-px-ring" />
      <Head nick={r.nickname} src={r.avatarUrl || undefined} size={48} />
      <span className="fp-txt">
        <b className="fp-nick"><bdi>{r.nickname || ''}</bdi></b>
      </span>
      <button
        className="tg-quiet"
        data-track="friend_accept"
        onClick={() =>
          void api('/friends/accept', { method: 'POST', body: JSON.stringify({ id: r.id }) })
            .then(() => newFriend(r.nickname || '', r.avatarUrl))
            .catch((e) => showToast(apiErrorText(e, t('Не удалось принять заявку')), 'error'))
            .finally(() => void loadFriends())
        }
      >
        {t('Принять')}
      </button>
      <button
        className="tg-ic"
        aria-label={t('Отклонить')}
        data-track="friend_decline"
        onClick={() => leave(() => declineRequest(r))}
      >
        <Icon id="i-x" flat />
      </button>
    </div>
  )
}

/** Отправленная заявка: ждёт ответа, можно отменить. */
export function SentRow({ r }: { r: FriendRequest }) {
  const t = useT()
  const { out, leave } = useLeave()
  return (
    <div className={'fp-row req off' + (out ? ' is-out' : '')} data-private>
      <span className="mk-px-ring" />
      <Head nick={r.nickname} src={r.avatarUrl || undefined} size={48} />
      <span className="fp-txt">
        <b className="fp-nick"><bdi>{r.nickname || ''}</bdi></b>
        <span className="fp-st">{t('Ждёт ответа')}</span>
      </span>
      <button
        className="tg-quiet"
        data-track="friend_request_cancel"
        onClick={() => leave(() => cancelRequest(r))}
      >
        {t('Отменить')}
      </button>
    </div>
  )
}
