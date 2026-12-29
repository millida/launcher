import { create } from 'zustand'

/** How many items the player wears, as the lobby figure last read it from the service; `null` — not known yet. */
export const useWornCount = create<{ count: number | null }>(() => ({ count: null }))
