import { api } from './api'
import type { Rarity } from './rubies'
import { normRarity } from '../components/shop/rarity'

/*
 * Профиль игрока: карточка от службы и запасной путь. Без аккаунта или связи свой профиль собирается из того, что есть в
 * лаунчере (инвентарь, часы, друзья); выбор вещей лежит на этом ПК и уезжает на сервер при следующем успехе.
 */

/** Сколько вещей можно закрепить: столько хранит служба (services core/users/showcase.service.ts). */
export const SHOWCASE_MAX = 6

export type ProfileTier = 'PLUS' | 'DIAMOND'

export interface ShowcaseItem {
  code: string
  name: string
  rarity: Rarity
  slot?: string
  previewUrl: string | null
}

export interface ProfileStats {
  hours: number
  friends: number
  owned: number
}

export interface ProfileCard {
  nick: string
  skinUrl: string | null
  slim: boolean
  /** Профиль скрыт от смотрящего: вещей и чисел нет. */
  locked: boolean
  tier: ProfileTier | null
  showcase: ShowcaseItem[] | null
  stats: ProfileStats | null
  /** Собран в лаунчере, а не получен от службы. */
  local?: boolean
}

export interface MyProfile {
  card: ProfileCard
  /** Коды своих вещей, как их знает лаунчер; null — узнать не вышло. */
  items: ShowcaseItem[] | null
  /** Закреплённые: стоят в коллекции первыми. */
  pins: string[]
}

// ---------- разбор ответов службы ----------

type Raw = Record<string, any> | null | undefined

const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

export function parseShowcaseItem(r: Raw): ShowcaseItem | null {
  if (!r || typeof r.code !== 'string') return null
  return {
    code: r.code,
    name: String(r.name ?? r.code),
    rarity: normRarity(r.rarity) ?? 'COMMON',
    slot: typeof r.slot === 'string' ? r.slot : undefined,
    previewUrl: typeof r.previewUrl === 'string' && r.previewUrl ? r.previewUrl : null,
  }
}

function parseStats(r: Raw): ProfileStats | null {
  if (!r || typeof r !== 'object') return null
  // Старая служба кладёт в `stats` счётчики времени (totalSeconds) — это не карточка.
  if (!('hours' in r) && !('rareItems' in r)) return null
  return { hours: num(r.hours), friends: num(r.friends), owned: num(r.items && typeof r.items === 'object' ? r.items.owned : r.items) }
}

/** Тариф служба отдаёт значком. */
function tierOf(badges: unknown): ProfileTier | null {
  const codes = Array.isArray(badges) ? badges.map((b: Raw) => String(b?.code ?? '')) : []
  return codes.includes('DIAMOND') ? 'DIAMOND' : codes.includes('PLUS') ? 'PLUS' : null
}

/** Карточка из ответа службы (`card` у друга, тело `/me/profile`). */
export function parseCard(r: Raw, fallbackNick = ''): ProfileCard {
  const c: Record<string, any> = r ?? {}
  const locked = !!c.locked
  return {
    nick: String(c.nickname ?? c.nick ?? fallbackNick),
    skinUrl: typeof c.skin?.url === 'string' && c.skin.url ? c.skin.url : null,
    slim: c.skin?.model === 'slim',
    locked,
    tier: locked ? null : tierOf(c.badges),
    showcase: !locked && Array.isArray(c.showcase) ? (c.showcase.map(parseShowcaseItem).filter(Boolean) as ShowcaseItem[]) : null,
    stats: locked ? null : parseStats(c.stats),
  }
}

export function parseMine(r: Raw): MyProfile {
  const items = r?.available?.showcaseItems
  const card = parseCard(r)
  return { card, pins: (card.showcase ?? []).map((i) => i.code), items: Array.isArray(items) ? (items.map(parseShowcaseItem).filter(Boolean) as ShowcaseItem[]) : [] }
}

// ---------- запросы ----------

export const fetchMyProfile = () => api('/me/profile').then((r) => parseMine(r))
/** Закреплённые вещи: одни на сайт и на лаунчер. */
const codesOf = (r: { items?: unknown } | null) => (Array.isArray(r?.items) ? r.items.filter((c): c is string => typeof c === 'string') : [])
export const fetchPins = () => api<{ items?: unknown }>('/users/me/showcase').then(codesOf)
export const savePins = (codes: string[]) => api<{ items?: unknown }>('/users/me/showcase', { method: 'PUT', body: JSON.stringify({ items: codes }) }).then(codesOf)

/** Чужой профиль: старые поля как были (статус, где играет) + новое поле `card`. */
export interface FriendView {
  card: ProfileCard | null
  text: string
  online: boolean
  playing: boolean
  serverName: string | null
  hours: number
}

export async function fetchFriendProfile(uid: string, nick: string): Promise<FriendView> {
  const path = uid ? '/friends/profile/' + encodeURIComponent(uid) : '/friends/profile/by-nick/' + encodeURIComponent(nick)
  const r = await api<Record<string, any>>(path)
  const seconds = num(r?.stats?.totalSeconds)
  return {
    card: r?.card ? parseCard(r.card, nick) : null,
    text: typeof r?.text === 'string' ? r.text : '',
    online: !!r?.online,
    playing: !!r?.playing,
    serverName: typeof r?.serverName === 'string' ? r.serverName : null,
    hours: Math.floor(seconds / 3600),
  }
}

// ---------- локальный запасной путь ----------

const LOCAL_KEY = 'm-profile-local-v1'

/** Выбор вещей, который ещё не уехал на сервер. Прежние версии клали рядом баннер, цвет и значки — их больше нет. */
export function readLocalPick(): string[] | null {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_KEY) ?? 'null') as { showcase?: unknown } | null
    return Array.isArray(raw?.showcase) ? raw.showcase.map(String).slice(0, SHOWCASE_MAX) : null
  } catch {
    return null
  }
}

export function writeLocalPick(codes: string[] | null) {
  try {
    if (codes) localStorage.setItem(LOCAL_KEY, JSON.stringify({ showcase: codes }))
    else localStorage.removeItem(LOCAL_KEY)
  } catch {
    /* хранилище закрыто — выбор живёт до закрытия страницы */
  }
}

/** Свой профиль из того, что есть в лаунчере. */
export function localProfile(f: { nick: string; hours: number; friends: number; tier: ProfileTier | null; /** null — инвентарь не ответил. */ items: ShowcaseItem[] | null }): MyProfile {
  return {
    card: { nick: f.nick, skinUrl: null, slim: false, locked: false, tier: f.tier, showcase: null, stats: { hours: f.hours, friends: f.friends, owned: f.items?.length ?? 0 }, local: true },
    items: f.items,
    pins: [],
  }
}
