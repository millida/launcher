import { useEffect, useState, type KeyboardEvent } from 'react'
import { pluralForm, useT } from '../../i18n'
import { api, hasMillidaAccount } from '../../lib/api'
import { DEMO_USER } from '../../lib/demo'
import { clock, endsSoon, pickMyServer, serverKind, wakePercent } from '../../lib/myServer'
import { liveInterval } from '../../lib/liveInterval'
import { track } from '../../lib/telemetry'
import { usePolling } from '../../lib/usePolling'
import type { HostServer } from '../../screens/Hosting'
import { openMyServer } from '../../state/hostingEntry'
import { playMine, useMyServerPlay } from '../../state/myServerPlay'
import { loadOwnServers, useOwnServers } from '../../state/ownServers'
import { Head } from '../Head'
import { Icon } from '../Icon'
import { HubTile } from './HubTile'
import '../../styles/pixel/hubtile.css'
import '../../styles/pixel/my-server-tile.css'
import '../../styles/pixel/tile-play.css'

/**
 * Плитка «Мой сервер». Нет сервера — прежняя «Свой сервер» (HubTile). Есть — живая: кто сейчас играет, спит, просыпается,
 * упал, кончается. Зелёная кнопка играет одним нажатием, остальная плитка открывает сам сервер, без списка.
 */
export function MyServerTile({ on }: { on: boolean }) {
  const list = useOwnServers((s) => s.list)
  const mine = hasMillidaAccount() || DEMO_USER
  useEffect(() => {
    if (on && mine) void loadOwnServers()
  }, [on, mine])
  const s = list ? pickMyServer(list) : null
  const busy = !!s && serverKind(s.status) === 'wait'
  usePolling(() => void loadOwnServers(), busy ? 6000 : 60_000, { enabled: on && mine && !!s, immediate: false, hiddenMs: 0, realtime: busy ? undefined : 'hosting' })
  return s ? <LiveTile s={s} on={on} /> : <HubTile kind="server" />
}

interface Player {
  name: string
  uuid?: string
}

/** Кто на сервере прямо сейчас: спрашиваем, только пока там кто-то есть и лобби на экране. */
function usePlayers(s: HostServer, on: boolean): Player[] {
  const [list, setList] = useState<Player[]>([])
  const live = serverKind(s.status) === 'play' && !!s.playersOnline
  usePolling(
    () =>
      void api<{ players?: Player[] }>('/hosting/servers/' + encodeURIComponent(s.id) + '/online')
        .then((r) => setList(r?.players || []))
        .catch(() => {}),
    30_000,
    { enabled: on && live, hiddenMs: 0 },
  )
  return live ? list : []
}

/** Секунды с начала пробуждения. */
function useElapsed(since: number): number {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!since) return
    setNow(Date.now())
    return liveInterval(() => setNow(Date.now()), 1000)
  }, [since])
  return since ? Math.max(0, now - since) : 0
}

export function LiveTile({ s, on, wakeAt }: { s: HostServer; on: boolean; /** Только для показа: момент начала пробуждения. */ wakeAt?: number }) {
  const t = useT()
  const flow = useMyServerPlay()
  const players = usePlayers(s, on)
  const kind = serverKind(s.status)
  const waking = flow.id === s.id || kind === 'wait'
  const [since, setSince] = useState(0)
  useEffect(() => setSince(waking ? flow.since || wakeAt || Date.now() : 0), [waking, flow.since, wakeAt])
  const gone = useElapsed(since)
  const days = endsSoon(s)
  const n = kind === 'play' ? s.playersOnline || 0 : 0
  const look = waking ? 'wait' : kind === 'off' ? 'off' : kind

  const open = () => {
    track('hosting_open', { from: look })
    openMyServer(s.id, 'lobby_tile', look === 'off' ? 'plan' : undefined)
  }
  const play = () => void playMine(s, 'lobby_tile', () => openMyServer(s.id, 'lobby_trouble'))
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
    e.preventDefault()
    open()
  }

  const line = waking
    ? t('Просыпается') + ' ' + clock(gone)
    : look === 'crash'
      ? t('Сервер упал')
      : look === 'off'
        ? t('Срок закончился')
        : n
          ? pluralForm(n, t('{n} играет', { n }), t('{n} играют', { n }), t('{n} играют', { n }))
          : days !== null
            ? days
              ? pluralForm(days, t('Остался {n} день', { n: days }), t('Осталось {n} дня', { n: days }), t('Осталось {n} дней', { n: days }))
              : t('Последний день')
          : look === 'play'
            ? t('Работает')
            : t('Спит')
  const act = look === 'crash' ? t('Починить') : t('Играть')

  return (
    <div
      role="button"
      tabIndex={0}
      className={'ht ht-server mst is-' + look + (n ? ' has-people' : days !== null && !waking ? ' is-ending' : '')}
      data-sound="nav"
      data-track="tile_server"
      data-section="lobby_tiles"
      data-kind={look}
      data-cap={line}
      onClick={open}
      onKeyDown={onKey}
      aria-label={t('Мой сервер') + ': ' + line}
    >
      <span className="ht-frame" aria-hidden="true">
        <span className="ht-plate">
          <span className="ht-rays" />
          <span className="ht-edge-t" />
        </span>
      </span>
      <span className="ht-artbox" aria-hidden="true">
        <img className="ht-art" src="/lobby/pair@2x.webp" alt="" draggable={false} />
        {look === 'sleep' ? (
          <span className="mst-zz">
            <i>z</i>
            <i>z</i>
            <i>z</i>
          </span>
        ) : null}
      </span>
      <span className="ht-band">
        <b className="ht-title">{t('Мой сервер')}</b>
        <span className="ht-sub mst-line">
          <i className="mst-dot" />
          <span>{line}</span>
        </span>
        {waking ? (
          <span className="mst-bar" aria-hidden="true">
            <i style={{ transform: 'scaleX(' + Math.max(0.03, wakePercent(gone) / 100) + ')' }} />
          </span>
        ) : null}
      </span>
      {n ? (
        <span className="mst-heads" aria-hidden="true">
          {players.slice(0, 3).map((p) => (
            <Head key={p.uuid || p.name} nick={p.name} size={26} />
          ))}
          {n > 3 ? <b>+{n - 3}</b> : null}
        </span>
      ) : null}
      {waking ? null : look === 'off' ? null : (
        <button
          type="button"
          className="btn sm primary mst-play"
          aria-label={act}
          data-sound="open"
          data-track={look === 'crash' ? 'tile_server_fix' : 'tile_server_play'}
          onClick={(e) => {
            e.stopPropagation()
            play()
          }}
        >
          <Icon id={look === 'crash' ? 'i-hammer' : 'i-play'} flat />
        </button>
      )}
    </div>
  )
}
