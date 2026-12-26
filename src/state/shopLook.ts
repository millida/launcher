import { create } from 'zustand'
import type { ItemRef } from '../lib/rubies'

/**
 * Примерочная магазина: что стоит на фигуре справа по слотам (шапка, крылья, плащ, за спиной, питомец, аура).
 * Нажатие на вещь ставит её в слот (замена прежней), вкладка под фигурой снимает.
 * Оплаты здесь нет: «Забрать образ» зовёт покупку, которую регистрирует ShopKit.
 */
export type LookSlot = 'cape' | 'wings' | 'back' | 'hat' | 'pet' | 'aura' | 'top' | 'pants' | 'shoes' | 'arms' | 'body'
export interface Tried {
  slot: LookSlot
  item: ItemRef
  price: number
  /** Прежняя цена, пока идёт скидка магазина. */
  was?: number
  /** Скидка у самой вещи (предложение дня), а не у магазина: со скидкой магазина она не кончается. */
  offer?: boolean
  owned: boolean
  /** Аура — эффект, а не модель: рисуется холстом вокруг игрока. */
  fx?: { kind: string; style: string }
}

export const LOOK_SLOTS: LookSlot[] = ['hat', 'wings', 'cape', 'back', 'pet', 'aura']
/** Одежда: отдельные вкладки появляются, только когда слот занят. */
export const CLOTHES_SLOTS: LookSlot[] = ['body', 'top', 'pants', 'shoes', 'arms']

/** Место вещи на теле → слот примерочной: шапка, лицо, уши и голова делят один слот (две шапки сразу не носят). */
const SLOT_OF: Record<string, LookSlot> = { CAPE: 'cape', WINGS: 'wings', BACK: 'back', HAT: 'hat', HEAD: 'hat', FACE: 'hat', EARS: 'hat', PET: 'pet', EFFECT: 'aura', AURA: 'aura', FULL_BODY: 'body', TOP: 'top', ACCESSORY: 'top', PANTS: 'pants', SKIRT: 'pants', WAIST: 'pants', SHOES: 'shoes', FEET: 'shoes', ARMS: 'arms', HAND: 'arms', SHOULDERS: 'arms', SHOULDER: 'arms' }
/** Плащи и мантии в каталоге лежат и в слоте CAPE, и в BACK («Мантия Нептуна»): по названию они всё равно плащ. */
const CLOAK = /плащ|мантия|накидк|cloak|cape|mantle/i
export const lookSlotOf = (slot: string, name = ''): LookSlot | null => {
  const k = SLOT_OF[String(slot).toUpperCase()] ?? null
  return k === 'back' && CLOAK.test(name) ? 'cape' : k
}

export const useShopLook = create<{
  tried: Partial<Record<LookSlot, Tried>>
  put: (t: Tried) => void
  drop: (slot: LookSlot) => void
  dropCodes: (codes: string[]) => void
}>((set) => ({
  tried: {},
  // Последняя примеренная — всегда в конце: по её редкости красится сцена.
  put: (t) =>
    set((s) => {
      const { [t.slot]: _was, ...rest } = s.tried
      return { tried: { ...rest, [t.slot]: t } }
    }),
  drop: (slot) =>
    set((s) => {
      const { [slot]: _gone, ...rest } = s.tried
      return { tried: rest }
    }),
  dropCodes: (codes) =>
    set((s) => ({ tried: Object.fromEntries(Object.entries(s.tried).filter(([, t]) => !codes.includes(t!.item.code))) })),
}))

/** Что придётся купить: примеренное и ещё не своё (аура покупается отдельно, в «Эффектах»). */
export const toBuy = (tried: Partial<Record<LookSlot, Tried>>): Tried[] =>
  [...LOOK_SLOTS, ...CLOTHES_SLOTS].map((k) => tried[k]).filter((t): t is Tried => !!t && !t.fx && !t.owned && t.price > 0)

/** Сумма примеренного и она же без скидок. Скидка магазина кончилась, пока вещь стоит на фигуре, — прежняя цена; у предложения дня скидка своя. */
export function lookTotal(bill: readonly Pick<Tried, 'price' | 'was' | 'offer'>[], sale: boolean): { total: number; was: number } {
  let total = 0
  let was = 0
  for (const x of bill) {
    const cut = x.was !== undefined && (sale || !!x.offer)
    total += cut ? x.price : (x.was ?? x.price)
    was += x.was ?? x.price
  }
  return { total, was }
}

/** Покупку образа регистрирует ShopKit (общий путь: цена службы, пополнение, окно подтверждения). */
let buyer: ((list: Tried[]) => void) | null = null
export const setLookBuyer = (fn: ((list: Tried[]) => void) | null) => void (buyer = fn)
export const buyLook = (list: Tried[]) => buyer?.(list)
