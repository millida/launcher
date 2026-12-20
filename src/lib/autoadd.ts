import { hasTauri } from '../ipc/tauri'
import { loadProfileSettings, pinServerDat, unpinPaidServerDat, unpinServerDat } from '../ipc/commands'
import { getMarket } from '../i18n'
import type { Market } from '../i18n/locales'
import { api } from './api'
import { ONEBLOCK_PACK } from './ownServer'
import { catalogPackSlug } from './packUpdate'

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

const pinName = (e: AutoAddEntry): string => e.name || e.ip

const PINNED_KEY = 'm-autoadd-pinned'

function pinnedBefore(profile: string): string[] {
  try {
    const all = JSON.parse(localStorage.getItem(PINNED_KEY) || '{}') as Record<string, string[]>
    return Array.isArray(all[profile]) ? all[profile] : []
  } catch {
    return []
  }
}

function rememberPinned(profile: string, ips: string[]): void {
  try {
    const all = JSON.parse(localStorage.getItem(PINNED_KEY) || '{}') as Record<string, string[]>
    all[profile] = ips
    localStorage.setItem(PINNED_KEY, JSON.stringify(all))
  } catch {}
}

/**
 * Paid «Автодобавление»: up to 3 servers of the player's market go to the top of the in-game list,
 * in a random order per launch (the server shuffles too). Servers we pinned earlier that are no
 * longer on the list (the paid day ended, or the player's market changed) are taken back out.
 */
export async function pinAutoAdd(profile: string): Promise<void> {
  if (!hasTauri() || !profile) return
  try {
    const settings = await loadProfileSettings(profile)
    const list = await loadAutoAdd(autoaddPath(getMarket()))
    if (!takesPaidPlaces(catalogPackSlug(settings))) {
      await unpinPaidServerDat(profile, list.map((e) => ({ name: pinName(e), ip: e.ip })))
      rememberPinned(profile, [])
      return
    }
    const now = list.map((e) => e.ip)
    const expired = pinnedBefore(profile).filter((ip) => !now.includes(ip))
    if (expired.length) await unpinServerDat(profile, expired)
    for (const e of shuffle(list).reverse()) await pinServerDat(profile, pinName(e), e.ip, true)
    rememberPinned(profile, now)
  } catch {}
}
