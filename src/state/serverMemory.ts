import { create } from 'zustand'
import type { SnapshotServer } from '../lib/snapshot'

/**
 * Избранные серверы и «последние, где играл» — в памяти окна (localStorage), без сети.
 * Хранится урезанная карточка: хватает, чтобы показать плитку и нажать «Играть» без запроса к рейтингу.
 */
const FAV = 'm-srv-fav'
const RECENT = 'm-srv-recent'
const KEEP_RECENT = 12

export interface MemServer {
  slug: string
  name: string
  ip: string
  logo?: string
  banner?: string
  versions: string[]
  lic: string
  cat: string
  at: number
}

const slim = (sv: SnapshotServer): MemServer => ({
  slug: sv.slug,
  name: sv.name,
  ip: sv.ip,
  logo: sv.logo,
  banner: sv.banner,
  versions: sv.versions || [],
  lic: sv.lic || '',
  cat: sv.cat || '',
  at: Date.now(),
})

const keyOf = (s: { slug?: string; ip?: string }) => s.slug || s.ip || ''

function read(k: string): MemServer[] {
  try {
    const v = JSON.parse(localStorage.getItem(k) || '[]')
    return Array.isArray(v) ? v.filter((x) => x && typeof x.name === 'string' && keyOf(x)) : []
  } catch {
    return []
  }
}
function write(k: string, v: MemServer[]) {
  try {
    localStorage.setItem(k, JSON.stringify(v))
  } catch {
    /* без памяти тоже работает */
  }
}

/** Карточка из памяти в виде строки списка (онлайн неизвестен — считаем сервер включённым). */
export const memToCard = (m: MemServer, rank: number): SnapshotServer => ({
  rank,
  name: m.name,
  slug: m.slug,
  desc: '',
  ip: m.ip,
  online: 0,
  isOnline: true,
  banner: m.banner,
  logo: m.logo,
  versions: m.versions,
  cat: m.cat,
  motd: '',
  lic: m.lic,
})

interface Mem {
  fav: MemServer[]
  recent: MemServer[]
  toggleFav: (sv: SnapshotServer) => void
  remember: (sv: SnapshotServer) => void
}

export const useServerMemory = create<Mem>((set, get) => ({
  fav: read(FAV),
  recent: read(RECENT),
  toggleFav: (sv) => {
    const k = keyOf(sv)
    if (!k) return
    const cur = get().fav
    const next = cur.some((x) => keyOf(x) === k) ? cur.filter((x) => keyOf(x) !== k) : [slim(sv), ...cur]
    write(FAV, next)
    set({ fav: next })
  },
  remember: (sv) => {
    const k = keyOf(sv)
    if (!k || !sv.ip) return
    const next = [slim(sv), ...get().recent.filter((x) => keyOf(x) !== k)].slice(0, KEEP_RECENT)
    write(RECENT, next)
    set({ recent: next })
  },
}))

export const isFav = (fav: MemServer[], sv: { slug?: string; ip?: string }) => fav.some((x) => keyOf(x) === keyOf(sv))
