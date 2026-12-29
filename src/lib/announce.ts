/**
 * Окно-объявление при входе: картинка, строка, одна кнопка и крестик. Что показать, говорит служба; лаунчер берёт список заранее и
 * хранит на диске, поэтому в минуту показа никто никуда не ходит (владелец 26.12.2026: «заходил в лаунчер, там объявление, нажал
 * крестик и закрыл»). Здесь только правила, без сети и экрана.
 */
export interface Announcement {
  id: string
  /** `newyear` — новогодняя ночь со своим окном; остальное — обычное объявление. */
  kind: 'promo' | 'newyear'
  /** Мгновения начала и конца, мс. Для `localTime` посчитаны по часам игрока. */
  from: number
  to: number
  title: string
  text: string
  button: string
  /** Куда ведёт кнопка: экран или раздел магазина, адрес сайта Millida. Пусто — кнопка просто закрывает. */
  go: string
  art: string
  /** Один раз на человека; иначе раз в день. */
  once: boolean
  /** Выключатель ролика: сломался у людей — служба ставит false, сундук открывается прежней сценой. */
  film: boolean
}

type Raw = Record<string, unknown>
const obj = (v: unknown): Raw => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Raw) : {})
const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '')

/** Текст на языке игрока; нет — по-английски, нет и его — по-русски. Строка вместо таблицы — одна на всех. */
function said(v: unknown, locale: string, max: number): string {
  if (typeof v === 'string') return str(v, max)
  const t = obj(v)
  for (const k of [locale, locale.split('-')[0]!, ...(locale.startsWith('ru') ? [] : ['en']), 'ru', 'en']) {
    const s = str(t[k], max)
    if (s) return s
  }
  return ''
}

/** `2026-12-31T23:00` по часам игрока, если `local`; иначе время обязано назвать пояс само. */
export function momentOf(v: unknown, local: boolean): number {
  if (typeof v !== 'string') return NaN
  const m = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?)(Z|[+-]\d{2}:?\d{2})?$/.exec(v.trim())
  if (!m) return NaN
  if (local) return Date.parse(m[1]!)
  return m[2] ? Date.parse(v.trim()) : NaN
}

/** Картинки и ссылки — только свои: ответ службы не должен уметь увести игрока на чужой сайт. */
const OURS = /^https:\/\/(?:[a-z0-9-]+\.)*millida\.(?:net|trade)\//i
const GO = /^[a-z][a-z0-9:_-]{0,60}$/i

export function readAnnouncements(raw: unknown, locale: string): { now: number; list: Announcement[] } {
  const r = obj(raw)
  const now = typeof r.now === 'string' ? Date.parse(r.now) : typeof r.now === 'number' ? r.now : NaN
  const list = (Array.isArray(r.items) ? r.items : []).slice(0, 20).flatMap((x): Announcement[] => {
    const c = obj(x)
    const id = str(c.id, 60)
    const local = c.localTime === true
    const [from, to] = [momentOf(c.from, local), momentOf(c.to, local)]
    const kind = c.kind === 'newyear' ? 'newyear' : c.kind === 'promo' || c.kind === undefined ? 'promo' : null
    const title = said(c.title, locale, 60)
    if (!id || !kind || !(to > from) || (kind === 'promo' && !title)) return []
    const go = str(c.go, 300)
    const art = str(c.art, 300)
    return [{ id, kind, from, to, title, text: said(c.text, locale, 140), button: said(c.button, locale, 24), go: GO.test(go) || OURS.test(go) ? go : '', art: OURS.test(art) || art.startsWith('/') ? art : '', once: c.once !== false, film: c.film !== false }]
  })
  return { now, list }
}

/** Что уже закрыли: номер → когда. */
export type Seen = Record<string, number>
const DAY = 86_400_000

const sameDay = (a: number, b: number) => new Date(a).toDateString() === new Date(b).toDateString()

export const isSeen = (a: Pick<Announcement, 'id' | 'once'>, seen: Seen, now: number): boolean => {
  const at = seen[a.id]
  return at !== undefined && (a.once || sameDay(at, now))
}

/** Что показать сейчас. Порядок задаёт служба: первое в списке показывается первым. */
export const pickAnnouncement = (list: readonly Announcement[], seen: Seen, now: number): Announcement | null =>
  list.find((a) => now >= a.from && now < a.to && !isSeen(a, seen, now)) ?? null

/** Когда список скажет другое: следующее начало или конец. Лаунчер, открытый с вечера, покажет окно сам, без перезахода. */
export function nextEdge(list: readonly Announcement[], now: number): number {
  return Math.min(Infinity, ...list.flatMap((a) => [a.from, a.to]).filter((x) => x > now))
}

/** Старые отметки не копятся: два месяца спустя номер никому не нужен. */
export const trimSeen = (seen: Seen, now: number): Seen => Object.fromEntries(Object.entries(seen).filter(([, at]) => typeof at === 'number' && now - at < 60 * DAY))
