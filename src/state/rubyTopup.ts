import { create } from 'zustand'
import { hasMillidaAccount } from '../lib/api'
import { loadBalance } from '../lib/rubies'

/** Окно пополнения рубинов поверх любого экрана (открывает плашка рубинов и любой «Пополнить»). */
export const useRubyTopup = create<{ open: boolean }>(() => ({ open: false }))
export const openRubyTopup = () => useRubyTopup.setState({ open: true })
export const closeRubyTopup = () => useRubyTopup.setState({ open: false })

/** Баланс рубинов для верхней полосы; магазин обновляет его при каждой покупке. */
export const useRubyBalance = create<{ rubies: number | null }>(() => ({ rubies: null }))
export const setRubyBalance = (rubies: number) => useRubyBalance.setState({ rubies })
export async function refreshRubyBalance(): Promise<void> {
  if (!hasMillidaAccount()) return useRubyBalance.setState({ rubies: null })
  try {
    useRubyBalance.setState({ rubies: (await loadBalance()).balance })
  } catch {
    /* остаётся прежнее число */
  }
}
