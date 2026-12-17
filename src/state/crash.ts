import { create } from 'zustand'
import type { CrashInfo } from '../ipc/events'
import type { CulpritVerdict } from '../lib/crashCulprit'
import { playSound } from '../lib/sound'

interface State {
  info: CrashInfo | null
  /** Что лаунчер понял про виновного мода: окно вылета говорит об этом словами. */
  verdict: CulpritVerdict | null
  show: (info: CrashInfo, verdict?: CulpritVerdict | null) => void
  close: () => void
}

export const useCrash = create<State>((set) => ({
  info: null,
  verdict: null,
  show: (info, verdict = null) => {
    playSound('crash')
    set({ info, verdict })
  },
  close: () => set({ info: null, verdict: null }),
}))
