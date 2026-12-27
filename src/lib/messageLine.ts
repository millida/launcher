import { parseCallLog } from './call/callLog'
import { parseInvite } from './invite'
import { parsePartyCard } from './partyCard'
import { markPreview, parseMark } from './waypointShare'
import { t } from '../i18n'

/** Сообщение одной строкой: уведомление и строка друга. Служебные записи читаются словами, а не кодом. */
export function messageLine(m: { text?: string; attachment?: { kind?: string } | null }): string {
  const text = String(m.text || '')
  if (m.attachment?.kind === 'voice') return t('Голосовое сообщение')
  if (m.attachment?.kind === 'image') return t('Картинка')
  const call = parseCallLog(text)
  if (call) return call.outcome === 'done' ? t('Звонок завершён') : t('Пропущенный звонок')
  const mark = parseMark(text)
  if (mark) return markPreview(mark)
  if (parsePartyCard(text)) return t('Зовёт в компанию')
  return parseInvite(text) ? t('Приглашение на сервер') : text
}
