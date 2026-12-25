import { create } from 'zustand'

/**
 * Выбранная в «Предметах» вещь: имя, цена и кнопки показывает фигура справа (ShopFigure).
 * Кнопки замыкают прежние пути магазина (acts.onBuy, wearNow), оплата здесь не живёт.
 */
export interface ShopPick {
  id: string
  name: string
  rarity: string
  price: number
  owned: boolean
  worn: boolean
  busy: boolean
  onBuy?: () => void
  /** Вещь только из ящиков: вместо «Купить» — «Открыть сундук» (shop/chestOnly). */
  onChest?: () => void
  onWear?: () => void
}

/** `release` — снять выбор в сетке вещей: вещь выбрали на верхней полке. */
export const useShopPick = create<{ pick: ShopPick | null; set: (p: ShopPick | null) => void; release?: () => void }>((set) => ({
  pick: null,
  set: (pick) => set({ pick }),
}))
