import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { announceNow, nightAhead, useAnnounce } from '../../../state/announce'
import { useNightChest } from '../../../state/night'
import { useUi } from '../../../state/ui'
import { useT } from '../../../i18n'
import { chestShot } from '../../daily/ChestArt'
import { filmsOff, openChestFlow } from '../../daily/ChestOpen'
import { clockText } from './clock'
import './night.css'

/** Отсчёт виден последние сутки. */
const AHEAD_MS = 86_400_000
/** Плашка в лобби, справа среди того, что приходит само: до ночи — отсчёт, после — неоткрытый сундук. */
export function NightPlate({ shut }: { /** Окно ночи сейчас на экране. */ shut: boolean }) {
  const t = useT()
  const lobby = useUi((s) => s.screen === 'play')
  const chest = useNightChest()
  const [, tick] = useState(0)
  useAnnounce((s) => s.rev)
  const night = nightAhead()
  // Выключатель ролика действует и до окна, и после него.
  const film = night?.film !== false
  useEffect(() => filmsOff(!film), [film])
  const left = night ? night.from - announceNow() : NaN
  const count = left > 0 && left <= AHEAD_MS
  const on = lobby && !shut && (count || !!chest)
  useEffect(() => {
    // Далеко до ночи — смотрим раз в минуту, идёт отсчёт — каждую секунду.
    const id = window.setInterval(() => !document.hidden && tick((n) => n + 1), on && count ? 1000 : 60_000)
    return () => window.clearInterval(id)
  }, [on, count])
  if (!on) return null
  const body = (
    <>
      <img src={chestShot('COMMON', undefined, 'newyear')} alt="" draggable={false} />
      <span>
        <small>{t('Новогодний сундук')}</small>
        <b>{chest ? t('Открыть') : clockText(left)}</b>
      </span>
      <span className="mk-px-ring" aria-hidden="true" />
    </>
  )
  return createPortal(
    chest ? (
      <button type="button" className="nyp is-ready" data-track="night_plate_open" onClick={() => openChestFlow([chest])}>
        {body}
      </button>
    ) : (
      <div className="nyp">{body}</div>
    ),
    document.querySelector('.lobby-notes') ?? document.body,
  )
}
