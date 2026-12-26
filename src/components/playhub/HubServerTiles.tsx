import { Icon } from '../Icon'
import { useServerJoin, versionRange } from '../ServerRow'
import { blockArt, modeTitle } from './data'
import { blockFor, serverTint } from '../catalog/itemView'
import { useRatingFeed } from '../../state/ratingFeed'
import { openServerDetail } from '../../state/serverDetail'
import { serverMode, useLobby } from '../../state/lobbyMode'
import { licenseRequired } from '../../state/servers'
import { quickJoin } from '../../lib/joinServer'
import { joinAddr } from '../../lib/ownServer'
import { fmtN } from '../../lib/format'
import { onlineHonestMode } from '../../lib/onlineHonest'
import { openExt } from '../../lib/api'
import { RATING_ADD_URL } from '../../screens/Servers'
import type { SnapshotServer } from '../../lib/snapshot'
import { useEffect, useState } from 'react'
import { useT } from '../../i18n'
import '../../styles/16-hub-tiles.css'

const SHOWN = 24

/** Онлайн для подписи: проверенное число, а у подозрительного — оценка Millida. */
export function onlineOf(sv: SnapshotServer): number {
  const m = onlineHonestMode({ online: sv.online, real: sv.onlineReal, suspect: sv.onlineSuspect, verified: sv.onlineVerified, approx: sv.onlineApprox })
  return m === 'suspect' ? sv.onlineReal || 0 : sv.online
}

/** Вход одним кликом, без хука: для поиска. Лобби запоминает сервер, дальше обычный вход лаунчера. */
export function joinNow(sv: SnapshotServer): void {
  if (!sv.ip) return openServerDetail(sv)
  useLobby.getState().pick(serverMode(sv))
  void quickJoin(joinAddr(sv), sv.name, licenseRequired(sv.lic), sv.versions).catch(() => {})
}

function Art({ sv }: { sv: SnapshotServer }) {
  const [bad, setBad] = useState(false)
  if (sv.logo && !bad) return <img src={sv.logo} alt="" draggable={false} loading="lazy" onError={() => setBad(true)} />
  return (
    <span className="srv-tile-fallback" style={{ backgroundColor: serverTint(sv.slug || sv.name || sv.ip) }}>
      <img src={blockArt(blockFor(sv.slug || sv.name || sv.ip))} alt="" draggable={false} />
    </span>
  )
}

function SrvTile({ sv, pos }: { sv: SnapshotServer; pos: number }) {
  const t = useT()
  const { join, label, wakes } = useServerJoin(sv)
  const can = !!sv.ip && (sv.isOnline || wakes)
  const go = () => (can ? join() : openServerDetail(sv))
  const ver = versionRange(sv.versions)
  return (
    <div
      className={'ph-card srv-tile' + (sv.logo ? ' v8-glow' : '')}
      data-glow={sv.logo || undefined}
      role="button"
      tabIndex={0}
      aria-label={sv.name}
      data-sound="open"
      data-track="server_open"
      data-kind="server"
      data-id={sv.slug || sv.ip || undefined}
      data-pos={pos}
      onClick={go}
      onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && go()}
    >
      <span className="ph-card-art">
        <Art sv={sv} />
        <span className={'srv-tile-on' + (sv.isOnline ? '' : ' off')}>
          <i />
          {sv.isOnline ? fmtN(onlineOf(sv)) : t('офлайн')}
        </span>
        <span className="srv-tile-go">{can ? (label === 'Играть' ? t('Играть') : t(label)) : t('Играть')}</span>
      </span>
      <span className="ph-card-body">
        <b>{sv.name}</b>
        {sv.cat ? <span className="srv-mode">{modeTitle(sv.cat)}</span> : null}
        <span className={'ph-card-meta srv-line' + (sv.isOnline ? '' : ' off')}>
          <i />
          {[sv.isOnline ? t('{n} онлайн', { n: fmtN(onlineOf(sv)) }) : t('офлайн'), ver].filter(Boolean).join(' · ')}
        </span>
      </span>
    </div>
  )
}

/**
 * Блок «Серверы»: две строки квадратных плиток рейтинга (сколько влезает по ширине), клик по плитке — вход.
 * Последняя клетка — «Добавить свой сервер»; весь рейтинг — «Показать все» в заголовке.
 */
export default function HubServerTiles({ on, cols }: { on: boolean; cols: number }) {
  // плитки серверов на наведении — в цветах логотипа (владелец 15.12), модуль ленивый
  useEffect(() => {
    if (!on) return
    let stop: (() => void) | undefined
    let dead = false
    void import('../../lib/tileGlow').then((m) => {
      if (!dead) stop = m.attachTileGlow()
    })
    return () => {
      dead = true
      stop?.()
    }
  }, [on])
  const t = useT()
  const feed = useRatingFeed({ step: SHOWN, on })
  // Одна полоса (владелец 15.12 22:03): серверы одной строкой под «Рекомендациями».
  const room = cols - 1
  if (feed.state === 'loading')
    return (
      <div className="hub-grid sv-grid" data-section="servers" data-src="hub_servers">
        {Array.from({ length: cols }, (_, i) => (
          <span key={i} className="ph-card skel-card" aria-hidden="true">
            <span className="ph-card-art skel"></span>
          </span>
        ))}
      </div>
    )
  return (
    <div className="hub-grid sv-grid" data-section="servers" data-src="hub_servers">
      {feed.state === 'error' ? (
        <button className="ph-card fy-more" data-sound="nav" data-track="retry" onClick={feed.retry}>
          <span className="fy-more-ic">
            <Icon id="i-restart" />
          </span>
          <b>{t('Не загрузилось')}</b>
          <span className="ph-card-meta">{t('Повторить')}</span>
        </button>
      ) : (
        feed.list.slice(0, room).map((sv, i) => <SrvTile key={sv.slug + ':' + i} sv={sv} pos={i} />)
      )}
      <button className="ph-card fy-more srv-add" data-sound="open" data-track="rating_add_server" onClick={() => openExt(RATING_ADD_URL)}>
        <span className="fy-more-ic">
          <Icon id="i-plus" />
        </span>
        <b>{t('Добавить свой сервер')}</b>
      </button>
    </div>
  )
}
