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

/** Свой мир у каждой комнаты: в одном списке картинки не повторяются, и на странице комнаты та же, что на карточке. */
const worlds = new Map<string, Scene>()
const SPARE_WORLDS = ['1.20.1', '1.13', '1.21.5', '1.15', '26.1.2', '1.19.2', '1.21.11', '1.17', '1.14', '1.21.9', '1.21.6', '26.2', '1.21.1', '1.16.5', '26.3']

export function giveWorlds(list: readonly Room[]) {
  const used = new Set(list.map((r) => worlds.get(r.id)?.src).filter(Boolean))
  for (const r of list) {
    if (worlds.has(r.id)) continue
    const mine = [modeSceneOf(roomCode(r)), versionScene(r.version || NEWEST), ...SPARE_WORLDS.map(versionScene)].filter((s): s is Scene => !!s)
    const pick = mine.find((s) => !used.has(s.src)) ?? mine[worlds.size % mine.length]!
    used.add(pick.src)
    worlds.set(r.id, pick)
  }
}

export const roomScene = (r: Room, code: string): Scene => worlds.get(r.id) ?? modeSceneOf(code) ?? versionScene(r.version || NEWEST)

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
