import { create } from 'zustand'
import type { Reachability } from './offlineEntryRules'

interface OfflineEntryState {
  verdict: Reachability | null
  at: number
  checking: boolean
  offlineSession: boolean
}

export const useOfflineEntryState = create<OfflineEntryState>(() => ({ verdict: null, at: 0, checking: false, offlineSession: false }))
