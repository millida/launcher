import { hasTauri } from '../ipc/tauri'
import { forgetAutoServers, loadProfileSettings, pinServerDat, unpinPaidServerDat, unpinServerDat, type ServerEntry } from '../ipc/commands'
import { getMarket } from '../i18n'
import type { Market } from '../i18n/locales'
import { usePromo } from '../state/promo'
import { api } from './api'
import { autoAddOn } from './autoaddPref'
import { ONEBLOCK_PACK } from './ownServer'
import { catalogPackSlug } from './packUpdate'
import { forgetApplied } from './promoApplied'

type AutoAddEntry = { name: string; ip: string }

const TTL_MS = 10 * 60_000
let cache: { at: number; path: string; list: AutoAddEntry[] } | null = null

/**
 * The paid places come in two markets with places of their own (13.12.2026): players who read the
 * launcher in Russian or another CIS language get the RU list, everyone else the global one. The
 * market is the launcher's own split by interface language (getMarket), the one that decides the
 * rest of the Russian-only offers.
 */
export const autoaddPath = (market: Market): string => (market === 'INTL' ? '/launcher/autoadd/global' : '/launcher/autoadd')

async function loadAutoAdd(path: string): Promise<AutoAddEntry[]> {
  if (cache && cache.path === path && Date.now() - cache.at < TTL_MS) return cache.list
  const r = await api<AutoAddEntry[] | { servers?: AutoAddEntry[] }>(path)
  const raw = Array.isArray(r) ? r : r?.servers ?? []
  const list = raw.filter((e) => e && typeof e.ip === 'string' && e.ip.trim()).slice(0, 3)
  cache = { at: Date.now(), path, list }
  return list
}

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr]
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

const PACKS_WITHOUT_PAID_PLACES: ReadonlySet<string> = new Set([ONEBLOCK_PACK])

export const takesPaidPlaces = (packSlug: string | null): boolean => !packSlug || !PACKS_WITHOUT_PAID_PLACES.has(packSlug)

const PLACES_FORGOTTEN_BY_OLDER_LAUNCHERS: readonly ServerEntry[] = [{ name: '', ip: 'mlld.skybars.me' }]

const pinName = (e: AutoAddEntry): string => e.name || e.ip

const PINNED_KEY = 'm-autoadd-pinned'

export function pinnedPlace(stored: unknown): ServerEntry | null {
  if (typeof stored === 'string') return stored ? { name: '', ip: stored } : null
  if (!stored || typeof stored !== 'object') return null
  const { name, ip } = stored as Partial<ServerEntry>
  if (typeof ip !== 'string' || !ip) return null
  return { name: typeof name === 'string' ? name : '', ip }
}

/**
 * The pinned places the launcher wrote into the list itself: the core said the address was not there before. The game
 * drops our tag when it saves the list, and without this record such an entry cannot be told from the player's own.
 */
const WRITTEN_KEY = 'm-autoadd-written'

const places = (stored: unknown): ServerEntry[] =>
  Array.isArray(stored) ? stored.map(pinnedPlace).filter((p): p is ServerEntry => p !== null) : []

function byProfile(key: string): Record<string, unknown> {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(key) || '{}')
    return all && typeof all === 'object' ? (all as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

const remembered = (key: string, profile: string): ServerEntry[] => places(byProfile(key)[profile])

function remember(key: string, profile: string, list: ServerEntry[]): void {
  try {
    localStorage.setItem(key, JSON.stringify({ ...byProfile(key), [profile]: list }))
  } catch {}
}

const samePlace = (a: ServerEntry, b: ServerEntry): boolean => a.ip === b.ip && a.name === b.name

async function clearPaidPlaces(profile: string): Promise<void> {
  const live = await loadAutoAdd(autoaddPath(getMarket())).catch((e): AutoAddEntry[] => {
    console.warn('[autoadd] paid places', e)
    return []
  })
  await unpinPaidServerDat(profile, [
    ...live.map((e) => ({ name: pinName(e), ip: e.ip })),
    ...remembered(PINNED_KEY, profile),
    ...PLACES_FORGOTTEN_BY_OLDER_LAUNCHERS,
  ])
  remember(PINNED_KEY, profile, [])
}

/**
 * The switch is off: the servers the launcher added leave every build, except the ones the player has been on and the
 * ones that may be the player's own. The record stays until the player turns the switch on again: a running game
 * writes its own copy of the list back, so every launch cleans it once more.
 */
export async function forgetAutoAdded(): Promise<void> {
  const written = Object.values(byProfile(WRITTEN_KEY)).flatMap(places)
  const listed = usePromo.getState().promo.serverList.map((s) => ({ name: s.name, ip: s.addr }))
  forgetApplied(await forgetAutoServers(written.filter((p, i) => written.findIndex((x) => samePlace(x, p)) === i), listed))
}

/**
 * Paid «Автодобавление»: up to 3 servers of the player's market go to the top of the in-game list,
 * in a random order per launch (the server shuffles too). Servers we pinned earlier that are no
 * longer on the list (the paid day ended, or the player's market changed) are taken back out.
 */
export async function pinAutoAdd(profile: string): Promise<void> {
  if (!hasTauri() || !profile) return
  try {
    if (!autoAddOn()) {
      await forgetAutoAdded()
      return
    }
    const settings = await loadProfileSettings(profile)
    if (!takesPaidPlaces(catalogPackSlug(settings))) {
      await clearPaidPlaces(profile)
      return
    }
    const list = await loadAutoAdd(autoaddPath(getMarket()))
    const now = list.map((e) => ({ name: pinName(e), ip: e.ip }))
    const expired = remembered(PINNED_KEY, profile).filter((p) => !now.some((e) => e.ip === p.ip))
    if (expired.length) await unpinServerDat(profile, expired)
    const wrote = remembered(WRITTEN_KEY, profile)
    const written: ServerEntry[] = []
    for (const e of shuffle(list).reverse()) {
      const place = { name: pinName(e), ip: e.ip }
      const had = await pinServerDat(profile, place.name, place.ip, true)
      if (had === false || wrote.some((p) => samePlace(p, place))) written.push(place)
    }
    remember(PINNED_KEY, profile, now)
    remember(WRITTEN_KEY, profile, written)
  } catch {}
}
