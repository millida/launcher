import { useEffect } from 'react'
import { hasMillidaAccount } from '../../lib/api'
import { dailyReady, useDaily } from '../../state/daily'
import { isNewYear, nextResetAt, timerText, todayKey } from '../daily/track'
import { useCountdown } from '../daily/useCountdown'
import { useT } from '../../i18n'
import '../../styles/pixel/hubtile.css'
import '../../styles/pixel/cal-tile.css'

const SEEN_KEY = 'm-nycal-auto'

const seenToday = (day: number): boolean => {
  try {
    return localStorage.getItem(SEEN_KEY) === String(day)
  } catch {
    return true
  }
}

const markSeen = (day: number) => {
  try {
    localStorage.setItem(SEEN_KEY, String(day))
  } catch {}
}

/**
 * Плитка «Новогодний календарь» в лобби: номер сегодняшнего дня на листке, таймер до следующей
 * награды и «!», пока есть что забрать. Окно календаря само открывается один раз в день,
 * если в нём лежит незабранное (владелец 30.11.2026: «не понимаю, где этот календарь»).
 */
export default function CalendarTile() {
  const t = useT()
  const status = useDaily((s) => s.status)
  const signedIn = hasMillidaAccount()
  const calendar = signedIn && isNewYear(status)
  const ready = dailyReady(status)
  const left = useCountdown(nextResetAt(status), calendar && !ready, () => void useDaily.getState().load())

  useEffect(() => {
    if (signedIn) void useDaily.getState().load()
  }, [signedIn])

  const day = status ? todayKey(status) : 0
  useEffect(() => {
    if (!calendar || !ready || seenToday(day)) return
    const timer = window.setTimeout(() => {
      markSeen(day)
      useDaily.getState().setModal(true)
    }, 1800)
    return () => window.clearTimeout(timer)
  }, [calendar, ready, day])

  if (!calendar || !status) return null
  const total = status.season?.cells ?? 31
  const today = Math.min(status.season?.day ?? 1, total)
  const sub = ready ? t('Забрать') : timerText(left)
  const title = t('Новогодний календарь')
  return (
    <button
      type="button"
      className={'ht ht-cal' + (ready ? ' is-gift' : '')}
      data-sound="nav"
      data-track="tile_calendar"
      data-section="lobby_tiles"
      onClick={() => useDaily.getState().setModal(true)}
      aria-label={title + ': ' + today + '/' + total + ', ' + sub}
    >
      <span className="ht-frame" aria-hidden="true">
        <span className="ht-plate">
          <span className="ht-rays" />
          <span className="ht-edge-t" />
        </span>
      </span>
      <span className="ht-artbox" aria-hidden="true">
        <span className="cal-page">
          <i className="cal-rings" />
          <b className="cal-day">{today}</b>
          <small className="cal-of">/{total}</small>
        </span>
      </span>
      <span className="ht-band">
        <b className="ht-title">{title}</b>
        <span className="ht-sub">{sub}</span>
      </span>
      {ready ? (
        <span className="ht-gift" aria-hidden="true">
          !
        </span>
      ) : null}
    </button>
  )
}
