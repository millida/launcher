import type { HostServer } from '../screens/Hosting'

/** Что происходит со своим сервером, словами игрока: по этому виду рисуются плитка лобби и главная кнопка экрана. */
export type MyServerKind = 'play' | 'wait' | 'sleep' | 'crash' | 'off'

const KIND: Record<string, MyServerKind> = {
  RUNNING: 'play',
  STARTING: 'wait',
  INSTALLING: 'wait',
  QUEUED: 'wait',
  MIGRATING: 'wait',
  STOPPING: 'wait',
  CRASHED: 'crash',
  SUSPENDED: 'off',
}

export const serverKind = (status?: string): MyServerKind => KIND[status || ''] ?? 'sleep'

const ORDER: MyServerKind[] = ['play', 'wait', 'crash', 'sleep', 'off']
const seen = (s: HostServer) => (s.lastSeenAt ? Date.parse(s.lastSeenAt) || 0 : 0)

/** Один сервер для плитки: где играют, потом работающий, потом тот, где были последним. */
export function pickMyServer(list: HostServer[]): HostServer | null {
  const rank = (s: HostServer) => (s.playersOnline && serverKind(s.status) === 'play' ? -1 : ORDER.indexOf(serverKind(s.status)))
  return [...list].sort((a, b) => rank(a) - rank(b) || seen(b) - seen(a))[0] ?? null
}

const DAY_MS = 86_400_000
/** Сколько дней осталось платному серверу, если уже пора сказать; иначе null. */
export function endsSoon(s: HostServer, now = Date.now(), within = 3): number | null {
  if (!s.planPriceKopecks || !s.expiresAt) return null
  const days = Math.ceil((Date.parse(s.expiresAt) - now) / DAY_MS)
  return Number.isFinite(days) && days <= within ? Math.max(0, days) : null
}

/** Половина серверов встаёт за 42–66 секунд (замер 26.12.2026). Полоса идёт ровно и не обещает конца, пока сервер не ответил. */
const USUAL_MS = 60_000
export const wakePercent = (ms: number) => Math.min(95, Math.round(95 * (1 - Math.exp((-1.6 * Math.max(0, ms)) / USUAL_MS))))

export const clock = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0')
}
