import { create } from 'zustand'
import type { PlusTier } from '../lib/gameProfile'

/** Окно «на год или на месяц» поверх экрана (components/plus/TermWindow). `wallet` — продление с баланса. Лёгкий модуль: его читает оболочка. */
export const usePlusAsk = create<{ ask: { tier: PlusTier; wallet: boolean } | null }>(() => ({ ask: null }))
export const closePlusAsk = (): void => usePlusAsk.setState({ ask: null })
