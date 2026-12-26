import type { Friend } from '../state/friends'
import { friendServer, shownServerName } from './friendStatus'
import type { RecentPlay } from './recentPlay'
import { canonAddr } from './serverAddr'
import type { SnapshotServer } from './snapshot'

/** Куда звать с плитки «Серверы»: к другу, туда, где был на днях, или на свежий вайп. */
export type Lead =
  | { kind: 'friend'; nick: string; avatar: string | null; addr: string; server: string }
  | { kind: 'last'; addr: string; server: string }
  | { kind: 'wipe'; sv: SnapshotServer; /** Момент вайпа; в будущем — плитка называет час. */ at: number }

const DAY_MS = 86_400_000
/** «Недавно» — три дня: дальше на тот же сервер почти не возвращаются (замер 26.12.2026). */
const LAST_MS = 3 * DAY_MS
/** Серверы хостинга Millida — это «Мой сервер» и серверы друзей, а не прошлый сервер из рейтинга. */
const HOSTED = /\.millida\.host(:\d+)?$/i

export interface Wipe {
  slug: string
  at: number
}

/** Вайп был за сутки или будет до конца завтрашней ночи; ближайший к «сейчас» — первым, свой скорый важнее прошедшего. */
const AHEAD_MS = 12 * 3_600_000
export function nearWipes(list: Wipe[], now: number): Wipe[] {
  const seen = new Set<string>()
  return list
    .filter((w) => w.slug && w.at > now - DAY_MS && w.at < now + AHEAD_MS)
    .sort((a, b) => Number(b.at > now) - Number(a.at > now) || Math.abs(a.at - now) - Math.abs(b.at - now))
    .filter((w) => !seen.has(w.slug) && !!seen.add(w.slug))
}

export function pickLead({ friends, recent, wipe, now }: { friends: Friend[]; recent: RecentPlay[]; wipe: { sv: SnapshotServer; at: number } | null; now: number }): Lead | null {
  const f = friends.find((x) => x.playing && friendServer(x))
  if (f) {
    const addr = friendServer(f)!
    return { kind: 'friend', nick: f.nickname || '', avatar: f.avatarUrl || null, addr, server: shownServerName(f.serverName, addr) }
  }
  const r = recent.find((x) => x.server && now - x.at < LAST_MS && !HOSTED.test(canonAddr(x.server) || x.server))
  if (r) return { kind: 'last', addr: r.server!, server: shownServerName(r.name, r.server) }
  return wipe ? { kind: 'wipe', ...wipe } : null
}
