import { create } from 'zustand'

/** Три кнопки «Гардероба»: «Магазин» (сетка всех вещей, ящики, наборы, PLUS), «Мои вещи» (косметика) и «Скины» (сохранённые и каталог). */
export type ItemSort = 'rec' | 'pop' | 'new' | 'rar' | 'asc' | 'desc'
export type ShopTab = 'shop' | 'skins' | 'mine'

interface ShopTabState {
  tab: ShopTab
  /** Раздел ленты под полосой (id якоря): его кнопка горит, полоса сама подъезжает к ней. */
  at: string
  /** Коллекция, за которой пришли с баннера лобби: стоит первой, пока магазин не закрыли. */
  coll: string
  /** Поиск по названию: разделы вещей показывают только найденное. */
  q: string
  /** Порядок ленты вещей (одна строка с фильтрами). */
  sort: ItemSort
  setSort: (s: ItemSort) => void
  /** Сколько своих вещей в каждой категории: рисует липкую навигацию «Моих вещей». */
  counts: Record<string, number>
  setTab: (t: ShopTab) => void
  setAt: (id: string) => void
  setQ: (q: string) => void
  setCounts: (c: Record<string, number>) => void
}

export const useShopTab = create<ShopTabState>((set) => ({
  tab: 'shop',
  at: '',
  coll: '',
  q: '',
  sort: 'rec',
  setSort: (sort) => set({ sort }),
  counts: {},
  setTab: (tab) => set({ tab }),
  setAt: (at) => set({ at }),
  setQ: (q) => set({ q }),
  setCounts: (counts) => set({ counts }),
}))

/** Какая кнопка «Гардероба» хранит якорь: старые ссылки и open= ведут в нужное место. */
export const tabOfAnchor = (id: string): ShopTab => (id.startsWith('shop-skin') ? 'skins' : id === 'shop-items-mine' || id === 'shop-wardrobe' ? 'mine' : 'shop')
export const isMineAnchor = (id: string): boolean => tabOfAnchor(id) !== 'shop'
