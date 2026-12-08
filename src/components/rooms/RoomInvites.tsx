import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { api } from '../../lib/api'
import { joinFriendRoom } from '../../lib/roomJoin'
import { showToast } from '../../state/ui'
import { useT } from '../../i18n'
import '../../styles/pixel/rooms-v4.css'

interface Invite {
  id: string
  from: string
  roomId: string
  roomName: string
}

const POLL_MS = 6000

const parse = (raw: unknown): Invite[] =>
  (Array.isArray((raw as { invites?: unknown })?.invites) ? (raw as { invites: unknown[] }).invites : [])
    .map((x) => (x || {}) as Record<string, unknown>)
    .filter((o) => o.id && o.roomId)
    .map((o) => ({ id: String(o.id), from: String(o.from ?? o.nick ?? ''), roomId: String(o.roomId), roomName: String(o.roomName ?? '') }))

/**
 * Приглашение «Позвать в комнату»: раз в несколько секунд читаем `GET /v2/rooms/invites`;
 * баннер «Kirpich зовёт в SkyFarm» — «Войти» сразу ведёт в комнату (бронь, загрузка, вход), «Нет» убирает приглашение.
 */
export function RoomInvites() {
  const t = useT()
  const [list, setList] = useState<Invite[]>([])
  const [gone, setGone] = useState<Set<string>>(new Set())

  useEffect(() => {
    let live = true
    const pull = () =>
      api<unknown>('/rooms/invites')
        .then((r) => live && setList(parse(r)))
        .catch(() => {})
    void pull()
    const id = setInterval(pull, POLL_MS)
    return () => {
      live = false
      clearInterval(id)
    }
  }, [])

  const drop = (iv: Invite) => {
    setGone((s) => new Set(s).add(iv.id))
    void api('/rooms/invites/' + encodeURIComponent(iv.id), { method: 'DELETE' }).catch(() => {})
  }
  const enter = (iv: Invite) => {
    drop(iv)
    showToast(t('Место за тобой на 5 минут'))
    void joinFriendRoom(iv.roomId, () => {})
  }

  const iv = list.find((x) => !gone.has(x.id))
  if (!iv) return null
  return (
    <div className="rinv" role="alert">
      <Head nick={iv.from} size={32} />
      <b>{t('{nick} зовёт в {name}', { nick: iv.from, name: iv.roomName })}</b>
      <button className="btn primary" data-track="room_invite_accept" onClick={() => enter(iv)}>
        <Icon id="i-login" />
        {t('Войти')}
      </button>
      <button className="btn secondary" data-track="room_invite_decline" onClick={() => drop(iv)}>
        {t('Нет')}
      </button>
    </div>
  )
}
