import { Icon } from '../Icon'
import { Tile } from '../v8/Tile'
import { modeIcon } from '../playhub/modeIcon'
import { cleanName, roomFull, roomRisky, type Room } from '../../lib/rooms'
import { openRoomPage } from '../../state/serverDetail'
import { useT } from '../../i18n'
import { RoomFacts, RoomIcon, roomScene } from './roomLook'
import '../../styles/pixel/servers-banner.css'

/** Открытые комнаты, куда можно зайти сейчас: людные первыми. */
export const openRooms = (rooms: Room[] | null): Room[] => (rooms || []).filter((r) => !r.private && !!r.address && !roomFull(r) && !roomRisky(r)).sort((a, b) => b.online - a.online)

/** Плитка комнаты: нажатие — её страница. `code` — режим, чей значок и цвет на ней: соседям в ряду его раздают разным. */
export function RoomTile({ r, code, lang }: { r: Room; code: string; lang?: string }) {
  const t = useT()
  const art = modeIcon(code)
  const open = () => openRoomPage(r)
  return (
    <Tile
      className="srv-room"
      title={cleanName(r.name)}
      sub={r.max > 0 ? t('{n} из {m}', { n: r.online, m: r.max }) : t('{n} в сети', { n: r.online })}
      art={
        <span className="rr-art srv-room-art" style={art ? { backgroundColor: art.color } : undefined}>
          {r.icon ? (
            <>
              <img className="srv-room-own" src={r.icon} alt="" />
              {art ? <img className="srv-room-mode" src={art.icon} alt="" /> : null}
            </>
          ) : (
            <span className="srv-room-plate">{art ? <img src={art.icon} alt="" /> : <Icon id="i-server" />}</span>
          )}
        </span>
      }
      badges={r.private ? [{ text: t('По коду') }] : lang ? [{ text: lang, tone: roomFull(r) ? 'off' : 'live' }] : undefined}
      track="room_open"
      stage={{ key: 'room:' + r.id, item: { title: cleanName(r.name), meta: <RoomFacts r={r} />, scene: roomScene(r, code), object: <RoomIcon r={r} code={code} />, enter: open } }}
      onClick={open}
    />
  )
}
