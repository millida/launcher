import { create } from 'zustand'

/*
 * Поиск в каталоге — один вход, лупа (владелец 15.12.2026: «на поиске — только лупа, а то дублируется»).
 * Открытый раздел каталога регистрирует здесь, куда положить запрос; слой поиска лаунчера (HubOmni, лупа,
 * «/», Ctrl K) по Enter кладёт запрос в этот раздел, а не открывает «Сборки».
 */
export interface CatalogSearchTarget {
  /** Что ищем: «моды», «скины» — подпись строки «Искать в разделе». */
  label: string
  commit: (q: string) => void
}

export const useCatalogSearch = create<{ target: CatalogSearchTarget | null }>(() => ({ target: null }))

export const catalogSearchTarget = (): CatalogSearchTarget | null => useCatalogSearch.getState().target

/** Открыть слой поиска лаунчера с запросом (плашка запроса в разделе). Событие то же, что у лупы. */
export const openSearchWith = (q: string): void => {
  window.dispatchEvent(new CustomEvent('m-search-open', { detail: { q } }))
}
