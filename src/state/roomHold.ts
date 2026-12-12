import { create } from 'zustand'

/**
 * Бронь места на время запуска игры: окно комнат уже закрыто, а плашка висит поверх любого экрана
 * («Запускаем игру… место держим 4:56»), пока идёт загрузка сборки и вход. Ошибка запуска остаётся на плашке.
 */
interface RoomHoldState {
  room: { id: string; name: string } | null
  until: number
  error: string
  hold: (room: { id: string; name: string }, until: number) => void
  fail: (error: string) => void
  clear: () => void
}

export const useRoomHold = create<RoomHoldState>((set) => ({
  room: null,
  until: 0,
  error: '',
  hold: (room, until) => set({ room, until, error: '' }),
  fail: (error) => set({ error }),
  clear: () => set({ room: null, until: 0, error: '' }),
}))
