import { useSyncExternalStore } from 'react'
import { FRAGMENTS_CHANGED, loadWorkshop, type FragmentCard } from './rubies'

type Cards = ReadonlyMap<string, FragmentCard>

let cards: Cards = new Map()
let asked = false
let revision = 0
const subs = new Set<() => void>()

function ask() {
  const mine = ++revision
  asked = true
  void loadWorkshop()
    .then((w) => {
      if (mine !== revision) return
      cards = new Map((w.fragments || []).map((f) => [f.item.code, f]))
      subs.forEach((l) => l())
    })
    .catch(() => {
      if (mine === revision) asked = false
    })
}

if (typeof window !== 'undefined') window.addEventListener(FRAGMENTS_CHANGED, () => {
  if (subs.size) return ask()
  // Invalidate even while the wardrobe is closed, including any pending response.
  revision++
  asked = false
  cards = new Map()
})

function subscribe(fn: () => void) {
  subs.add(fn)
  if (!asked) ask()
  return () => subs.delete(fn)
}

export const useFragmentCards = (): Cards => useSyncExternalStore(subscribe, () => cards, () => cards)
