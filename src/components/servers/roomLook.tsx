import { Icon } from '../Icon'
import { modeIcon } from '../playhub/modeIcon'
import { roomModeCode } from '../playhub/roomModeIcon'
import { NEWEST, versionScene, type Scene } from '../../lib/sceneArt'
import type { Room } from '../../lib/rooms'
import { useT } from '../../i18n'
import { modeSceneOf } from './serverScene'
import '../../screens/servers-stage.css'

const roomKind = (r: Room) => (r.mode === 'minigame' ? 'minigame' : r.modded ? 'premium' : r.pack.type === 'vanilla' ? 'version' : 'build')

/** Режим комнаты — по названию, сборке и модпаку: своего поля у неё нет. */
export const roomCode = (r: Room) => roomModeCode([r.name, r.pack.name, r.modpack || ''].join(' '), roomKind(r))

/** Запасные значки, когда режим в списке уже занят. */
const SPARE = ['SURVIVAL', 'VANILLA', 'HARDCORE', 'ADVENTURE', 'EMERALD', 'MAPS', 'STORY', 'TOWNY', 'FACTIONS', 'LIFESTEAL', 'PARKOUR', 'BOSS']

/** Комнаты со значками: в одном списке значки не повторяются, занятый режим берёт ближайший свободный. */
export function dressRooms(list: Room[]): { r: Room; code: string }[] {
  const used = new Set<string>()
  return list.map((r) => {
    let code = roomCode(r)
    if (used.has(code)) code = [roomModeCode(r.pack.name || '', roomKind(r)), ...SPARE].find((c) => !used.has(c) && modeIcon(c)) || code
    used.add(code)
    return { r, code }
  })
}

export const roomScene = (r: Room, code: string): Scene => modeSceneOf(code) ?? versionScene(r.version || NEWEST)

/** Значок комнаты без подложки: свой логотип или значок режима. */
export function RoomIcon({ r, code }: { r: Room; code: string }) {
  const art = modeIcon(code)
  return r.icon ? <img src={r.icon} alt="" draggable={false} /> : art ? <img src={art.icon} alt="" draggable={false} style={{ imageRendering: 'pixelated' }} /> : <Icon id="i-server" />
}

export function RoomFacts({ r }: { r: Room }) {
  const t = useT()
  return (
    <>
      <span className="svp-live">
        <i />
        {r.max > 0 ? t('{n} из {m}', { n: r.online, m: r.max }) : t('{n} в сети', { n: r.online })}
      </span>
      {r.pack.name ? <span>{r.pack.name}</span> : null}
      {r.version && r.version !== r.pack.name ? <span>{r.version}</span> : null}
    </>
  )
}
