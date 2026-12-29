// Inviting friends: requests to the Millida API (invite status, rewards). The core adds the token.
import { api } from './api'
import type { ItemRef } from './rubies'
import { pluralForm as plural, t } from '../i18n'

export type InviteFriendStatus = 'pending' | 'qualified' | 'rejected'
export type InviteWait = 'play' | 'email' | 'queue' | null
export type PerkKind = 'badge' | 'frame' | 'title' | 'icon'

export interface InvitePerk {
  id: string
  kind: PerkKind
  name: string
}

export interface InviteTier {
  friends: number
  plusDays: number
  chest: string | null
  chestName: string | null
  perks: InvitePerk[]
  /** Знамя ступени; лица на нём — приведённые друзья. Без поля экран рисует места под друзей. */
  banner?: 'wood' | 'copper' | 'iron' | 'gold' | 'diamond' | 'netherite' | null
  /** Сколько сундуков; без поля — один. */
  chests?: number
  diamondDays?: number
  /** Выдаётся через 72 часа после N-го друга. */
  delayed: boolean
  reached: boolean
  granted: boolean
}

export interface InviteFriend {
  nickname: string | null
  status: InviteFriendStatus
  wait: InviteWait
  playSeconds: number
  invitedAt: string
  qualifiedAt: string | null
}

export interface InviteeGifts {
  badge: InvitePerk | null
  /** Служба отвечает, чем награждает приглашённого; старая — рубинами, новая — осколками. */
  rubies?: number
  shards?: number
  chest: { tier: string; granted: boolean; playSeconds: number; needSeconds: number }
  plus: { days: number; granted: boolean }
}

/** Награда, которую получают оба: друг зашёл, сыграл час, наиграли вместе `hours` часов. */
export interface InviteBoth {
  when: 'joined' | 'hour' | 'together'
  hours: number | null
  plusDays: number
  chest: string | null
}

export interface InviteOverview {
  code: string
  link: string
  deepLink: string
  qualified: number
  pending: number
  perFriendPlusDays: number
  rules: { playSeconds: number; playDays: number; dailyLimit: number; accountCap: number }
  /** Открытые награды-косметика. */
  perks: InvitePerk[]
  /** Что получил ты сам как приглашённый; null — тебя никто не звал. */
  invitee: InviteeGifts | null
  earned: { plusDays: number; chests: number }
  tiers: InviteTier[]
  both?: InviteBoth[]
  next: { friends: number; left: number } | null
  friends: InviteFriend[]
  invitedBy: { nickname: string | null; status: InviteFriendStatus } | null
  canApply: boolean
  /**
   * Акция месяца (декабрь — «Посох Деда Мороза»): вещь за друга сверх ступени.
   * `waiting` — друг засчитан, вещь придёт через 72 часа. Старая служба не шлёт.
   */
  season?: { item: ItemRef; endsAt: string; state: 'none' | 'waiting' | 'granted' } | null
}

export const loadInvites = () => api<InviteOverview>('/launcher/referrals/me')

export const applyInviteCode = (code: string) =>
  api<InviteOverview>('/launcher/referrals/apply', { method: 'POST', body: JSON.stringify({ code }) })

export const onboardingInvite = (query: string) =>
  api<InviteOverview>('/launcher/referrals/onboarding', { method: 'POST', body: JSON.stringify({ code: query }) })

export const lookupInviter = (query: string) =>
  api<{ found: boolean; nickname: string | null }>('/launcher/referrals/lookup', {
    method: 'POST',
    body: JSON.stringify({ query }),
  })

const PENDING_CODE_KEY = 'm-invite-code'

export function normalizeInviteCode(raw: string): string {
  return (raw || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16)
}

/// Код из ссылки живёт до первого входа и первого вопроса в онбординге, поэтому
/// лежит в localStorage: сессионное хранилище не переживает перезапуск после установки.
export function rememberInviteCode(raw: string): void {
  const code = normalizeInviteCode(raw)
  if (!code) return
  try {
    localStorage.setItem(PENDING_CODE_KEY, code)
  } catch {}
}

export function peekInviteCode(): string {
  try {
    return normalizeInviteCode(localStorage.getItem(PENDING_CODE_KEY) || '')
  } catch {
    return ''
  }
}

export function dropInviteCode(): void {
  try {
    localStorage.removeItem(PENDING_CODE_KEY)
  } catch {}
}

export function takeInviteCode(): string {
  const code = peekInviteCode()
  dropInviteCode()
  return code
}

/// Страница входа на сайте принимает `ref`: регистрация новичка по ссылке друга
/// закрепит его за пригласившим без ручного ввода.
export function withInviteRef(url: string): string {
  const code = peekInviteCode()
  if (!code) return url
  try {
    const u = new URL(url)
    if (!u.searchParams.has('ref')) u.searchParams.set('ref', code)
    return u.toString()
  } catch {
    return url
  }
}

export const daysText = (n: number) => n + ' ' + plural(n, t('день'), t('дня'), t('дней'))
export const friendsText = (n: number) => n + ' ' + plural(n, t('друг'), t('друга'), t('друзей'))

/** Награды ступени по одной: «Иконка «Аметист»», «Эпический сундук», «14 дней PLUS». */
export function tierRewardParts(tier: Pick<InviteTier, 'plusDays' | 'chestName'> & { perks?: InvitePerk[] }): string[] {
  const parts: string[] = []
  for (const p of tier.perks ?? []) parts.push(p.kind === 'icon' ? t('Иконка «{name}»', { name: p.name }) : p.name)
  if (tier.chestName) parts.push(tier.chestName)
  if (tier.plusDays > 0) parts.push(daysText(tier.plusDays) + ' PLUS')
  return parts
}

export function tierRewardText(t: Pick<InviteTier, 'plusDays' | 'chestName'> & { perks?: InvitePerk[] }): string {
  return tierRewardParts(t).join(' + ')
}

export function tierProgress(qualified: number, tiers: Pick<InviteTier, 'friends'>[]): number {
  const next = tiers.find((t) => t.friends > qualified)
  if (!next) return 1
  const prev = [...tiers].reverse().find((t) => t.friends <= qualified)?.friends ?? 0
  return Math.max(0, Math.min(1, (qualified - prev) / (next.friends - prev)))
}

/** «50 минут из 60»: «0:50 из 1:00» читали как время на часах (владелец 26.12.2026). */
function playedText(seconds: number, needSeconds: number): string {
  const n = Math.floor(Math.max(0, seconds) / 60)
  const m = Math.round(needSeconds / 60)
  return plural(n, t('{n} минута из {m}', { n, m }), t('{n} минуты из {m}', { n, m }), t('{n} минут из {m}', { n, m }))
}

export function friendStatusText(f: Pick<InviteFriend, 'status' | 'wait' | 'playSeconds'>, needSeconds: number): string {
  if (f.status === 'qualified') return t('Засчитан')
  if (f.status === 'rejected') return t('Не засчитан')
  if (f.wait === 'email') return t('Ждёт подтверждения почты')
  if (f.wait === 'queue') return t('Засчитаем в ближайшие сутки')
  return playedText(f.playSeconds, needSeconds)
}
