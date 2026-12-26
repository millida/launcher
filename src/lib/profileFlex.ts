import { api } from './api'
import type { ProfileCard } from './profile'
import { profileXp, type XpLevel } from './profileLevel'

/**
 * Чем профиль хвастается: часы, серия, серверы, редкость вещей. Те же ручки и те же правила, что у
 * страницы /u/<ник> на сайте (millida-web src/components/profile-v2/flex.ts). Скрытое хозяином служба не присылает.
 */
export interface FlexServer { name: string; slug: string; ip: string; icon: string | null; hours: number; rank: number | null; of: number | null; /** Сколько сезонов подряд в первой тройке. */ seasons: number }
export interface FlexSkin { id: string; url: string; slim: boolean; current: boolean }
export interface ProfileFlex {
  /** Служба чисел не прислала: известно только то, что есть в карточке. Уровня и серверов нет, и просить о них нечего. */
  bare?: boolean
  players: number
  level: XpLevel
  hours: number
  streak: { cur: number; best: number } | null
  /** Убийства подряд без смерти: рекорд и побит ли он во второй раз. Считает мод. */
  kills: { best: number; again: boolean } | null
  owners: Record<string, number>
  servers: FlexServer[]
  days: { from: string; hours: number[] } | null
  skins: FlexSkin[]
  /** Надетое сейчас — то же, что видят рядом в игре. */
  worn: { id: string; variant: string }[]
  /** Закреплённые вещи. */
  pins: string[]
}

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v && typeof v === 'object' ? (v as Raw) : {})
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
const str = (v: unknown): string => (typeof v === 'string' ? v : '')

export function parseFlex(highlights: unknown, skins: unknown, look?: unknown): ProfileFlex {
  const r = obj(highlights)
  const xp = obj(r.xp)
  const level = profileXp({ hours: num(xp.hours), achievements: num(xp.awards), items: num(xp.items), friends: num(xp.friends) })
  const streak = obj(r.streak)
  const days = obj(r.days)
  const hours = arr(days.hours).map(num)
  return {
    ...(r.xp ? null : { bare: true }),
    players: num(r.players),
    level,
    hours: num(xp.hours),
    streak: num(streak.best) ? { cur: num(streak.cur), best: num(streak.best) } : null,
    kills: num(obj(r.kills).best) ? { best: num(obj(r.kills).best), again: num(obj(r.kills).beaten) > 1 } : null,
    owners: Object.fromEntries(Object.entries(obj(r.items)).map(([k, v]) => [k, num(v)])),
    servers: arr(r.servers).map(obj).filter((s) => str(s.slug) && num(s.hours)).map((s) => ({ name: str(s.name), slug: str(s.slug), ip: str(s.ip), icon: str(s.iconUrl) || null, hours: num(s.hours), rank: num(s.rank) || null, of: num(s.of) || null, seasons: num(s.seasons) })),
    days: str(days.from) && hours.some((h) => h > 0) ? { from: str(days.from), hours } : null,
    skins: arr(obj(skins).items)
      .map(obj)
      .filter((s) => str(s.id) && str(s.textureUrl))
      .map((s) => ({ id: str(s.id), url: str(s.textureUrl), slim: s.model === 'slim', current: s.isActive === true })),
    worn: arr(obj(look).equipped).map(obj).filter((i) => str(i.id)).map((i) => ({ id: str(i.id), variant: str(i.variant) })),
    pins: arr(obj(look).showcase).map(str).filter(Boolean),
  }
}

export async function fetchFlex(ref: string): Promise<ProfileFlex> {
  const at = '/users/public/' + encodeURIComponent(ref)
  const get = (path: string) => api<unknown>(path).catch(() => null)
  const [highlights, skins, look] = await Promise.all([get(at + '/highlights'), get(at + '/skins'), get(at + '/look')])
  return parseFlex(highlights, skins, look)
}

/** Что лаунчер знает сам: свои серверы из счётчика часов и свою серию. */
export interface LocalPlay { servers: readonly { key: string; label: string; seconds: number }[]; streak: number }
const HOUR = 3600
const localServers = (list: LocalPlay['servers']): FlexServer[] =>
  list
    .filter((s) => s.seconds >= HOUR)
    .sort((a, b) => b.seconds - a.seconds)
    .map((s) => ({ name: s.label || s.key, slug: '', ip: s.key, icon: null, hours: s.seconds / HOUR, rank: null, of: null, seasons: 0 }))

/** Страница одна на всех: чего служба не прислала (она старая, игрок без аккаунта), берётся из карточки профиля и из самого лаунчера. */
export function withCard(flex: ProfileFlex | null, card: ProfileCard, hours = 0, local?: LocalPlay): ProfileFlex {
  const f = flex ?? parseFlex(null, null)
  if (!f.bare) return f
  const own = local ? { servers: localServers(local.servers), streak: local.streak > 0 ? { cur: local.streak, best: local.streak } : null } : null
  return { ...f, ...own, hours: card.stats?.hours ?? hours }
}

/** «ff.funtime.su» → «funtime.su», слоган после черты отрезан. */
export function serverName(name: string): string {
  const short = name.split(/\s+[-–—|•]+\s+/)[0]?.trim() || name
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(short)) return short
  const parts = short.split('.')
  return parts.length > 2 ? parts.slice(-2).join('.') : short
}

/** Служба знает вещь и расцветку, каталог лаунчера — каждую расцветку отдельной вещью. Расцветку, которой уже нет, заменяет первая. */
export function wornCodes(worn: ProfileFlex['worn'], items: readonly { id: string; baseId?: string; variants?: { name: string }[] }[]): string[] {
  return worn.flatMap((w) => {
    const kin = items.filter((i) => i.id === w.id || i.baseId === w.id)
    const hit = kin.find((i) => w.variant && i.variants?.[0]?.name === w.variant) ?? kin[0]
    return hit ? [hit.id] : []
  })
}
