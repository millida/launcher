import { create } from 'zustand'
import type { FragmentCard } from '../../lib/rubies'
import { chestOf, type ChestOnlyLike } from './chestOnly'

export const ALMOST_SHARE = 0.8
export const ALMOST_MAX = 4
export const RETURN_TTL_MS = 30 * 60_000

export type AlmostWay = { kind: 'buy'; price: number } | { kind: 'chest'; chest: string } | { kind: 'season' }

export interface AlmostCard {
  card: FragmentCard
  missing: number
  way: AlmostWay
}

export type CatalogHint = ChestOnlyLike & { calendar?: unknown }

export const missingOf = (f: { have: number; need: number }): number => Math.max(0, f.need - f.have)

export function isAlmost(f: { have: number; need: number }): boolean {
  const missing = missingOf(f)
  return f.have > 0 && missing > 0 && (missing === 1 || f.have / f.need >= ALMOST_SHARE)
}

export function wayOf(card: FragmentCard, hint?: CatalogHint): AlmostWay | null {
  if (card.buyable === false || hint?.calendar) return { kind: 'season' }
  const own: ChestOnlyLike = card.item
  const chest = chestOf({
    rarity: hint?.rarity ?? own.rarity,
    caseOnly: hint?.caseOnly ?? own.caseOnly,
    caseCode: hint?.caseCode ?? own.caseCode,
    channel: hint?.channel ?? own.channel,
    access: hint?.access ?? own.access,
  })
  if (chest !== null) return { kind: 'chest', chest }
  if (card.topUp && card.topUp > 0) return { kind: 'buy', price: card.topUp }
  return null
}

export function almostDone(list: readonly FragmentCard[], hintOf: (code: string) => CatalogHint | undefined = () => undefined, max = ALMOST_MAX): AlmostCard[] {
  return list
    .filter(isAlmost)
    .flatMap((card) => {
      const way = wayOf(card, hintOf(card.item.code))
      return way ? [{ card, missing: missingOf(card), way }] : []
    })
    .sort((a, b) => b.card.have / b.card.need - a.card.have / a.card.need || a.missing - b.missing || (a.card.item.code < b.card.item.code ? -1 : 1))
    .slice(0, max)
}

export interface TopUpReturn {
  code: string
  name: string
  price: number
  from: 'shop' | 'wardrobe'
  at: number
}

export const useTopUpReturn = create<{ ret: TopUpReturn | null }>(() => ({ ret: null }))

export const rememberTopUpReturn = (ret: Omit<TopUpReturn, 'at'>, now = Date.now()) => useTopUpReturn.setState({ ret: { ...ret, at: now } })

export function takeTopUpReturn(balance: number, now = Date.now()): TopUpReturn | null {
  const { ret } = useTopUpReturn.getState()
  if (!ret) return null
  if (now - ret.at > RETURN_TTL_MS) {
    useTopUpReturn.setState({ ret: null })
    return null
  }
  if (balance < ret.price) return null
  useTopUpReturn.setState({ ret: null })
  return ret
}
