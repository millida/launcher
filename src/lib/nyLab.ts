import { create } from 'zustand'

/**
 * Раздел «Новый год · тест» в настройках — для тестировщиков, не для игроков.
 * Открывается пин-кодом: ввести его в поиск настроек или нажать семь раз на логотип
 * в «Лаунчер» и ввести там. Пин только прячет раздел от случайных глаз, это не защита:
 * всё, что меняет данные аккаунта (тестовая дата службы), служба разрешает только команде.
 */
export const NY_LAB_PIN = '0112'

const KEY = 'm-ny-lab'

function read(): boolean {
  // Только в dev-сборке: в бете и проде раздела нет, даже если ключ остался в localStorage.
  if (!import.meta.env.DEV) return false
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

function write(on: boolean) {
  try {
    if (on) localStorage.setItem(KEY, '1')
    else localStorage.removeItem(KEY)
  } catch {
    /* без хранилища раздел открыт до перезапуска */
  }
}

export const useNyLab = create<{ on: boolean; unlock: (pin: string) => boolean; lock: () => void }>((set) => ({
  on: read(),
  unlock: (pin) => {
    if (!import.meta.env.DEV) return false
    if (pin.trim() !== NY_LAB_PIN) return false
    write(true)
    set({ on: true })
    return true
  },
  lock: () => {
    write(false)
    set({ on: false })
  },
}))
