import { create } from 'zustand'
import type { PlusTier } from '../lib/gameProfile'
import { useUi, type ScreenId } from './ui'

export type Period = 1 | 12
export type Step = 'compare' | 'term' | 'wallet'
interface PlusFlow {
  tier: PlusTier
  step: Step
  /** Срок, который выбрал человек; null — не выбирал, окно само ставит год. */
  periods: Record<PlusTier, Period | null>
  from: ScreenId
}

export const usePlusFlow = create<PlusFlow>(() => ({ tier: 'PLUS', step: 'compare', periods: { PLUS: null, DIAMOND: null }, from: 'play' }))

/** Navigation only. A price, an order and payment are never requested here. */
export function showPlus(tier: PlusTier, step: Step = 'compare') {
  const ui = useUi.getState()
  usePlusFlow.setState({ tier, step, ...(ui.screen !== 'plus' ? { from: ui.screen } : {}) })
  if (ui.screen !== 'plus') ui.setScreen('plus')
}

export const selectPeriod = (tier: PlusTier, months: Period) =>
  usePlusFlow.setState((s) => ({ periods: { ...s.periods, [tier]: months } }))

export function backFromPlus() {
  const { step, from } = usePlusFlow.getState()
  if (step !== 'compare') usePlusFlow.setState({ step: 'compare' })
  else useUi.getState().setScreen(from)
}

// Legacy links that call setScreen('plus') must never reopen a prior checkout.
useUi.subscribe((next, prev) => {
  if (prev.screen === 'plus' && next.screen !== 'plus') usePlusFlow.setState({ step: 'compare', from: 'play' })
})
