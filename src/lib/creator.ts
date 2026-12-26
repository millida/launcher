// Creator code (support for a blogger on purchases): requests to api.millida.net /launcher/creator-code. The code is stored on the server, not in the launcher.
import { api } from './api'
import { apiErrorText } from './apiError'
import type { ChestTier } from './rubies'
import { t } from '../i18n'

/**
 * Код автора (как Support-a-Creator в Fortnite, 24.09.2026). Контракт службы:
 *   GET    /launcher/creator-code         → CreatorSupport | { code: null }
 *   POST   /launcher/creator-code { code } → CreatorSupport (+ bonus) | 404 «Код не найден» | 400 { message }
 *   DELETE /launcher/creator-code         → { code: null }
 *   GET    /creator-codes/public/:code    → { code, name, avatarUrl? }
 * Код хранится на службе, а не в лаунчере: автору засчитываются покупки с сайта тоже.
 */

export interface CreatorSupport {
  code: string
  name: string
  avatarUrl?: string | null
  /** С какого момента человек поддерживает автора (ISO). */
  since: string
}

/** Бесплатный сундук за первый введённый код (правка владельца 24.09.2026). */
export interface CreatorBonus {
  chestId: string
  tier: ChestTier
}

export type CreatorAnswer = CreatorSupport & { bonus?: CreatorBonus | null }

/** Лендинг «Стать автором» (делается параллельно). */
export const CREATORS_URL = 'https://millida.net/creators?utm_source=launcher&utm_medium=shop&utm_campaign=creator_code'

const PATH = '/launcher/creator-code'

const orNull = <T extends { code: string | null }>(r: T | null | undefined) => (r && r.code ? r : null)

export const loadCreator = () => api<CreatorSupport | { code: null }>(PATH).then((r) => orNull(r) as CreatorSupport | null)

export const setCreator = (code: string) =>
  api<CreatorAnswer>(PATH, { method: 'POST', body: JSON.stringify({ code: code.trim() }) })

export const clearCreator = () => api<{ code: null }>(PATH, { method: 'DELETE' })

export const publicCreator = (code: string) =>
  api<{ code: string; name: string; avatarUrl?: string | null }>('/creator-codes/public/' + encodeURIComponent(code.trim()))

const rawOf = (e: unknown) => String((e as { message?: string } | null)?.message ?? e ?? '').replace(/^Error:\s*/, '')

/** Ответ «такого адреса нет»: служба ещё не выкатила коды авторов (или код не найден — смотря где). */
export const isNotFound = (e: unknown) => /\bhttp 404\b|^cannot (get|post|delete)\b|^not found$/i.test(rawOf(e).trim())

export const SOON = 'Коды авторов скоро заработают'

/**
 * Текст ошибки ввода. `live` — служба ответила на GET, значит 404 на POST —
 * это «код не найден», а не отсутствие адреса.
 */
export function creatorErrorText(e: unknown, live: boolean): string {
  if (isNotFound(e)) return live ? t('Код не найден') : t(SOON)
  return apiErrorText(e, t('Не получилось, попробуй позже'))
}

/** Подарок за первый код уже получен в этом лаунчере — плашку «+ сундук» больше не показываем. */
const BONUS_KEY = 'm-cc-bonus-used'
export function bonusUsed(): boolean {
  try {
    return localStorage.getItem(BONUS_KEY) === '1'
  } catch {
    return false
  }
}
export function markBonusUsed() {
  try {
    localStorage.setItem(BONUS_KEY, '1')
    // Старый способ (промокодом) помнил код в лаунчере — больше не нужен.
    localStorage.removeItem('m-creator-code')
  } catch {}
}

/**
 * Код стоит, а сундук за него не пришёл (26.12.2026, у 1 655 человек): тот же код уходит службе ещё раз. Второй сундук она не даёт
 * и время ввода не сдвигает. Отметка — на устройстве, своя у каждого аккаунта: сундук пришёл — больше не спрашиваем; не пришёл —
 * не чаще раза в день и не больше трёх раз (сундуки за код служба могла включить позже).
 */
const LATE_KEY = 'm-cc-late:'
const LATE_TRIES = 3
export async function lateBonus(code: string, account: string, day = new Date().toISOString().slice(0, 10), send = setCreator): Promise<CreatorBonus | null> {
  const key = LATE_KEY + account
  let was: { day: string; tries: number } = { day: '', tries: 0 }
  try {
    was = { ...was, ...(JSON.parse(localStorage.getItem(key) ?? '{}') as object) }
  } catch {}
  if (was.tries >= LATE_TRIES || was.day === day) return null
  const answer = await send(code)
  try {
    localStorage.setItem(key, JSON.stringify({ day, tries: answer.bonus ? LATE_TRIES : was.tries + 1 }))
  } catch {}
  return answer.bonus ?? null
}
