import { useSyncExternalStore } from 'react'
import { readPref, writePref } from './prefs'

/**
 * Один выключатель на все звуки лаунчера: «Все», «Уведомления» — только сообщения и звонок, «Выкл» — тишина.
 * Его показывают настройки, шестерёнка в углу и первый запуск; громкость одна на щелчки, сообщения, сундуки и звонок.
 * Музыка — отдельно (state/music).
 */
export type SoundMode = 'off' | 'notify' | 'all'

const MODE = 'm-sound-mode'
const VOL = 'm-sound-vol'
/** До 25.12.2026 у щелчков был свой выключатель, и кнопка звука их не глушила. Выключенные им остаются выключенными. */
const CLICKS = 'm-ui-sfx'
/** Ключи до режимов. */
const OLD = { all: 'm-sound', clicks: 'm-sound-ui' }
export const DEFAULT_VOLUME = 60

const old = (key: string): string | null => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

export function soundMode(): SoundMode {
  const v = readPref(MODE, '')
  if (v === 'off' || v === 'notify') return v
  if (v !== 'all' && old(OLD.all) === '0') return 'off'
  if (v !== 'all' && old(OLD.clicks) === '0') return 'notify'
  return readPref(CLICKS, '1') === '0' ? 'notify' : 'all'
}

export function soundVolume(): number {
  const v = parseInt(readPref(VOL, String(DEFAULT_VOLUME)), 10)
  return Number.isFinite(v) ? Math.max(0, Math.min(100, v)) : DEFAULT_VOLUME
}

const subs = new Set<() => void>()
const tell = () => subs.forEach((f) => f())
const subscribe = (f: () => void) => {
  subs.add(f)
  return () => void subs.delete(f)
}

export function setSoundMode(mode: SoundMode) {
  writePref(MODE, mode)
  writePref(CLICKS, '1')
  try {
    localStorage.removeItem(OLD.all)
    localStorage.removeItem(OLD.clicks)
  } catch {}
  tell()
}

/** Громкость. Прибавили у выключенного звука — он включается: иначе ползунок двигается впустую. */
export function setSoundVolume(v: number) {
  writePref(VOL, String(v))
  if (v > 0 && soundMode() === 'off') return setSoundMode('all')
  tell()
}

/** Кнопка с динамиком глушит щелчки и эффекты, а сообщения друзей звучат (владелец 23.09.2026). Полная тишина — в настройках. */
export const toggleSound = () => setSoundMode(soundMode() === 'all' ? 'notify' : 'all')

export const useSoundMode = () => useSyncExternalStore(subscribe, soundMode)
export const useSoundVolume = () => useSyncExternalStore(subscribe, soundVolume)
