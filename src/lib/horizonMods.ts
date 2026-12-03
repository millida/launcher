import { create } from 'zustand'
import catalog from '../data/horizon-mods.json'
import { horizonModInstall, horizonModRemove, horizonModsState } from '../ipc/commands'
import type { HorizonModsState } from '../ipc/commands'
import { hasTauri } from '../ipc/tauri'
import { HORIZON_VERSION } from './horizon'
import { track } from './telemetry'

/** The mods of Horizon's catalogue: our ports and what Horizon's own registry lists once it is reachable. */
export interface HorizonModEntry {
  id: string
  name: string
  summary: string
  author: string
  license?: string
  source: string
  status: 'ready' | 'soon'
  version?: string
  api?: string
  game?: string
  files?: { role: 'content' | 'native' }[]
}

export const HORIZON_MODS = catalog.mods as HorizonModEntry[]
/** The content-mod API line the pinned Horizon reads; the core checks the same line. */
export const HORIZON_MOD_API = catalog.api

export const modFits = (m: HorizonModEntry) => m.status === 'ready' && m.game === HORIZON_VERSION && m.api === HORIZON_MOD_API
/** The mod's code half (.hnmod) needs a game the launcher builds: a prebuilt Horizon runs only the content. */
export const contentOnly = (m: HorizonModEntry) => !!m.files?.some((f) => f.role === 'native')

type Installed = Record<string, { version: string; enabled: boolean }>

interface HzModsStore {
  byBuild: Record<string, Installed>
  busy: string | null
  load: (profile: string) => Promise<void>
  install: (profile: string, id: string) => Promise<void>
  remove: (profile: string, id: string) => Promise<void>
}

const fold = (s: HorizonModsState): Installed => Object.fromEntries(s.installed.map((m) => [m.id, { version: m.version, enabled: m.enabled }]))

export const useHorizonMods = create<HzModsStore>((set, get) => {
  const put = (profile: string, v: Installed) => set((s) => ({ byBuild: { ...s.byBuild, [profile]: v } }))
  const run = async (id: string, work: () => Promise<void>) => {
    set({ busy: id })
    try {
      await work()
    } finally {
      set({ busy: null })
    }
  }
  return {
    byBuild: {},
    busy: null,
    load: async (profile) => {
      if (!hasTauri()) return
      put(profile, fold(await horizonModsState(profile)))
    },
    install: (profile, id) =>
      run(id, async () => {
        const m = HORIZON_MODS.find((x) => x.id === id)
        if (hasTauri()) put(profile, fold(await horizonModInstall(profile, id)))
        else put(profile, { ...(get().byBuild[profile] || {}), [id]: { version: m?.version || '', enabled: true } })
        track('content_install', { kind: 'horizon_mod', id })
      }),
    remove: (profile, id) =>
      run(id, async () => {
        if (hasTauri()) put(profile, fold(await horizonModRemove(profile, id)))
        else {
          const next = { ...(get().byBuild[profile] || {}) }
          delete next[id]
          put(profile, next)
        }
        track('ui_click', { id: 'horizon_mod_remove', mod: id })
      }),
  }
})
