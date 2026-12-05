import { useSyncExternalStore } from 'react'
import { create } from 'zustand'
import { readPref, writePref } from './prefs'

export const SNOW_KEY = 'm-festive-snow'

export type SnowChoice = boolean | null

const storedChoice = (): SnowChoice => {
  const v = readPref(SNOW_KEY, '')
  return v === '1' ? true : v === '0' ? false : null
}

export const useSnowChoice = create<{ choice: SnowChoice; choose: (on: boolean) => void }>((set) => ({
  choice: storedChoice(),
  choose: (on) => {
    writePref(SNOW_KEY, on ? '1' : '0')
    set({ choice: on })
  },
}))

export const snowShown = (choice: SnowChoice, auto: boolean): boolean => choice ?? auto

const REDUCE = '(prefers-reduced-motion: reduce)'
function subscribeReduce(cb: () => void): () => void {
  const mq = typeof window !== 'undefined' ? window.matchMedia?.(REDUCE) : undefined
  mq?.addEventListener?.('change', cb)
  return () => mq?.removeEventListener?.('change', cb)
}
const reduceNow = () => typeof window !== 'undefined' && !!window.matchMedia?.(REDUCE).matches

// Read the live background pref directly instead of through state/viewPrefs: importing that
// module here pulls it into its own startup chunk and grows the startup budget for a lazy layer.
const VIEW_PREFS_EVENT = 'm-view-prefs'
function subscribeBg(cb: () => void): () => void {
  window.addEventListener(VIEW_PREFS_EVENT, cb)
  return () => window.removeEventListener(VIEW_PREFS_EVENT, cb)
}
const bgAnimNow = () => readPref('m-anim-bg', '1') !== '0'

function useSnowAuto(): boolean {
  const bgAnim = useSyncExternalStore(subscribeBg, bgAnimNow, bgAnimNow)
  const reduced = useSyncExternalStore(subscribeReduce, reduceNow, reduceNow)
  // Лёгкий режим снег не выключает: он идёт реже (FestiveLayer берёт меньший масштаб).
  return bgAnim && !reduced
}

export function useSnowOn(): boolean {
  const choice = useSnowChoice((s) => s.choice)
  const auto = useSnowAuto()
  return snowShown(choice, auto)
}
