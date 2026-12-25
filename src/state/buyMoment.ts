import { create } from 'zustand'
import type { ItemRef } from '../lib/rubies'

/**
 * Момент покупки (владелец 23.12.2026: «когда я покупаю, докупаю предмет, должна быть прикольная анимация»):
 * карточка вспыхивает, вещь летит из неё к герою и садится на него. Рисует components/shop/BuyMoment, здесь только вызов.
 */
export interface BuyMoment {
  id: number
  items: ItemRef[]
  /** Карточка, из которой вылетают вещи набора; у одной вещи находится по её коду. */
  from?: string
  /** «Докупить»: сначала полоса добегает до конца и фрагменты слетаются в вещь. */
  collect?: boolean
  /** Предложение после события («Ещё к этому»). */
  more?: Promise<{ label: string; run: () => void } | null>
}

export const useBuyMoment = create<{ now: BuyMoment | null }>(() => ({ now: null }))

/** Герой магазина виден: событию есть где сыграть. */
export function heroStage(): HTMLElement | null {
  const el = document.querySelector<HTMLElement>('#s-rubies.on .v8-shop-fig')
  const r = el?.getBoundingClientRect()
  return el && r && r.width > 80 && r.height > 80 && r.bottom > 80 && r.top < window.innerHeight - 80 ? el : null
}

let seq = 0
/** false — героя на экране нет: результат показывает прежнее окно. */
export function playBuyMoment(m: Omit<BuyMoment, 'id'>): boolean {
  if (!m.items.length || !heroStage()) return false
  useBuyMoment.setState({ now: { ...m, id: ++seq } })
  return true
}

// DEV: сыграть событие без покупки из консоли и скрипта снимков.
if (import.meta.env.DEV && typeof window !== 'undefined') (window as unknown as { __buyMoment: typeof playBuyMoment }).__buyMoment = playBuyMoment

/** Вещь села на героя: кубики её цвета, на сильном ударе он радуется. */
export interface Landing {
  tone: string
  /** 0 — надел своё, 1 — купил, 2 — эпическая и выше. */
  power: 0 | 1 | 2
}
const heroes = new Set<(l: Landing) => void>()
export function onLanding(fn: (l: Landing) => void): () => void {
  heroes.add(fn)
  return () => void heroes.delete(fn)
}
export const landOnHero = (l: Landing): void => heroes.forEach((fn) => fn(l))
