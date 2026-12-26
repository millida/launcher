import { create } from 'zustand'
import { readPref, writePref } from '../lib/prefs'

export const VIEW_PREFS_EVENT = 'm-view-prefs'

const readBool = (v: string) => v !== '0'

export function charAnimOn(): boolean {
  return readBool(readPref('m-anim-char', '1'))
}

export function bgAnimOn(): boolean {
  return readBool(readPref('m-anim-bg', '1'))
}

export type PerfMode = 'auto' | 'low' | 'high'

export function perfMode(): PerfMode {
  const v = readPref('m-perf-mode', 'auto')
  return v === 'low' || v === 'high' ? v : 'auto'
}

interface ViewPrefsState {
  charAnim: boolean
  bgAnim: boolean
  perf: PerfMode
  setCharAnim: (v: boolean) => void
  setBgAnim: (v: boolean) => void
  setPerf: (v: PerfMode) => void
}

const notify = () => window.dispatchEvent(new Event(VIEW_PREFS_EVENT))

export const useViewPrefs = create<ViewPrefsState>((set) => ({
  charAnim: charAnimOn(),
  bgAnim: bgAnimOn(),
  perf: perfMode(),
  setCharAnim: (v) => {
    writePref('m-anim-char', v ? '1' : '0')
    set({ charAnim: v })
    notify()
  },
  setBgAnim: (v) => {
    writePref('m-anim-bg', v ? '1' : '0')
    set({ bgAnim: v })
    notify()
  },
  setPerf: (v) => {
    writePref('m-perf-mode', v)
    set({ perf: v })
    notify()
  },
}))
