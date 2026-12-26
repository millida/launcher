import { create } from 'zustand'
import type { PlusTier } from '../lib/gameProfile'
import { usePlusAsk } from './plusAsk'
import { useUi, type ScreenId } from './ui'

export type Period = 1 | 12
/** `compare` — страница тарифов; `term` и `wallet` — окно срока поверх того экрана, где человек нажал «Купить». */
export type Step = 'compare' | 'term' | 'wallet'
interface PlusFlow {
  tier: PlusTier
  /** Срок, который выбрал человек; null — не выбирал, окно само ставит год. */
  periods: Record<PlusTier, Period | null>
  from: ScreenId
}

export const usePlusFlow = create<PlusFlow>(() => ({ tier: 'PLUS', periods: { PLUS: null, DIAMOND: null }, from: 'play' }))

/**
 * Navigation only. A price, an order and payment are never requested here.
 * «Купить» страницу не открывает (владелец 25.12.2026: «сразу на длинную страницу перекидывает»): срок выбирают в окне.
 */
export function showPlus(tier: PlusTier, step: Step = 'compare') {
  if (step !== 'compare') return usePlusAsk.setState({ ask: { tier, wallet: step === 'wallet' } })
  const ui = useUi.getState()
  usePlusFlow.setState({ tier, ...(ui.screen !== 'plus' ? { from: ui.screen } : {}) })
  if (ui.screen !== 'plus') ui.setScreen('plus')
}

export const selectPeriod = (tier: PlusTier, months: Period) =>
  usePlusFlow.setState((s) => ({ periods: { ...s.periods, [tier]: months } }))

export const backFromPlus = () => useUi.getState().setScreen(usePlusFlow.getState().from)

useUi.subscribe((next, prev) => {
  if (prev.screen === 'plus' && next.screen !== 'plus') usePlusFlow.setState({ from: 'play' })
})
