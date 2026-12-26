import { create } from 'zustand'
import { api } from '../lib/api'
import { nearWipes } from '../lib/serversLead'
import type { SnapshotServer } from '../lib/snapshot'
import { toRatingCard } from './ratingCard'
import type { RatingServer } from './servers'

/** Ближайший вайп, на который можно зайти прямо сейчас: новости рейтинга дают время, карточка — адрес. */
export const useWipe = create<{ wipe: { sv: SnapshotServer; at: number } | null }>(() => ({ wipe: null }))

const FRESH_MS = 30 * 60_000
/** Карточек спрашиваем немного: у части серверов из новостей нет адреса или они сейчас выключены. */
const TRY = 4
let askedAt = 0

export async function loadWipe(): Promise<void> {
  if (Date.now() - askedAt < FRESH_MS) return
  askedAt = Date.now()
  const news = await api<{ items?: { wipeAt?: string | null; entity?: { slug?: string } }[] }>('/rating/news?wipes=1&limit=60&offset=0').catch(() => null)
  const near = nearWipes((news?.items ?? []).flatMap((x) => (x.wipeAt && x.entity?.slug ? [{ slug: x.entity.slug, at: Date.parse(x.wipeAt) }] : [])), Date.now())
  for (const w of near.slice(0, TRY)) {
    const card = await api<RatingServer>('/rating/servers/' + encodeURIComponent(w.slug)).catch(() => null)
    if (!card?.ip || card.isOnline === false) continue
    return useWipe.setState({ wipe: { sv: toRatingCard(card, 0), at: w.at } })
  }
  useWipe.setState({ wipe: null })
}
