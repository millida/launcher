import { hasTauri } from '../ipc/tauri'
import { pinServerDat, unpinServerDat } from '../ipc/commands'
import { api } from './api'

type AutoAddEntry = { name: string; ip: string }

const TTL_MS = 10 * 60_000
const RU_LANG = /^(ru|uk|be|kk)\b/i
let cache: { at: number; list: AutoAddEntry[] } | null = null

async function loadAutoAdd(): Promise<AutoAddEntry[]> {
  if (cache && Date.now() - cache.at < TTL_MS) return cache.list
  const r = await api<AutoAddEntry[] | { servers?: AutoAddEntry[] }>('/launcher/autoadd')
  const raw = Array.isArray(r) ? r : r?.servers ?? []
  const list = raw.filter((e) => e && typeof e.ip === 'string' && e.ip.trim()).slice(0, 3)
  cache = { at: Date.now(), list }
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
 * Paid «Автодобавление»: up to 3 servers go to the top of the in-game list, in a random order per launch.
 * Servers we pinned earlier whose paid term ended are taken back out of servers.dat.
 */
export async function pinAutoAdd(profile: string): Promise<void> {
  if (!hasTauri() || !profile || !RU_LANG.test(navigator.language || '')) return
  try {
    const list = await loadAutoAdd()
    const now = list.map((e) => e.ip)
    const expired = pinnedBefore(profile).filter((ip) => !now.includes(ip))
    if (expired.length) await unpinServerDat(profile, expired)
    for (const e of shuffle(list).reverse()) await pinServerDat(profile, e.name || e.ip, e.ip)
    rememberPinned(profile, now)
  } catch {}
}
