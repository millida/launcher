/**
 * Шаг «Кто войдёт и голос» (между тарифом и оплатой). Выключен, пока служба комнат не знает полей access/voice:
 * включается правкой этой константы вместе с выкаткой службы (millida-services #477). Выключенным он не виден,
 * и в запрос создания поля не уходят.
 */
export const ROOM_ACCESS_STEP = false
export type RoomAccess = 'all' | 'friends' | 'code'
export const ACCESS_OPTIONS: ReadonlyArray<{ id: RoomAccess; icon: string }> = [
  { id: 'all', icon: 'i-globe' },
  { id: 'friends', icon: 'i-users' },
  { id: 'code', icon: 'i-key' },
]
/** Что уходит в запрос создания комнаты: только при включённом флаге. */
export const roomAccessFields = (access: RoomAccess, voice: boolean, on: boolean = ROOM_ACCESS_STEP): { access?: RoomAccess; voice?: boolean } => (on ? { access, voice } : {})
