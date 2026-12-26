import { RECS_UID_KEY, dayIndex, hashStr } from '../../lib/recsMix'

/**
 * Баннер справа в лобби — карусель (владелец 11.10.2026: «реклама, которая раз
 * в минуту меняется»). С 25.11.2026 из сборок и серверов в ней только Аркания, она и открывает карусель:
 * Анархию, PrisonRPG и «Абонент» владелец убрал, карточки их слайдов остались в Recommend.tsx.
 */
export type PromoSlide = 'gift' | 'collection' | 'abonent' | 'discord' | 'telegram' | 'anarchy' | 'arcania' | 'prisonrpg' | 'invite' | 'host'

export const PROMO_ORDER: PromoSlide[] = ['arcania', 'invite', 'discord', 'telegram']
/** Слайд держится 7 секунд (владелец 11.10.2026: «минута — слишком долго»); наведение держит. */
export const PROMO_ROTATE_MS = 7_000

/** Отдельное вечное приглашение лаунчера: по числу входов видно, сколько привёл баннер. */
export const DISCORD_INVITE = 'https://discord.gg/ec8xAhDSH7'
/** Канал Millida в Telegram: баннер зовёт подписаться. */
export const TELEGRAM_CHAT = 'https://t.me/millida'
/** The English channel: outside the Russian market the slide leads here, and the shop reward stays with the Russian one. */
export const TELEGRAM_CHAT_EN = 'https://t.me/+jIWFeqVflbdiNjUy'

export const telegramChat = (ruContent: boolean) => (ruContent ? TELEGRAM_CHAT : TELEGRAM_CHAT_EN)
export { ARCANIA_SLUG } from '../../lib/arcaniaRelease'

/** Слайды, которые сейчас можно показать: сборка без карточки в каталоге выпадает. */
/** A running cosmetics collection is the freshest news: it opens the carousel ahead of the owner-ordered slides. */
export function promoSlides(ready: { arcania: boolean; invite: boolean; gift?: boolean; collection?: boolean; tgReward?: boolean; host?: boolean }): PromoSlide[] {
  // Незабранный нимб новичка открывает карусель: первая вещь важнее любой новости (владелец 23.12.2026).
  // «Позови друга в этот мир» после игры — слайд карусели, открывает её (условия показа прежние).
  const release: PromoSlide[] = [...(ready.gift ? (['gift'] as const) : []), ...(ready.collection ? (['collection'] as const) : []), ...(ready.host ? (['host'] as const) : [])]
  const order = PROMO_ORDER.filter((s) => (s === 'arcania' ? ready.arcania : s === 'invite' ? ready.invite : true))
  // Воронка «привязка Telegram» (штаб 08.12.2026): незабранная награда идёт вторым слайдом, а не четвёртым, —
  // привязанный Telegram открывает игроку бота: письма о продлении, возвраты, рассылки по цепочкам.
  if (ready.tgReward) {
    const rest = order.filter((s) => s !== 'telegram')
    const lead = rest[0] === 'arcania' ? 1 : 0
    return release.concat(rest.slice(0, lead), 'telegram', rest.slice(lead))
  }
  return release.concat(order)
}

/** Слайды, с которых карусель всегда начинает: у остальных первый показ разложен по дням и игрокам. */
const LEADS: PromoSlide[] = ['gift', 'collection', 'arcania', 'host']
export const leadOpens = (slides: PromoSlide[]): boolean => !!slides[0] && LEADS.includes(slides[0])

/** Пока нимб не забран, карусель стоит на нём и сама не листается; стрелками, точками и свайпом — можно (штаб 23.12.2026). */
export const promoRotates = (slides: PromoSlide[]): boolean => slides[0] !== 'gift'

/** С какого слайда начать: у каждого игрока свой день — так все слайды получают показы поровну. */
export function promoStart(count: number, day: number, salt: number): number {
  if (count <= 0 || !Number.isFinite(day) || !Number.isFinite(salt)) return 0
  return (((Math.floor(day) + Math.floor(salt)) % count) + count) % count
}

export function promoAt(slides: PromoSlide[], start: number, step: number): PromoSlide | null {
  if (!slides.length) return null
  const n = slides.length
  const i = (((Math.floor(start) + Math.floor(Number.isFinite(step) ? step : 0)) % n) + n) % n
  return slides[i] ?? null
}

let seed: { day: number; salt: number } | null = null

/** Заморожено при первом вызове: полночь или перерисовка не меняют слайд под курсором. */
export function promoSeed(): { day: number; salt: number } {
  if (seed) return seed
  let uid = 'anon'
  try {
    uid = localStorage.getItem(RECS_UID_KEY) || 'anon'
  } catch {}
  seed = { day: dayIndex(), salt: hashStr(uid) }
  return seed
}
