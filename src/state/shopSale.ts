import { useEffect } from 'react'
import { create } from 'zustand'
import { shiftOn } from '../lib/eventClock'
import { festiveNow, noteServerTime, serviceTimeStale } from '../lib/festive'
import { loadCosmeticCatalog } from '../lib/gameProfile'
import { liveInterval } from '../lib/liveInterval'
import { loadRules } from '../lib/rubies'
import { saleNow, saleOver, setSaleClock, type ShopSale } from '../lib/shopSale'

const KNOWN_KEY = 'm-sale-known'
/** Распродажа с прошлого запуска: баннер стоит с первой картинки, а не сдвигает ленту, когда приедет каталог. Цены — всегда из каталога. */
function known(): ShopSale | null {
  try {
    const s = JSON.parse(localStorage.getItem(KNOWN_KEY) || 'null') as ShopSale | null
    return s && s.pct > 0 && s.pct < 100 && !saleOver(s, Date.now()) ? { pct: s.pct, endsAt: s.endsAt } : null
  } catch {
    return null
  }
}
function remember(sale: ShopSale | null) {
  try {
    if (sale) localStorage.setItem(KNOWN_KEY, JSON.stringify(sale))
    else localStorage.removeItem(KNOWN_KEY)
  } catch {
    // без хранилища баннер просто встанет со второго открытия магазина
  }
}

/** Скидка магазина, которая идёт сейчас (lib/shopSale). Меняется дважды: каталог её принёс и час её конца. */
const useStore = create<{ sale: ShopSale | null }>(() => ({ sale: known() }))

let end: ReturnType<typeof setTimeout> | undefined
let guard: (() => void) | undefined
let askAt = 0

/** Часы ПК могут врать, а после сна отстаёт и ход процесса: время спрашиваем у службы. */
function syncClock() {
  if (shiftOn() || !serviceTimeStale() || Date.now() < askAt) return
  askAt = Date.now() + 30_000
  void loadRules().then((r) => noteServerTime(r.now) && watch(useStore.getState().sale), () => {})
}

function watch(sale: ShopSale | null) {
  clearTimeout(end)
  const now = saleOver(sale, saleNow()) ? null : sale
  if (useStore.getState().sale?.endsAt !== now?.endsAt || useStore.getState().sale?.pct !== now?.pct) useStore.setState({ sale: now })
  remember(now)
  if (!now) {
    guard?.()
    guard = undefined
    return
  }
  // Дольше суток не ждём: часы службы за это время уточняются.
  end = setTimeout(watch, Math.min(Date.parse(now.endsAt) - saleNow() + 20, 86_400_000), now)
  guard ??= liveInterval(() => {
    syncClock()
    if (saleOver(useStore.getState().sale, saleNow())) watch(useStore.getState().sale)
  }, 5_000)
}

/**
 * Скидка для экрана магазина. Кончилась — значение становится null: списки, у которых оно в зависимостях, перечитывают
 * каталог уже с прежними ценами.
 */
export function useShopSale(): ShopSale | null {
  useEffect(() => {
    setSaleClock(festiveNow)
    let alive = true
    void loadCosmeticCatalog().then((c) => {
      if (!alive) return
      watch(c.sale ?? null)
      if (c.sale) syncClock()
    }, () => {})
    return () => {
      alive = false
    }
  }, [])
  return useStore((s) => s.sale)
}
