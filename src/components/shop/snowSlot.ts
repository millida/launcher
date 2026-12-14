import { useSyncExternalStore } from 'react'

const slots = new Set<HTMLElement>()
const listeners = new Set<() => void>()
let snapshot: HTMLElement[] = []

function changed(): void {
  snapshot = [...slots]
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function holdSnowSlot(el: HTMLElement | null): (() => void) | void {
  if (!el) return
  slots.add(el)
  changed()
  return () => {
    slots.delete(el)
    changed()
  }
}

export function useSnowSlots(): HTMLElement[] {
  return useSyncExternalStore(subscribe, () => snapshot, () => snapshot)
}
