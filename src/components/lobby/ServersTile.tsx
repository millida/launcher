import { useEffect, useMemo, useState, type KeyboardEvent } from 'react'
import { setScreen } from '../../state/ui'
import { Logo } from '../ServerRow'
import { useRatingFeed } from '../../state/ratingFeed'
import { honestOnline } from '../../lib/onlineHonest'
import { liveInterval } from '../../lib/liveInterval'
import { fmtN } from '../../lib/format'
import { getLocale, intlTag, useT } from '../../i18n'
import { quickJoin } from '../../lib/joinServer'
import { joinAddr } from '../../lib/ownServer'
import { recentPlays } from '../../lib/recentPlay'
import { pickLead, type Lead } from '../../lib/serversLead'
import { useFriends } from '../../state/friends'
import { loadWipe, useWipe } from '../../state/wipes'
import { rememberServerName } from '../../state/playStats'
import { useProfiles } from '../../state/profiles'
import { licenseRequired } from '../../state/servers'
import type { SnapshotServer } from '../../lib/snapshot'
import { Head } from '../Head'
import { Icon } from '../Icon'
import '../../styles/pixel/hubtile.css'
import '../../styles/pixel/servers-tile.css'
import '../../styles/pixel/tile-play.css'

/**
 * Плитка «Серверы» в левом столбце лобби: размер и рамка соседних плиток, Стив с вывеской.
 * Зовёт живым: сколько людей прямо сейчас играет на первой десятке рейтинга (честный онлайн, тот же список, что на сайте)
 * и по очереди сами серверы с их онлайном. «!» и золотая рамка — пока сегодня не заходили.
 * Есть к кому или куда вернуться (друг играет, был там недавно, вайп сегодня) — плитка зовёт туда, зелёная кнопка входит сразу.
 */
const SEEN_KEY = 'm-servers-seen'
const FACT_MS = 3500
const SIGN_MS = 2200

const today = () => new Date().toISOString().slice(0, 10)
const seenToday = () => {
  try {
    return localStorage.getItem(SEEN_KEY) === today()
  } catch {
    return true
  }
}

export function ServersTile({ on }: { on: boolean }) {
  const feed = useRatingFeed({ step: 10, on })
  const friends = useFriends((s) => s.friends)
  const profiles = useProfiles((s) => s.profiles)
  const wipe = useWipe((s) => s.wipe)
  const lead = useMemo(() => pickLead({ friends, recent: on ? recentPlays(profiles.map((p) => p.name), 10) : [], wipe, now: Date.now() }), [friends, profiles, wipe, on])
  // Про вайпы спрашиваем, только когда звать больше некуда. Новости рейтинга — про серверы на русском.
  const quiet = on && !lead && getLocale() === 'ru'
  useEffect(() => {
    if (quiet) void loadWipe()
  }, [quiet])
  return <ServersTileView on={on} list={feed.list} lead={lead} />
}

const enter = (l: Lead) => {
  if (l.kind === 'wipe') return void quickJoin(joinAddr(l.sv), l.sv.name, licenseRequired(l.sv.lic), l.sv.versions, l.sv.slug || undefined).catch(() => {})
  rememberServerName(l.addr, l.server)
  void quickJoin(l.addr, l.server).catch(() => {})
}

export function ServersTileView({ on, list, lead }: { on: boolean; list: SnapshotServer[]; lead: Lead | null }) {
  const t = useT()
  const [i, setI] = useState(0)
  const [k, setK] = useState(0)
  const [seen, setSeen] = useState(seenToday)
  const live = list.filter((s) => s.isOnline && honestOnline(s) > 0)
  const playing = live.reduce((n, s) => n + honestOnline(s), 0)
  // В строке — самые людные из десятки.
  const crowd = [...live].sort((a, b) => honestOnline(b) - honestOnline(a)).slice(0, 4)
  const n = lead ? 0 : crowd.length

  const three = lead ? 0 : Math.min(3, list.length)
  useEffect(() => {
    if (!on || three < 2) return
    return liveInterval(() => setK((x) => x + 1), SIGN_MS)
  }, [on, three])

  useEffect(() => {
    if (!on || n < 2) return
    return liveInterval(() => setI((x) => x + 1), FACT_MS)
  }, [on, n])

  const fact = n ? crowd[i % n]! : null
  // На табличке у Стива — логотипы первой тройки рейтинга по очереди; зовёт друг — его лицо.
  const top3 = lead ? [] : list.slice(0, 3)
  const open = () => {
    try {
      localStorage.setItem(SEEN_KEY, today())
    } catch {
      // без хранилища «!» просто останется до следующего запуска
    }
    setSeen(true)
    setScreen('servers')
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
    e.preventDefault()
    open()
  }

  const call = lead ? (lead.kind === 'friend' ? t('{nick} играет', { nick: lead.nick }) : lead.kind === 'wipe' ? (lead.at > Date.now() ? t('Вайп в {time}', { time: new Date(lead.at).toLocaleTimeString(intlTag(), { hour: '2-digit', minute: '2-digit' }) }) : t('Вайп сегодня')) : t('Продолжить')) : ''
  const where = lead ? (lead.kind === 'wipe' ? lead.sv.name : lead.server) : ''
  const cap = lead ? call + ': ' + where : playing ? t('{n} играют', { n: fmtN(playing) }) : ''
  // «!» зовёт того, кого пока ничем живым не позвали.
  const bang = !seen && !lead

  return (
    <div
      role="button"
      tabIndex={0}
      className={'ht ht-servers' + (bang ? ' is-gift' : '') + (lead ? ' has-lead is-' + lead.kind : '')}
      data-sound="nav"
      data-track="tile_servers"
      data-section="lobby_tiles"
      data-kind={lead?.kind ?? 'crowd'}
      data-cap={cap}
      onClick={open}
      onKeyDown={onKey}
      aria-label={t('Серверы') + (cap ? ': ' + cap : '')}
    >
      <span className="ht-frame" aria-hidden="true">
        <span className="ht-plate">
          <span className="ht-rays" />
          <span className="ht-edge-t" />
        </span>
      </span>
      <span className="px-run-ring ht-run" aria-hidden="true" />
      <span className="ht-artbox" aria-hidden="true">
        <img className="ht-art" src="/lobby/servers@2x.png" alt="" draggable={false} />
        {lead?.kind === 'friend' ? (
          <span className="svt-sign">
            <span className="is-on">
              <Head nick={lead.nick} src={lead.avatar} size={40} />
            </span>
          </span>
        ) : lead?.kind === 'wipe' ? (
          <span className="svt-sign">
            <span className="is-on">
              <Logo sv={lead.sv} />
            </span>
          </span>
        ) : top3.length ? (
          <span className="svt-sign">
            {top3.map((sv, j) => (
              <span key={sv.slug || sv.name} className={j === k % top3.length ? 'is-on' : undefined}>
                <Logo sv={sv} />
              </span>
            ))}
          </span>
        ) : null}
      </span>
      <span className="ht-band">
        <b className="ht-title">{t('Серверы')}</b>
        {lead ? (
          <span className="ht-sub svt-where">{where}</span>
        ) : fact ? (
          <span className="ht-sub svt-fact" key={fact.slug || fact.name}>
            <span className="svt-fact-n">{fact.name}</span>
            <b>{fmtN(honestOnline(fact))}</b>
          </span>
        ) : null}
        {lead ? (
          <span className="ht-ribbon svt-call">{call}</span>
        ) : playing ? (
          <span className="ht-ribbon svt-live">
            <i />
            {t('{n} играют', { n: fmtN(playing) })}
          </span>
        ) : null}
      </span>
      {lead ? (
        <button
          type="button"
          className="btn sm primary mst-play"
          aria-label={t('Играть') + ': ' + where}
          data-sound="open"
          data-track="tile_servers_play"
          data-kind={lead.kind}
          onClick={(e) => {
            e.stopPropagation()
            enter(lead)
          }}
        >
          <Icon id="i-play" flat />
        </button>
      ) : null}
      {bang ? (
        <span className="ht-gift" aria-hidden="true">
          !
        </span>
      ) : null}
    </div>
  )
}
