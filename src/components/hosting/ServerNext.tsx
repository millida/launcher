import { useState } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { Overlay } from '../v8/Overlay'
import { AddToServerButton } from './AddToServerButton'
import { useT } from '../../i18n'
import { api } from '../../lib/api'
import { encodeInvite } from '../../lib/invite'
import { useFriends } from '../../state/friends'
import { showToast } from '../../state/ui'
import '../../styles/pixel/hosting-funnel.css'

const DAY = 86_400_000

/**
 * Полоса действий на экране своего сервера: подписка и «Продлить», «Поставить карту», «Позвать друзей».
 * «Продлить» открывает тот же выбор тарифа, что и «Сменить тариф» (оплату ведёт он, здесь её нет);
 * карта ставится тем же каталогом «На сервер»; приглашение уходит тем же сообщением, что и «Позвать» в списке.
 */
export function ServerNext({
  server,
  address,
  free,
  until,
  onRenew,
}: {
  server: { id: string; name: string }
  address: string
  free: boolean
  until?: string | null
  onRenew: () => void
}) {
  const t = useT()
  const [inv, setInv] = useState(false)
  const left = until ? Math.ceil((new Date(until).getTime() - Date.now()) / DAY) : null
  const warn = !free && left != null && left <= 3
  return (
    <div className="fn-strip">
      <div className={'fn-cell' + (warn ? ' fn-warn' : '')}>
        <i className="mk-px-ring" aria-hidden="true" />
        <span>{t('Подписка')}</span>
        <b>{free ? t('Бесплатно') : left == null ? '—' : left > 0 ? t('Осталось {n} дн.', { n: left }) : t('Закончилась')}</b>
        <button className="btn md primary" data-track="host_renew" onClick={onRenew}>
          <Icon id="i-clock" /> {free ? t('Сменить тариф') : t('Продлить')}
        </button>
      </div>
      <div className="fn-cell">
        <i className="mk-px-ring" aria-hidden="true" />
        <span>{t('Карта')}</span>
        <b>{t('Играть на своей карте')}</b>
        <AddToServerButton servers={[server]} section="maps" label={t('Поставить карту')} track="host_set_map" icon="i-map" className="btn md secondary" />
      </div>
      <div className="fn-cell">
        <i className="mk-px-ring" aria-hidden="true" />
        <span>{t('Друзья')}</span>
        <b>{t('Играть вместе')}</b>
        <button className="btn md secondary" data-track="host_invite_friends" onClick={() => setInv(true)}>
          <Icon id="i-send" /> {t('Позвать друзей')}
        </button>
      </div>
      {inv ? <InviteFriends name={server.name} address={address} onClose={() => setInv(false)} /> : null}
    </div>
  )
}

function InviteFriends({ name, address, onClose }: { name: string; address: string; onClose: () => void }) {
  const t = useT()
  const friends = useFriends((s) => s.friends).filter((f) => f.online)
  const [sent, setSent] = useState<Record<string, boolean>>({})
  const send = async (uid: string, nick: string) => {
    if (!address) {
      showToast(t('Сервер ещё запускается — адрес появится позже'), 'error')
      return
    }
    try {
      await api('/friends/chat/' + encodeURIComponent(uid), { method: 'POST', body: JSON.stringify({ text: encodeInvite(address, name) }) })
      setSent((s) => ({ ...s, [uid]: true }))
      showToast(t('Приглашение отправлено: {nick}', { nick }))
    } catch {
      showToast(t('Не получилось — попробуй ещё раз'), 'error')
    }
  }
  return (
    <Overlay center size={480} title={t('Позвать друзей')} onClose={onClose}>
      <div className="fn-inv">
        {friends.length ? (
          friends.map((f) => (
            <div className="fn-inv-row" key={f.userId}>
              <Head nick={f.nickname} src={f.avatarUrl || undefined} size={32} />
              <b>{f.nickname}</b>
              <button className="btn sm primary" disabled={sent[f.userId]} data-track="invite_friend" onClick={() => void send(f.userId, f.nickname || '')}>
                {sent[f.userId] ? t('Позвали') : t('Позвать')}
              </button>
            </div>
          ))
        ) : (
          <p className="fn-inv-empty">{t('Никого нет в сети')}</p>
        )}
      </div>
    </Overlay>
  )
}
