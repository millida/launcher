import { api } from './api'
import { hasTauri } from '../ipc/tauri'
import { quickJoin } from './joinServer'
import { loadRooms, roomErrorCode, type Room } from './rooms'
import { showToast } from '../state/ui'
import { t } from '../i18n'

/** Бронь слота на время загрузки: `POST /v2/rooms/:id/reserve` → `{reservedUntil, slotsLeft}`; снимается `DELETE`. */
export const RESERVE_MS = 5 * 60_000

export async function reserveSeat(roomId: string): Promise<number> {
  const res = await api<{ reservedUntil?: number | string }>('/rooms/' + encodeURIComponent(roomId) + '/reserve', { method: 'POST' })
  const at = Number(res?.reservedUntil) || Date.parse(String(res?.reservedUntil || ''))
  return at > Date.now() ? at : Date.now() + RESERVE_MS
}

export const releaseSeat = (roomId: string) => api('/rooms/' + encodeURIComponent(roomId) + '/reserve', { method: 'DELETE' }).catch(() => {})

/** Один клик: бронь, загрузка сборки, вход. `onHold` получает конец брони; промис ждёт конца входа. */
export async function playRoom(r: Room, onHold: (until: number) => void, address = r.address, cancelled: () => boolean = () => false): Promise<boolean> {
  let until = Date.now() + RESERVE_MS
  if (r.source === 'hosting') {
    try {
      until = await reserveSeat(r.id)
    } catch (e) {
      const why = roomErrorCode(e)
      if (why === 'ROOM_FULL' || why === 'ROOM_QUEUE_FULL') showToast(t('Комната полная — попробуй позже'), 'error')
      else if (why === 'ROOM_BANNED') showToast(t('Ты забанен в этой комнате'), 'error')
      else until = Date.now() + RESERVE_MS
      if (why === 'ROOM_FULL' || why === 'ROOM_QUEUE_FULL' || why === 'ROOM_BANNED') return false
    }
  }
  onHold(until)
  // В браузере загрузки нет — показываем отсчёт брони, как в приложении.
  if (!hasTauri()) await new Promise((res) => setTimeout(res, 9000))
  if (cancelled()) return false
  try {
    await quickJoin(address, r.name, r.onlineMode, r.version ? [r.version] : undefined)
    return true
  } catch {
    return false
  } finally {
    if (r.source === 'hosting') void releaseSeat(r.id)
  }
}

/** Присоединиться к другу: комнату берём из списка по id. */
export async function joinFriendRoom(roomId: string, onHold: (until: number) => void): Promise<boolean> {
  const r = (await loadRooms().catch(() => [])).find((x) => x.id === roomId)
  if (!r || !r.address) {
    showToast(t('Комната закрыта'), 'error')
    return false
  }
  return playRoom(r, onHold)
}
