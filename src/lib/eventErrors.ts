import { getLocale, t } from '../i18n'

/**
 * Отказы новогоднего события (docs/NEW-YEAR-2026-API.md): служба шлёт 409 с машинным `code` и русской
 * фразой в `message`. Ядро передаёт вебвью только `http 409: <message>`; общий текст 409
 * («Занято — выбери другое значение») здесь вводит в заблуждение.
 */
const CODES = {
  get NO_FRAGMENTS() { return t('Нет фрагментов этой вещи — докупить можно от одного') },
  get FINAL_ITEM() { return t('Финальную вещь сезона докупить нельзя') },
  get SEASON_OVER() { return t('Докупка закончилась 10 января') },
  get ALREADY_SENT() { return t('Письмо уже отправлено') },
  get CLOSED() { return t('Почта эльфов закрыта') },
}
export type EventCode = keyof typeof CODES

const raw = (e: unknown) => String((e as { message?: string } | null)?.message ?? e ?? '')

/**
 * Служба (30.11.2026): в `message` всегда русская фраза, код лежит рядом в поле `code`, которое ядро
 * в вебвью не передаёт. Две фразы письма названы точно — по ним узнаём код; на случай, если ядро
 * когда-нибудь передаст код текстом, ищем и его.
 */
const PHRASES: [RegExp, EventCode][] = [
  [/письмо уже отправлено/i, 'ALREADY_SENT'],
  [/почта эльфов закрыта/i, 'CLOSED'],
]

/** Отказ 409 события? Без 409 — null: остальное разбирает apiErrorText. `phrase` — слова службы, по-русски. */
export function eventConflict(e: unknown): { code: EventCode | null; text: string | null; phrase: string } | null {
  const s = raw(e)
  if (!/^(Error:\s*)?http 409\b/i.test(s)) return null
  const phrase = s.replace(/^(Error:\s*)?http 409:?\s*/i, '').trim()
  const code =
    (Object.keys(CODES) as EventCode[]).find((c) => new RegExp('\\b' + c + '\\b').test(s)) ?? PHRASES.find(([re]) => re.test(phrase))?.[1] ?? null
  return { code, text: code ? CODES[code] : null, phrase }
}

/** Докупка фрагментов: русскому игроку — фраза службы (она точнее), остальным — «не докупить», а не «занято». */
export function topUpConflictText(e: unknown): string | null {
  const c = eventConflict(e)
  if (!c) return null
  if (c.text) return c.text
  return getLocale() === 'ru' && /[а-яё]/i.test(c.phrase) ? c.phrase : t('Эту вещь сейчас не докупить')
}
