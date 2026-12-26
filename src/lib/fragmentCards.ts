import { useSyncExternalStore } from 'react'
import { FRAGMENTS_CHANGED, loadWorkshop, type FragmentCard } from './rubies'

type Cards = ReadonlyMap<string, FragmentCard>

let cards: Cards = new Map()
let asked = false
const subs = new Set<() => void>()

function ask() {
  asked = true
  void loadWorkshop()
    .then((w) => {
      cards = new Map((w.fragments || []).map((f) => [f.item.code, f]))
      subs.forEach((l) => l())
    })
    .catch(() => {
      asked = false
    })
}

if (typeof window !== 'undefined') window.addEventListener(FRAGMENTS_CHANGED, () => subs.size && ask())

function subscribe(fn: () => void) {
  subs.add(fn)
  if (!asked) ask()
  return () => subs.delete(fn)
}

export const useFragmentCards = (): Cards => useSyncExternalStore(subscribe, () => cards, () => cards)
