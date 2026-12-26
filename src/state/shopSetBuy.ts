import { create } from 'zustand'
import type { ReactNode } from 'react'

/** Блок покупки выбранного набора: рисует фигура справа (ShopFigure) под персонажем. */
export const useShopSetBuy = create<{ node: ReactNode | null; set: (n: ReactNode | null) => void }>((set) => ({
  node: null,
  set: (node) => set({ node }),
}))
