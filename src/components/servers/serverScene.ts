import { versionScene, type Scene } from '../../lib/sceneArt'
import { catName } from '../../state/servers'
import type { SnapshotServer } from '../../lib/snapshot'

/**
 * Сцена сервера — арт обновления, похожий на его режим: своего баннера во весь экран у серверов нет, рекламный 468×60
 * на нём не живёт. Режим не узнали — арт по адресу: у соседей он разный, у одного сервера всегда тот же.
 */
const BY_MODE: Record<string, string> = {
  ANARCHY: '1.16.5', HARDCORE: '1.21.4', FACTIONS: '1.14', GRIEF: '1.16.5', LIFESTEAL: '26.3',
  PVP: '1.21.1', BOXPVP: '1.21.1', BEDWARS: '1.12.2', SKYWARS: '1.21.6', SKYBLOCK: '1.21.6', ONEBLOCK: '1.21.6',
  MINIGAMES: '1.12.2', PARKOUR: '26.2', LUCKY: '26.2', CREATIVE: '1.21.9', MODDED: '1.21.9', TECHNIC: '1.21.9',
  SURVIVAL: '1.15', VANILLA: '1.21.5', ECONOMY: '1.14', TOWNY: '1.14', MMORPG: '1.21.11', ROLEPLAY: '1.21.11', ADVENTURE: '1.19.2', PRISON: '1.17',
}
const ANY = ['1.20.1', '1.13', '1.21.5', '1.15', '1.19.2', '1.21.11', '1.17', '26.1.2']

export const modeSceneOf = (code: string): Scene | null => (BY_MODE[code] ? versionScene(BY_MODE[code]!) : null)

/** Код режима: у снимка рейтинга в `cat` стоит его название на языке игрока. */
const codeOf = (label: string) => Object.entries(catName()).find(([, v]) => v === label)?.[0] ?? label.toUpperCase()

export function serverScene(sv: Pick<SnapshotServer, 'cat' | 'tags' | 'slug' | 'name' | 'ip'>): Scene {
  for (const c of [sv.cat, ...(sv.tags ?? [])]) {
    const hit = c && modeSceneOf(codeOf(c))
    if (hit) return hit
  }
  let h = 7
  for (const c of sv.slug || sv.name || sv.ip) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return versionScene(ANY[h % ANY.length]!)
}
