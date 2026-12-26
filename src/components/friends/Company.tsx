import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { Icon } from '../Icon'
import { SkinBody } from '../SkinBody'
import { usePlayerSkin } from '../shop/ShopStage'
import { modeSceneOf, serverScene } from '../servers/serverScene'
import { roomModeCode } from '../playhub/roomModeIcon'
import { friendServer, shownServerName } from '../../lib/friendStatus'
import { canonAddr } from '../../lib/serverAddr'
import { versionScene, type Scene } from '../../lib/sceneArt'
import { useServers } from '../../state/servers'
import { openGiftFor } from '../../state/giftFor'
import type { Friend } from '../../state/friends'
import { WAVE, useScene } from '../../stage/scenes'
import { useT } from '../../i18n'
import { skinUrl } from './StageFriend'
import { useFriendActions } from './useFriendActions'
import '../../styles/pixel/company.css'

/** Рядом с игроком — до четырёх друзей в сети. */
export const COMPANY_MAX = 4

/** Место, где друг играет: его сервер из рейтинга, режим комнаты или версия сборки. Не знаем — обычное лобби, случайной картинки нет. */
export function placeScene(f: Friend): Scene | null {
  if (f.room?.name) {
    // Режим узнаём по названию; не узнали — справочник отвечает «мини-игры», а это уже догадка.
    const mode = roomModeCode(f.room.name, 'none')
    if (mode !== 'MINIGAMES' && modeSceneOf(mode)) return modeSceneOf(mode)
  }
  const addr = f.playing ? friendServer(f) : ''
  const known = addr && useServers.getState().list.find((s) => canonAddr(s.ip) === canonAddr(addr))
  if (known) return serverScene(known)
  const version = f.playing && /\b(?:1|2\d)\.\d+(?:\.\d+)?\b/.exec(f.build ?? '')?.[0]
  return version ? versionScene(version) : null
}

/** Где он сейчас — одним словом под ником. */
export function whereIs(f: Friend, t: (s: string) => string): string {
  if (f.room?.name) return f.room.name
  if (f.playing) return shownServerName(f.serverName, friendServer(f)) || f.build || t('В игре')
  return f.place === 'web' ? t('На сайте') : t('В лаунчере')
}

/** Слева направо: второй, первый, Я, третий, четвёртый — ближе всех тот, к кому можно зайти. */
const SEATS = [1, 0, -1, 2, 3] as const

/**
 * Первый экран «Друзей»: компания (владелец 26.12.2026: «а, это типа кент мой» — было непонятно, кто стоит на сцене).
 * В центре сам игрок, рядом друзья в сети, на свободном месте — силуэт с плюсом.
 */
export function Company({ on, me, friends, onCall, view }: { on: boolean; me: string; friends: Friend[]; onCall: () => void; view: 'row' | 'doors' }) {
  const t = useT()
  const mine = usePlayerSkin()
  const [sel, setSel] = useState('')
  const list = useMemo(() => friends.filter((f) => f.online).slice(0, COMPANY_MAX), [friends])
  const cur = list.find((f) => f.userId === sel) ?? null
  useEffect(() => {
    if (!on) setSel('')
  }, [on])
  useScene('friends', view === 'row' && cur ? (placeScene(cur) ?? WAVE) : WAVE)
  return (
    <div className={'cpy is-' + view + (cur ? ' has-sel' : '')} data-section="friends_company" data-private onClick={(e) => e.target === e.currentTarget && setSel('')}>
      {SEATS.map((n, i) => {
        const f = n < 0 ? null : list[n]
        const own = n < 0
        const scene = view === 'doors' && f ? placeScene(f) : null
        const cls = 'cpy-p s' + i + (own ? ' me' : f ? '' : ' free') + (f && f.userId === sel ? ' on' : '')
        const style = scene ? ({ '--cpy-art': `url(${scene.src})`, '--cpy-at': scene.at } as CSSProperties) : undefined
        const body = own ? (
          <span className="cpy-fig">{mine ? <SkinBody url={mine.url} model={mine.slim ? 'slim' : 'default'} height={440} /> : null}</span>
        ) : f ? (
          <span className="cpy-fig"><SkinBody url={skinUrl(f.nickname || '')} height={440} yaw={i < 2 ? 0.32 : -0.32} /></span>
        ) : (
          <span className="cpy-fig"><Ghost /></span>
        )
        const tag = (
          <span className="cpy-tag">
            <b>{own ? t('Ты') : f ? <bdi>{f.nickname}</bdi> : t('Позвать друга')}</b>
            {own ? <small>{me}</small> : f ? <small className="live"><i />{whereIs(f, t)}</small> : null}
          </span>
        )
        return own ? (
          <div key="me" className={cls}>{view === 'doors' ? <Door /> : null}{body}{tag}</div>
        ) : (
          <div key={f?.userId ?? 'free' + i} className={cls} style={style}>
            {view === 'doors' ? <Door /> : null}
            {body}
            <button type="button" className="cpy-hit" aria-pressed={f ? f.userId === sel : undefined} aria-label={f ? f.nickname + ', ' + whereIs(f, t) : t('Позвать друга')} data-track={f ? 'company_friend' : 'company_invite'} onClick={() => (f ? setSel(f.userId === sel ? '' : f.userId) : onCall())} />
            {tag}
            {f && f.userId === sel ? <Acts f={f} /> : null}
          </div>
        )
      })}
    </div>
  )
}

const Door = () => (
  <span className="cpy-door" aria-hidden="true">
    <i />
    <span className="mk-px-ring" />
  </span>
)

/** Свободное место: силуэт и плюс. */
const Ghost = () => (
  <svg className="cpy-ghost" viewBox="0 0 16 32" shapeRendering="crispEdges" aria-hidden="true">
    <path className="b" d="M4 0h8v8h4v12h-4v12H4V20H0V8h4z" />
    <path className="p" d="M7 11h2v2h2v2H9v2H7v-2H5v-2h2z" />
  </svg>
)

function Acts({ f }: { f: Friend }) {
  const t = useT()
  const act = useFriendActions(f)
  return (
    <span className="cpy-acts">
      {act.canJoin ? (
        <button className="btn lg primary" data-track="company_join" data-sound="open" onClick={act.join}>
          <Icon id="i-play" flat /> {t('Зайти к нему')}
        </button>
      ) : (
        <button className="btn lg primary" data-track="company_invite_play" onClick={act.invite}>
          <Icon id="i-play" flat /> {t('Позвать играть')}
        </button>
      )}
      <span>
        <button className="btn md secondary" data-track="company_write" onClick={act.write}>
          <Icon id="i-msg" /> {t('Написать')}
        </button>
        <button className="btn md secondary" data-track="company_gift" onClick={() => openGiftFor({ userId: f.userId, nickname: f.nickname || t('Друг') })}>
          <Icon id="i-gift" /> {t('Подарить')}
        </button>
      </span>
    </span>
  )
}
