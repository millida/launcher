import { useEffect, useState } from 'react'
import { api } from '../lib/api'
import type { SnapshotServer } from '../lib/snapshot'
import { toRatingCard } from './ratingCard'
import type { RatingServer } from './servers'

export interface ServerReview {
  id: string
  rating: number
  text: string | null
  createdAt: string
  authorName: string
  replyText?: string | null
}

/** Что отдаёт карточка рейтинга сверх строки списка (те же поля, что на millida.net/rating/servers/<slug>). */
export interface ServerFull extends RatingServer {
  reviews?: ServerReview[]
  avgRating?: number | null
  reviewCount?: number
  recordOnline?: number | null
  maxOnline?: number
  features?: string[]
  featureLabels?: string[]
  aiTags?: string[]
  versions?: string[]
  websiteUrl?: string | null
  donateUrl?: string | null
  discordInviteUrl?: string | null
  accessType?: 'OPEN' | 'LAUNCHER' | 'APPLICATION'
  joinInstructions?: string | null
  joinUrl?: string | null
  /** Адрес магазина сервера на автодонате Millida; поля в API пока нет — кнопка появится сама. */
  tradeShopUrl?: string | null
  screenshots?: string[]
  peakOnline24h?: number | null
  ipCopiesToday?: number
  joinsWeek?: number
}

export interface UpPoint {
  time: string
  players: number
  online: boolean
}

type Load<T> = { state: 'loading' } | { state: 'ok'; data: T } | { state: 'none' }

const cache = new Map<string, unknown>()

/** Один запрос с памятью на сессию: повторное открытие карточки не ждёт сеть. */
function useGet<T>(key: string | null, run: () => Promise<T>): Load<T> {
  const [st, setSt] = useState<Load<T>>(() => (key && cache.has(key) ? { state: 'ok', data: cache.get(key) as T } : { state: 'loading' }))
  useEffect(() => {
    if (!key) return
    if (cache.has(key)) {
      setSt({ state: 'ok', data: cache.get(key) as T })
      return
    }
    let dead = false
    setSt({ state: 'loading' })
    run()
      .then((d) => {
        cache.set(key, d)
        if (!dead) setSt({ state: 'ok', data: d })
      })
      .catch(() => {
        if (!dead) setSt({ state: 'none' })
      })
    return () => {
      dead = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return st
}

const enc = encodeURIComponent

export const useServerFull = (slug?: string) => useGet<ServerFull>(slug ? 'full:' + slug : null, () => api<ServerFull>('/rating/servers/' + enc(slug!)))

export const useServerWeek = (slug?: string) =>
  useGet<UpPoint[]>(slug ? 'up:' + slug : null, async () => {
    const r = await api<{ points?: UpPoint[] }>('/rating/servers/' + enc(slug!) + '/uptime?window=7d')
    return [...(r.points ?? [])].sort((a, b) => Date.parse(a.time) - Date.parse(b.time))
  })

export const useSimilar = (slug?: string) =>
  useGet<SnapshotServer[]>(slug ? 'sim:' + slug : null, async () => {
    const r = await api<{ servers?: RatingServer[] }>('/rating/servers?limit=9&similarTo=' + enc(slug!))
    return (r.servers ?? []).filter((s) => s.slug !== slug).slice(0, 8).map((s, i) => toRatingCard(s, i + 1))
  })
