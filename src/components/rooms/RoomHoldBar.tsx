import { useEffect, useState } from 'react'
import { Icon } from '../Icon'
import { cancelPlay } from '../../lib/roomJoin'
import { useRoomHold } from '../../state/roomHold'
import { useUi } from '../../state/ui'
import { tx, useT } from '../../i18n'
import '../../styles/pixel/rooms-v4.css'

/** «Запускаем игру… место держим 4:56» с ходом загрузки сборки; не получилось — причина и «Закрыть». */
export function RoomHoldBar() {
  const t = useT()
  const room = useRoomHold((s) => s.room)
  const until = useRoomHold((s) => s.until)
  const error = useRoomHold((s) => s.error)
  const pre = useUi((s) => s.prelaunch)
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!room) return
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [room])
  useEffect(() => {
    // Время брони вышло: место освободилось, плашка уходит; ошибку не прячем.
    if (room && !error && now > until + 1000) useRoomHold.getState().clear()
  }, [now, until, room, error])
  // Сообщения выходят внизу справа: пока плашка на экране, они встают выше неё (pixel/rooms-v4.css).
  const shown = !!room
  useEffect(() => {
    document.documentElement.toggleAttribute('data-hold', shown)
    return () => document.documentElement.removeAttribute('data-hold')
  }, [shown])
  if (!room) return null
  const s = Math.max(0, Math.round((until - now) / 1000))
  const time = Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
  const pct = pre.open ? Math.max(0, Math.min(100, Math.round(pre.pct))) : null
  return (
    <div className={'rhold' + (error ? ' bad' : '')} role={error ? 'alert' : 'status'}>
      <Icon id={error ? 'i-alert' : 'i-clock'} />
      <span className="rhold-txt">
        <b>{error ? t('Не удалось запустить игру: {error}', { error: tx(error) }) : t('Запускаем игру… место держим {time}', { time })}</b>
        <i>{room.name}</i>
        {!error ? (
          <span className="rhold-bar" aria-hidden="true">
            {pct !== null ? <u style={{ width: pct + '%' }} /> : <u className="run" />}
          </span>
        ) : null}
      </span>
      {pre.open && !error && pre.msg ? <span className="rhold-msg">{pre.msg}</span> : null}
      <button className="btn secondary" onClick={cancelPlay}>
        {error ? t('Закрыть') : t('Отмена')}
      </button>
    </div>
  )
}
