import { quietRetry } from '../lib/quietRetry'
import { create } from 'zustand'
import type { SnapshotServer } from '../lib/snapshot'
import { api } from '../lib/api'
import { clipWords } from '../lib/format'
import { serverVersions } from '../lib/mcVersion'
import { ensureMcVersions } from './mcVersions'
import { apiErrorText } from '../lib/apiError'
import { trackFailure } from '../lib/telemetry'
import { DEFAULT_FILTERS, pageUrl, type ServerFilters } from '../lib/serverQuery'
import { t } from '../i18n'

export const catName = (): Record<string, string> => ({
  SURVIVAL: t('Выживание'),
  VANILLA: t('Ванилла'),
  MMORPG: t('РПГ'),
  ONEBLOCK: 'OneBlock',
  ANARCHY: t('Анархия'),
  MINIGAMES: t('Мини-игры'),
  OTHER: t('Разное'),
  CREATIVE: t('Креатив'),
  SKYBLOCK: 'SkyBlock',
  ROLEPLAY: 'RP',
  TECHNIC: t('Техно'),
  PVP: 'PvP',
  ADVENTURE: t('Приключения'),
  ECONOMY: t('Экономика'),
  FACTIONS: t('Фракции'),
  HARDCORE: t('Хардкор'),
  MODDED: t('Моды'),
})

export type RatingStatus = 'idle' | 'loading' | 'ok' | 'error'

export { DEFAULT_FILTERS, PAGE_SIZE, isFiltered, pageUrl } from '../lib/serverQuery'
export type { ServerFilters } from '../lib/serverQuery'

export const SERVER_TABS: [string, string][] = [
  ['Все', ''],
  ['Выживание', 'SURVIVAL'],
  ['Анархия', 'ANARCHY'],
  ['Мини-игры', 'MINIGAMES'],
  ['РПГ', 'MMORPG'],
  ['Ванилла', 'VANILLA'],
  ['Моды', 'MODDED'],
  ['SkyBlock', 'SKYBLOCK'],
  ['Креатив', 'CREATIVE'],
  ['PvP', 'PVP'],
]

export interface CatalogVersion {
  version: string
  servers: number
}

interface ServersState extends ServerFilters {
  list: SnapshotServer[]
  total: number
  versions: CatalogVersion[]
  loadingMore: boolean
  status: RatingStatus
  error: string
  setList: (l: SnapshotServer[]) => void
  set: (patch: Partial<ServersState>) => void
}

export const useServers = create<ServersState>((set) => ({
  ...DEFAULT_FILTERS,
  list: [],
  total: 0,
  versions: [],
  loadingMore: false,
  status: 'idle',
  error: '',
  setList: (l) => set({ list: l }),
  set: (patch) => set(patch as ServersState),
}))

export const currentFilters = (): ServerFilters => {
  const s = useServers.getState()
  return { category: s.category, sort: s.sort, license: s.license, online: s.online, version: s.version, search: s.search }
}

export interface RatingServer {
  name: string
  slug: string
  shortDesc?: string
  aiDescription?: string
  description?: string
  ip?: string
  online?: number
  isOnline?: boolean
  onlineApprox?: boolean
  avgOnline?: number
  bannerUrl?: string
  logoUrl?: string
  versionMajors?: string[]
  categories?: string[]
  motd?: string
  license?: string
  onlineReal?: number | null
  onlineSuspect?: boolean
  onlineVerified?: boolean
  votes30d?: number
  features?: string[]
  createdAt?: string
  boostPoints?: number
  market?: string
  onlineUnknown?: boolean
}

/**
 * Only a card that says LICENSE asks for a Microsoft account. Most cards say
 * nothing: an unknown mode is not a reason to warn the player off a server
 * that lets them in (OneBlock had no value and showed «Нужна лицензия»).
 */
export const licenseRequired = (lic: string | null | undefined): boolean => lic === 'LICENSE'

export const toCard = (sv: RatingServer, rank: number): SnapshotServer => ({
  rank,
  name: sv.name,
  slug: sv.slug,
  desc: clipWords((sv.shortDesc || sv.aiDescription || sv.description || '').replace(/\n/g, ' '), 110),
  ip: sv.ip || '',
  online: sv.online ?? sv.avgOnline ?? 0,
  onlineApprox: sv.onlineApprox === true,
  // Сервер включён, даже когда на нём никого: рейтинг отвечает фактом пинга.
  // Старый ответ без поля судим по числу игроков, иначе весь каталог станет
  // офлайном — но приблизительное число так судить нельзя: у карточки мёртвого
  // адреса оно взято из засеянного рейтинга, а не из ответа сервера.
  isOnline: sv.isOnline ?? (sv.onlineApprox !== true && (sv.online ?? sv.avgOnline ?? 0) > 0),
  banner: sv.bannerUrl,
  logo: sv.logoUrl,
  versions: serverVersions(sv.versionMajors),
  cat: catName()[(sv.categories || ['OTHER'])[0]] || t('Разное'),
  motd: (sv.motd || '').slice(0, 120),
  lic: sv.license || '',
  onlineReal: sv.onlineReal ?? null,
  onlineSuspect: sv.onlineSuspect === true,
  onlineVerified: sv.onlineVerified === true,
})

interface RatingPage {
  servers?: RatingServer[]
  total?: number
}

// A slow first page must not overwrite the results of the filter picked after
// it, and a "Показать ещё" in flight must not append rows from the old facet.
let seq = 0

// Nobody looks at this list: it gives names to addresses (a friend's status, hours per server, links). Loaded once at
// start, it stayed empty for the whole run when the computer had no network yet.
const retry = quietRetry(() => void loadLiveRating())

export async function loadLiveRating(patch?: Partial<ServerFilters>) {
  const f: ServerFilters = { ...currentFilters(), ...(patch || {}) }
  const my = ++seq
  useServers.getState().set({ ...f, status: 'loading', error: '', loadingMore: false })
  try {
    await ensureMcVersions()
    const d = await api<RatingPage>(pageUrl(0, f))
    if (my !== seq) return
    useServers.getState().set({
      list: (d.servers || []).map((sv, i) => toCard(sv, i + 1)),
      total: d.total ?? (d.servers || []).length,
      status: 'ok',
      error: '',
    })
    retry.stop()
  } catch (e) {
    if (my !== seq) return
    if (!retry.fail(e)) trackFailure('servers', e, { step: 'list' })
    useServers.getState().set({
      status: 'error',
      error: apiErrorText(e, t('Список серверов не загрузился')),
    })
  }
  void loadCatalogVersions()
}

export async function loadMoreServers() {
  const s = useServers.getState()
  if (s.loadingMore || s.status !== 'ok' || s.list.length >= s.total) return
  const my = seq
  const f = currentFilters()
  s.set({ loadingMore: true })
  try {
    await ensureMcVersions()
    const d = await api<RatingPage>(pageUrl(s.list.length, f))
    if (my !== seq) return
    const cur = useServers.getState()
    const seen = new Set(cur.list.map((x) => x.slug))
    const next = (d.servers || [])
      .filter((sv) => !seen.has(sv.slug))
      .map((sv, i) => toCard(sv, cur.list.length + i + 1))
    cur.set({ list: cur.list.concat(next), total: d.total ?? cur.total, loadingMore: false })
  } catch {
    if (my !== seq) return
    useServers.getState().set({ loadingMore: false })
  }
}

// The version list comes from the catalogue itself, not from the rows already
// on screen: a version whose servers all sit on page three used to be missing
// from the filter entirely.
let versionsPending: Promise<void> | null = null

export function loadCatalogVersions(): Promise<void> {
  if (versionsPending) return versionsPending
  versionsPending = api<CatalogVersion[]>('/rating/servers/versions')
    .then((rows) => {
      const list = (Array.isArray(rows) ? rows : [])
        .filter((r) => r && typeof r.version === 'string' && serverVersions([r.version]).length > 0)
        .map((r) => ({ version: r.version, servers: Number(r.servers) || 0 }))
      if (list.length) useServers.getState().set({ versions: list })
    })
    .catch(() => {
      versionsPending = null
    })
  return versionsPending
}
