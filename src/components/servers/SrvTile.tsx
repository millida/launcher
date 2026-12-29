import { useEffect, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { Icon } from '../Icon'
import { blockArt, modeTitle } from '../playhub/data'
import { onlineOf } from '../playhub/HubServerTiles'
import { blockFor } from '../catalog/itemView'
import { versionRange } from '../ServerRow'
import { fmtN } from '../../lib/format'
import { modeTint } from '../../lib/modeTint'
import type { SnapshotServer } from '../../lib/snapshot'
import { useStageItem } from '../../stage/store'
import { catName } from '../../state/servers'
import { openServerDetail } from '../../state/serverDetail'
import { useT } from '../../i18n'
import { serverScene } from './serverScene'

export const modesOf = (sv: SnapshotServer): string[] =>
  [...new Set([sv.cat, ...(sv.tags || [])].filter(Boolean).map((c) => catName()[c.toUpperCase()] || modeTitle(c)).filter(Boolean))].slice(0, 3)

/** Ключ плитки на сцене: один сервер стоит и в «Рекомендуем», и в «Популярных» — у каждой плитки своя запись. */
export const srvKey = (row: string, sv: SnapshotServer) => 'srv:' + row + ':' + (sv.slug || sv.ip)

/** Факты о сервере одной строкой: на сцене и в шапке его страницы. */
export function SrvFacts({ sv }: { sv: SnapshotServer }) {
  const t = useT()
  const ver = versionRange(sv.versions)
  const modes = modesOf(sv)
  return (
    <>
      <span className={'svp-live' + (sv.isOnline ? '' : ' off')}>
        <i />
        {sv.isOnline ? t('{n} играют', { n: (sv.onlineApprox ? '~' : '') + fmtN(onlineOf(sv)) }) : t('офлайн')}
      </span>
      {ver ? <span>{ver}</span> : null}
      <span>{sv.lic === 'LICENSE' ? t('Лицензия') : t('Пиратка')}</span>
      {modes.length ? <span className="svp-modes">{modes.join(' · ')}</span> : null}
    </>
  )
}

/** Логотип сервера; своего нет или не открылся — блок. */
export function SrvLogo({ sv, onBad }: { sv: SnapshotServer; onBad?: () => void }) {
  const [bad, setBad] = useState('')
  const src = sv.logo && bad !== sv.logo ? sv.logo : ''
  return <img src={src || blockArt(blockFor(sv.slug || sv.name || sv.ip))} alt="" draggable={false} onError={src ? () => (setBad(src), onBad?.()) : undefined} />
}

/**
 * Сервер в ряду: логотип на его цвете, имя и онлайн. Режимы, версии и лицензию показывает сцена, когда рамка стоит на
 * плитке. Нажатие на плитку или сцену — страница сервера; «Играть» стоит и на самой сцене.
 */
export function SrvTile({ sv, row, pos, place, fav, onFav, onPlay }: { sv: SnapshotServer; row: string; pos: number; place?: boolean; fav: boolean; onFav: () => void; onPlay?: () => void }) {
  const t = useT()
  const [bad, setBad] = useState(false)
  const [tone, setTone] = useState('')
  const src = sv.logo && !bad ? sv.logo : ''
  useEffect(() => {
    if (!src) return
    let dead = false
    void import('../../lib/tileGlow').then((m) => m.tintOf(src)).then((x) => !dead && x && setTone(x.tone))
    return () => {
      dead = true
    }
  }, [src])
  const logo = <SrvLogo sv={sv} onBad={() => setBad(true)} />
  const online = sv.isOnline ? fmtN(onlineOf(sv)) : ''
  const open = () => openServerDetail(sv)
  const stage = useStageItem(
    srvKey(row, sv),
    {
      title: sv.name,
      meta: <SrvFacts sv={sv} />,
      scene: serverScene(sv),
      object: logo,
      enter: open,
      play: onPlay ? { label: t('Играть'), run: onPlay, track: 'server_play' } : undefined,
    },
    [sv, bad, online, t],
  )
  const key = (fn: () => void) => (e: KeyboardEvent) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    e.stopPropagation()
    fn()
  }
  return (
    <div
      {...stage}
      className="svp"
      data-tile
      role="button"
      tabIndex={0}
      aria-label={sv.name}
      style={{ '--svp-tone': tone || modeTint(sv) } as CSSProperties}
      data-sound="open"
      data-track="server_open"
      data-kind="server"
      data-id={sv.slug || sv.ip || undefined}
      data-pos={pos}
      onClick={open}
      onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && e.currentTarget.click()}
    >
      <span className="svp-art">{logo}</span>
      {place && sv.rank > 0 ? <span className={'svx-place p' + (sv.rank <= 3 ? sv.rank : '')}>#{sv.rank}</span> : null}
      <span
        role="button"
        tabIndex={0}
        className={'v8-tile-fav svp-fav' + (fav ? ' on' : '')}
        aria-pressed={fav}
        aria-label={fav ? t('Убрать из избранного') : t('В избранное')}
        data-track={fav ? 'server_unfav' : 'server_fav'}
        onClick={(e) => (e.stopPropagation(), onFav())}
        onKeyDown={key(onFav)}
      >
        <Icon id="i-heart" />
      </span>
      <span className="svp-body">
        <b>{sv.name}</b>
        <span className={'svp-live' + (online ? '' : ' off')}>
          <i />
          {online || t('офлайн')}
        </span>
      </span>
    </div>
  )
}
