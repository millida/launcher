import names from './reels.json'

/** Ролики сундуков лежат на CDN, в установщик не входят: имя — папка съёмки и файл с отпечатком содержимого (`scripts/chest-reel/cdn.mjs`). */
const CDN = 'https://cdn.millida.net/t/chest-reels/'
/** Только DEV: `&reels=/папка/` — новая съёмка с диска, до заливки. */
const NEAR = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('reels') : null
/** Сундук магазина или уровень сундука за игру → ролик с другим именем. */
const OF: Record<string, string> = { mythic: 'end', dark: 'wither', flame: 'portal', COMMON: 'starter', RARE: 'shards', EPIC: 'effects', LEGEND: 'wings' }
/** Незнакомый сундук открывается входным роликом: прежней сцены нет ни у одного (владелец 25.12.2026). */
const ANY = 'starter'

export interface ReelAt {
  base: string
  id: string
}
export function reelOf(chest: string): ReelAt | null {
  const list: Record<string, string> = names
  const name = list[OF[chest] ?? chest] ?? list[ANY]
  if (!name) return null
  const cut = name.lastIndexOf('/') + 1
  return { base: NEAR ?? CDN + name.slice(0, cut), id: name.slice(cut) }
}
