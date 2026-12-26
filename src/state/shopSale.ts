import { useEffect } from 'react'
import { create } from 'zustand'
import { festiveNow } from '../lib/festive'
import { loadCosmeticCatalog } from '../lib/gameProfile'
import { saleNow, saleOver, setSaleClock, type ShopSale } from '../lib/shopSale'

/** Скидка магазина, которая идёт сейчас (lib/shopSale). Меняется дважды: каталог её принёс и час её конца. */
const useStore = create<{ sale: ShopSale | null }>(() => ({ sale: null }))

let end: ReturnType<typeof setTimeout> | undefined

function watch(sale: ShopSale | null) {
  clearTimeout(end)
  const now = saleOver(sale, saleNow()) ? null : sale
  if (useStore.getState().sale?.endsAt !== now?.endsAt) useStore.setState({ sale: now })
  // Дольше суток не ждём: часы службы за это время уточняются, а окно, простоявшее во сне, проверит само.
  if (now) end = setTimeout(watch, Math.min(Date.parse(now.endsAt) - saleNow() + 500, 86_400_000), now)
}

/**
 * Скидка для экрана магазина. Кончилась — значение становится null: списки, у которых оно в зависимостях, перечитывают
 * каталог уже с прежними ценами.
 */
export function useShopSale(): ShopSale | null {
  useEffect(() => {
    setSaleClock(festiveNow)
    let alive = true
    void loadCosmeticCatalog().then((c) => alive && watch(c.sale ?? null), () => {})
    return () => {
      alive = false
    }
  }, [])
  return useStore((s) => s.sale)
}
