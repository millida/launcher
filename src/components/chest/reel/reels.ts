import names from './reels.json'

/** Ролики сундуков лежат на CDN, в установщик не входят: имя — папка съёмки и файл с отпечатком содержимого (`scripts/chest-reel/cdn.mjs`). */
const CDN = 'https://cdn.millida.net/t/chest-reels/'
/** Только DEV: `&reels=/папка/` — новая съёмка с диска, до заливки. */
const NEAR = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('reels') : null
/** Сундук магазина или уровень сундука за игру → ролик с другим именем. */
const OF: Record<string, string> = { mythic: 'end', dark: 'wither', flame: 'portal', COMMON: 'starter', RARE: 'shards', EPIC: 'effects', LEGEND: 'wings' }
/** Незнакомый сундук открывается входным роликом: прежней сцены нет ни у одного (владелец 25.12.2026). */
const ANY = 'starter'

/**
 * Newer films without a new launcher: the list on the CDN goes before the built-in one. It is asked for when the shop opens; no answer, or
 * something else in it — the built-in names stay.
 */
let fresh: Record<string, string> = {}
const NAME = /^s\d+\/([a-z]+)\.[0-9a-f]{10}$/
export const useList = (got: unknown) => void (fresh = takeList(got))
export function takeList(got: unknown): Record<string, string> {
  if (!got || typeof got !== 'object') return {}
  return Object.fromEntries(Object.entries(got).filter(([k, v]) => k in names && typeof v === 'string' && NAME.exec(v)?.[1] === k)) as Record<string, string>
}
/** A film the list promised is not on the CDN: the built-in one comes back. */
export function dropReel(id: string) {
  fresh = Object.fromEntries(Object.entries(fresh).filter(([, v]) => !v.endsWith('/' + id)))
}
let asked = false
export async function askReels(): Promise<void> {
  if (asked || NEAR) return
  asked = true
  try {
    // A new address every quarter of an hour: whatever holds files on the way does not hold this one longer.
    const r = await fetch(`${CDN}index.json?t=${Math.floor(Date.now() / 900_000)}`, { signal: AbortSignal.timeout(4000) })
    if (r.ok) useList(await r.json())
  } catch {}
}

export interface ReelAt {
  base: string
  id: string
}
export function reelOf(chest: string): ReelAt | null {
  const list: Record<string, string> = { ...names, ...fresh }
  const name = list[OF[chest] ?? chest] ?? list[ANY]
  if (!name) return null
  const cut = name.lastIndexOf('/') + 1
  return { base: NEAR ?? CDN + name.slice(0, cut), id: name.slice(cut) }
}
