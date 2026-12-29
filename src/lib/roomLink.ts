import { api, hasMillidaAccount } from './api'
import { SECRETS_CHANGED_EVENT } from './secure'
import { openAccountAdd } from '../state/accountAdd'
import { loadRooms, roomErrorCode, type Room } from './rooms'
import { playRoom } from './roomJoin'
import { uiConfirm } from '../state/confirm'
import { usePartyStore } from '../state/party'
import { useRoomsIntent } from '../state/roomsIntent'
import { setScreen, showToast } from '../state/ui'
import { t } from '../i18n'

/** millida://room/<код>: код → адрес (`POST /rooms/join`), бронь и вход. Ссылку может открыть любая страница — спрашиваем один раз. */
export async function openRoomByCode(raw: string) {
  const code = raw.trim().toUpperCase()
  if (!/^[A-Z0-9]{4,12}$/.test(code)) return
  const ok = await uiConfirm(t('Зовут в комнату'), { title: 'Millida', confirmLabel: t('Войти'), danger: false })
  if (!ok) return
  try {
    const res = await api<{ address?: string; roomId?: string }>('/rooms/join', { method: 'POST', body: JSON.stringify({ code }) })
    if (!res?.address) throw new Error('no-address')
    const known = (await loadRooms().catch(() => [])).find((r) => r.id === res.roomId)
    const room = known || ({ id: res.roomId || code, name: t('Комната {code}', { code }), source: 'hosting', address: res.address, version: '', onlineMode: false } as Room)
    showToast(t('Место за тобой на 5 минут'))
    await playRoom(room, () => {}, res.address)
  } catch (e) {
    const why = roomErrorCode(e)
    if (why === 'ROOM_BANNED') showToast(t('Ты забанен в этой комнате'), 'error')
    else if (why === 'ROOM_FULL' || why === 'ROOM_QUEUE_FULL') showToast(t('Комната полная — попробуй позже'), 'error')
    else showToast(t('Нет комнаты с таким кодом'), 'error')
  }
}

/** millida://room/new: окно комнат сразу на мастере «Создать комнату». */
export function openRoomWizard() {
  setScreen('play')
  useRoomsIntent.setState({ wizard: true })
  usePartyStore.getState().set({ roomsOpen: true })
}

/**
 * «Войти и оплатить» в мастере комнаты: окно входа лежит под окном комнат, поэтому комнаты закрываются
 * (черновик мастера сохранён), а как только вход состоялся — мастер открывается снова на том же шаге.
 * Вход не состоялся — черновик ждёт следующего «Создать комнату».
 */
let resumeArmed = false
export function signInForRoom() {
  usePartyStore.getState().set({ roomsOpen: false })
  openAccountAdd('millida')
  if (resumeArmed) return
  resumeArmed = true
  const back = () => {
    if (!hasMillidaAccount()) return
    window.removeEventListener(SECRETS_CHANGED_EVENT, back)
    resumeArmed = false
    openRoomWizard()
  }
  window.addEventListener(SECRETS_CHANGED_EVENT, back)
}
