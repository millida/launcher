import type { ReactNode } from 'react'
import { Icon } from '../Icon'
import { Head } from '../Head'
import { SkinBody } from '../SkinBody'
import { MillidaLogo } from '../MillidaLogo'
import { modeSceneOf, serverScene } from '../servers/serverScene'
import { roomModeCode } from '../playhub/roomModeIcon'
import { LAUNCHER_API } from '../../lib/api'
import { friendServer, seenAgo, shownServerName, statusText } from '../../lib/friendStatus'
import { canonAddr } from '../../lib/serverAddr'
import { versionScene, type Scene } from '../../lib/sceneArt'
import type { Friend } from '../../state/friends'
import { openPlayerProfile } from '../../state/profileView'
import { useServers } from '../../state/servers'
import { useStageItem } from '../../stage/store'
import { useT } from '../../i18n'
import { hoursText } from './FriendRow'

export const friendKey = (f: Friend) => 'fr:' + f.userId
export const INVITE_KEY = 'fr:invite'

export const skinUrl = (nick: string) => LAUNCHER_API + '/heads/skin/' + encodeURIComponent(nick)

/** За другом — то, во что он играет: арт сервера, комнаты или версии сборки; не играет — его постоянный арт. */
export function friendScene(f: Friend): Scene {
  const nobody = { cat: '', tags: [], slug: f.userId, name: '', ip: '' }
  if (f.room?.name) return modeSceneOf(roomModeCode(f.room.name, 'build')) ?? serverScene({ ...nobody, slug: f.room.id })
  const addr = f.playing ? friendServer(f) : ''
  if (addr) {
    const key = canonAddr(addr)
    return serverScene(useServers.getState().list.find((s) => canonAddr(s.ip) === key) ?? { ...nobody, slug: key, name: shownServerName(f.serverName, addr) })
  }
  const version = f.playing && /\b(?:1|2\d)\.\d+(?:\.\d+)?\b/.exec(f.build ?? '')?.[0]
  return version ? versionScene(version) : serverScene(nobody)
}

/** На плитке коротко: где он или когда был. Целой фразой — на сцене. */
function brief(f: Friend, full: string): string {
  if (f.room?.name) return f.room.name
  if (f.playing) return shownServerName(f.serverName, friendServer(f)) || f.build || full
  return f.online ? full : seenAgo(f.lastSeen) || full
}

/**
 * Друг в ряду: голова, ник, что делает. На сцене — он сам во весь рост. Нажатие — его страница; зайти, позвать и написать —
 * там: кнопка, всплывшая под мышью на плитке, запускала игру случайно.
 */
export function StageFriend({ f, place, hours }: { f: Friend; place?: number; hours?: number | null }) {
  const nick = f.nickname || ''
  const status = statusText(f)
  const open = () => openPlayerProfile(f.userId, nick)
  const stage = useStageItem(
    friendKey(f),
    {
      title: nick,
      meta: (
        <>
          <span className={'svp-live' + (f.online ? '' : ' off')}>
            <i />
            {status}
          </span>
          {hours ? (
            <span>
              <Icon id="i-clock" />
              {hoursText(hours)}
            </span>
          ) : null}
        </>
      ),
      scene: friendScene(f),
      object: <SkinBody url={skinUrl(nick)} height={360} yaw={-0.35} />,
      enter: open,
    },
    [f, hours],
  )
  return (
    <div
      {...stage}
      className={'fps-tile' + (f.online ? '' : ' off')}
      data-tile
      role="button"
      tabIndex={0}
      aria-label={nick + ', ' + status}
      data-uid={f.userId}
      data-private
      data-track="friend_row"
      onClick={open}
      onKeyDown={(e) => e.key === 'Enter' && e.target === e.currentTarget && e.currentTarget.click()}
    >
      <span className="fps-ava">
        <Head nick={f.nickname} size={48} />
        {f.unread ? <span className="fps-n">{f.unread > 9 ? '9+' : f.unread}</span> : null}
      </span>
      <span className="fps-txt">
        <b>
          {place ? <em className={'fps-place p' + place}>{place}</em> : null}
          <bdi>{nick}</bdi>
        </b>
        <span className={'svp-live' + (f.online ? '' : ' off')}>
          {f.online ? <i /> : null}
          <span>{hours ? hoursText(hours) : brief(f, status)}</span>
        </span>
      </span>
    </div>
  )
}

/** Первая плитка ряда: позвать друга. На сцене — награда и сколько до неё осталось. */
export function InviteTile({ promise, progress, onCall }: { promise: string; progress: ReactNode; onCall: () => void }) {
  const t = useT()
  const stage = useStageItem(
    INVITE_KEY,
    {
      title: t('Позови друга'),
      meta: (
        <>
          <span>{promise}</span>
          {progress}
        </>
      ),
      scene: versionScene('26.1.2'),
      object: <MillidaLogo tone="plus" size={220} />,
      enter: onCall,
    },
    [promise, progress],
  )
  return (
    <button {...stage} type="button" className="fps-tile fps-call" data-tile data-track="invite_call_friend" onClick={onCall}>
      <span className="fps-ava">
        <MillidaLogo tone="plus" size={48} />
      </span>
      <span className="fps-txt">
        <b>{t('Позвать друга')}</b>
        <span>{progress}</span>
      </span>
    </button>
  )
}
