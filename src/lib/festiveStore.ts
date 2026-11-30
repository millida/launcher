import { create } from 'zustand'
import { readPref, writePref } from './prefs'

/**
 * Состояние новогодней темы — отдельно от её логики (lib/festive.ts): этот файл
 * нужен стартовому коду (hosts.tsx решает, качать ли слой), а проверка версии
 * и календарь приходят позже через import() и в стартовый бюджет не входят.
 */

export type FestiveScene = 'winter' | 'newyear'

export const FESTIVE_KEY = 'm-festive'

export interface FestiveState {
  /** Что идёт сейчас, если тема доступна; null — темы нет (обычная сборка вне флага). */
  scene: FestiveScene | null
  /** Новогодние даты по времени службы (в тестовой сборке — по дате проверки): снежинка у ника, снег лобби. */
  season: FestiveScene | null
  /** Выбор игрока в настройках. */
  on: boolean
  setOn: (on: boolean) => void
}

export const useFestive = create<FestiveState>((set) => ({
  scene: null,
  season: null,
  on: readPref(FESTIVE_KEY, '1') !== '0',
  setOn: (on) => {
    writePref(FESTIVE_KEY, on ? '1' : '0')
    set({ on })
  },
}))

/** Тема на экране: доступна и не выключена игроком. */
export const festiveActive = (s: Pick<FestiveState, 'scene' | 'on'>): FestiveScene | null => (s.on ? s.scene : null)

/**
 * Новогодняя музыка лобби (lib/festiveMusic): выключатель и громкость в настройках рядом со снегом.
 * Отдельно от радио Millida: радио — выбор игрока, эта музыка — часть темы и тихая по умолчанию.
 */

export const FESTIVE_MUSIC_KEY = 'm-festive-music'
export const FESTIVE_MUSIC_VOL_KEY = 'm-festive-music-vol'
export const FESTIVE_MUSIC_DEFAULT_VOL = 50

/** Музыка темы — настройка удобства: хватает хранилища вебвью, на диск ядра её не пишем (стартовый бюджет prefs). */
const local = (key: string, fallback: string): string => {
  try {
    return localStorage.getItem(key) ?? fallback
  } catch {
    return fallback
  }
}
const saveLocal = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* хранилище недоступно: выбор живёт до перезапуска */
  }
}

const readVol = () => {
  const v = parseInt(local(FESTIVE_MUSIC_VOL_KEY, String(FESTIVE_MUSIC_DEFAULT_VOL)), 10)
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : FESTIVE_MUSIC_DEFAULT_VOL
}

export interface FestiveMusicState {
  on: boolean
  vol: number
  setOn: (on: boolean) => void
  setVol: (vol: number) => void
}

export const useFestiveMusic = create<FestiveMusicState>((set) => ({
  on: local(FESTIVE_MUSIC_KEY, '1') !== '0',
  vol: readVol(),
  setOn: (on) => {
    saveLocal(FESTIVE_MUSIC_KEY, on ? '1' : '0')
    set({ on })
  },
  setVol: (vol) => {
    const v = Math.max(0, Math.min(100, Math.round(vol)))
    saveLocal(FESTIVE_MUSIC_VOL_KEY, String(v))
    set({ vol: v })
  },
}))

/** Громкость 0..100 → усиление: степень 1,5 — низ ползунка по-настоящему тихий; 50% по умолчанию — тихий фон поверх файла -24 LUFS. */
export const musicGain = (vol: number) => Math.pow(Math.max(0, Math.min(100, vol)) / 100, 1.5) * 0.9
