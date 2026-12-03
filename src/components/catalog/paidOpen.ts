import { create } from 'zustand'

/**
 * Открыто ли окно покупки. Живёт отдельно от paidStore (~11 КБ): стартовому хосту окна хватает этого флага,
 * а сам стор приходит чанком вместе с каталогом и обновляет флаг (paidStore.ts).
 */
export const usePaidOpen = create<{ open: boolean }>(() => ({ open: false }))
