import { api } from './api'
import { hasTauri } from '../ipc/tauri'
import { quickJoin } from './joinServer'
import { loadRooms, roomErrorCode, type Room } from './rooms'
import { showToast } from '../state/ui'
import { useRoomHold } from '../state/roomHold'
import { t } from '../i18n'

/** Бронь слота на время загрузки: `POST /v2/rooms/:id/reserve` → `{reservedUntil, slotsLeft}`; снимается `DELETE`. */
export const RESERVE_MS = 5 * 60_000

export async function reserveSeat(roomId: string): Promise<number> {
  const res = await api<{ reservedUntil?: number | string }>('/rooms/' + encodeURIComponent(roomId) + '/reserve', { method: 'POST' })
  const at = Number(res?.reservedUntil) || Date.parse(String(res?.reservedUntil || ''))
  return at > Date.now() ? at : Date.now() + RESERVE_MS
}

export const releaseSeat = (roomId: string) => api('/rooms/' + encodeURIComponent(roomId) + '/reserve', { method: 'DELETE' }).catch(() => {})

let cancelFlag = false
let heldId = ''

/** «Отмена» на плашке: бронь снимается, запуск, который ещё не начался, не стартует. */
export function cancelPlay() {
  cancelFlag = true
  if (heldId) void releaseSeat(heldId)
  heldId = ''
  useRoomHold.getState().clear()
}

/**
 * Один клик: бронь, запуск игры (загрузка сборки), вход на сервер. Плашка «Запускаем игру… место держим 5:00»
 * висит поверх экрана, пока идёт запуск; не вышло — причина остаётся на плашке. Возвращает true, если вход начат.
 */
export async function playRoom(r: Room, onHold: (until: number) => void = () => {}, address = r.address): Promise<boolean> {
  cancelFlag = false
  let until = Date.now() + RESERVE_MS
  if (r.source === 'hosting') {
    try {
      until = await reserveSeat(r.id)
    } catch (e) {
      const why = roomErrorCode(e)
      if (why === 'ROOM_FULL' || why === 'ROOM_QUEUE_FULL') showToast(t('Комната полная — попробуй позже'), 'error')
      else if (why === 'ROOM_BANNED') showToast(t('Ты забанен в этой комнате'), 'error')
      if (why === 'ROOM_FULL' || why === 'ROOM_QUEUE_FULL' || why === 'ROOM_BANNED') return false
    }
    heldId = r.id
  }
  onHold(until)
  useRoomHold.getState().hold({ id: r.id, name: r.name }, until)
  // В браузере загрузки нет — показываем отсчёт брони, как в приложении.
  if (!hasTauri()) await new Promise((res) => setTimeout(res, 9000))
  if (cancelFlag) return false
  try {
    await quickJoin(address, r.name, r.onlineMode, r.version ? [r.version] : undefined)
    useRoomHold.getState().clear()
    return true
  } catch (e) {
    if (!cancelFlag) {
      const msg = String((e as Error)?.message || e || '').replace(/^Error:\s*/, '')
      // «no-profile» — человек сам отказался от выбора сборки или версии.
      useRoomHold.getState().fail(msg === 'no-profile' ? t('сборка не выбрана') : msg || t('неизвестная ошибка'))
    }
    return false
  } finally {
    if (r.source === 'hosting' && heldId === r.id) void releaseSeat(r.id)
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
