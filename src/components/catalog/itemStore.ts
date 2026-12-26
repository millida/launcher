import { create } from 'zustand'
import type { SiteCard, SkinTile } from './site'

/*
 * Открытая страница материала. Одна на каталог: лента под ней остаётся на
 * месте (фильтры, поиск, подгруженные страницы), «Назад» возвращает прокрутку.
 */

export type OpenItem =
  | { kind: 'card'; section: string; card: SiteCard }
  | { kind: 'skin'; skin: SkinTile }

interface ItemState {
  cur: OpenItem | null
  /** Товары под открытым: из «Похожих» провалились глубже, «Назад» возвращает по одному. */
  under: OpenItem[]
  /** Прокрутка ленты до входа — вернуть её по «Назад». */
  scroll: number
  open: (it: OpenItem) => void
  close: () => void
}

/** Ближайший предок, который листается (`.content` у экранов лаунчера). */
export function scroller(el: Element | null): HTMLElement | null {
  for (let n = el; n; n = n.parentElement) {
    const s = getComputedStyle(n)
    if (/(auto|scroll)/.test(s.overflowY) && n.scrollHeight > n.clientHeight) return n as HTMLElement
  }
  return (document.scrollingElement as HTMLElement) || null
}


export const useItem = create<ItemState>((set, get) => ({
  cur: null,
  under: [],
  scroll: 0,
  open: (it) => {
    // Карточка открывается окном поверх ленты: лента остаётся на своём месте, прокрутку не трогаем.
    const { cur, under } = get()
    set({ cur: it, under: cur ? [...under, cur] : [], scroll: 0 })
  },
  close: () => {
    const { cur, under } = get()
    if (!cur) return
    set({ cur: under[under.length - 1] ?? null, under: under.slice(0, -1) })
  },
}))

export const openItem = (it: OpenItem) => useItem.getState().open(it)

/**
 * A page asked for from another screen. The catalog drops the open page while it applies an entry, so the page
 * waits here until the section it belongs to is on screen.
 */
let entry: Extract<OpenItem, { kind: 'card' }> | null = null
export const setEntryItem = (it: Extract<OpenItem, { kind: 'card' }>) => {
  entry = it
}
export function takeEntryItem(section: string): Extract<OpenItem, { kind: 'card' }> | null {
  const it = entry?.section === section ? entry : null
  if (it) entry = null
  return it
}
export const closeItem = () => useItem.getState().close()
/** Закрыть страницу материала без возврата прокрутки — при переходе на другую вкладку. */
export const dropItem = () => useItem.setState({ cur: null, under: [] })
