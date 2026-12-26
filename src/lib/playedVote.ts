import { api, hasMillidaAccount } from './api'
import { readPref, writePref } from './prefs'

/** «Проголосуй за сервер» в лобби: спрашиваем, когда человек вышел с сервера, и только если за голос на нём дают награду. */
export interface VoteAsk {
  addr: string
  name: string
  logoUrl: string | null
  reward: string
}

interface Answer {
  card: { id: string; slug: string; name: string; logoUrl: string | null } | null
  reward: string | null
  played: boolean
  votedToday: boolean
}

const KEY = 'm-vote-quiet'
const DAY = 86_400_000
/** Показали — до завтра об этом сервере не напоминаем; закрыли крестиком — неделю. */
export const SHOWN_MS = DAY
export const CLOSED_MS = 7 * DAY

export type Quiet = Record<string, number>

export function parseQuiet(raw: string, now: number): Quiet {
  try {
    const v = JSON.parse(raw) as Record<string, unknown> | null
    return Object.fromEntries(Object.entries(v ?? {}).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > now))
  } catch {
    return {}
  }
}

const keyOf = (addr: string) => addr.trim().toLowerCase()

export function hushVote(addr: string, ms: number, now = Date.now()): void {
  writePref(KEY, JSON.stringify({ ...parseQuiet(readPref(KEY, ''), now), [keyOf(addr)]: now + ms }))
}

/** Что показать. Награды нет, уже голосовал, не наиграл, адреса у службы нет — ничего. */
export const voteOf = (addr: string, r: Answer | null): VoteAsk | null =>
  r?.card && r.played && !r.votedToday && r.reward ? { addr, name: r.card.name, logoUrl: r.card.logoUrl, reward: r.reward } : null

export async function askVote(addr: string, now = Date.now()): Promise<VoteAsk | null> {
  if (!addr || !hasMillidaAccount() || parseQuiet(readPref(KEY, ''), now)[keyOf(addr)]) return null
  const ask = voteOf(addr, await api<Answer>('/rating/vote/played?addr=' + encodeURIComponent(addr)).catch(() => null))
  if (ask) hushVote(addr, SHOWN_MS, now)
  return ask
}

export const sendVote = (addr: string, nickname: string) =>
  api<{ accepted: boolean; message: string; rubies?: number }>('/rating/vote/played', { method: 'POST', body: JSON.stringify({ addr, nickname }) })
