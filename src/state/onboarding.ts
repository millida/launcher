import { create } from 'zustand'
import { hydratePrefs, readPref, writePref } from '../lib/prefs'
import { startTour } from './tour'
import { hasPlayedOnce } from '../components/daily/playedOnce'
import { finishFirstSteps, openFirstSteps } from './firstSteps'
import { GRAPHICS_PRESETS_PUBLIC } from '../lib/graphicsRelease'

const DONE = 'm-onb-done'
const EVER = 'm-mil-ever'

export const ONBOARDING_STEPS = GRAPHICS_PRESETS_PUBLIC ? 7 : 6
/** Шаг «Кто тебя позвал?» — без аккаунта Millida спрашивать некого. */
export const INVITER_STEP = 1

interface OnboardingState {
  open: boolean
  step: number
  set: (patch: Partial<OnboardingState>) => void
}

export const useOnboarding = create<OnboardingState>((set) => ({
  open: false,
  step: 0,
  set: (patch) => set(patch as OnboardingState),
}))

export const millidaEver = (): boolean => readPref(EVER, '') === '1'

export function markMillidaEver() {
  if (millidaEver()) return
  writePref(EVER, '1')
}

export const onboardingDone = (): boolean => readPref(DONE, '') === '1'

/// The flag lives in the durable prefs file, which boot reads asynchronously —
/// deciding before it lands would show the first steps to someone who already took them.
/// The first run is the lobby itself (state/firstSteps); the old wizard no longer opens by itself.
export async function maybeStartOnboarding() {
  await hydratePrefs()
  if (onboardingDone() || useOnboarding.getState().open) return
  // Уже играл: мастер прошлых версий бросали на середине, метки «пройден» нет, а новичком человек давно не является.
  if (hasPlayedOnce()) return finishFirstSteps()
  openFirstSteps()
  // Поставил лаунчер по ссылке друга — зовём к другу сразу, не заставляя искать ссылку снова.
  void import('../lib/heldInvite').then((m) => m.askHeldInvite()).catch(() => {})
}

export const onboardingNext = (skipInviter = false) =>
  useOnboarding.setState((s) => {
    let next = s.step + 1
    if (skipInviter && next === INVITER_STEP) next += 1
    return { step: Math.min(ONBOARDING_STEPS - 1, next) }
  })

export const onboardingBack = (skipInviter = false) =>
  useOnboarding.setState((s) => {
    let prev = s.step - 1
    if (skipInviter && prev === INVITER_STEP) prev -= 1
    return { step: Math.max(0, prev) }
  })

/**
 * Крестик и Esc закрывают текущую подсказку, а не весь онбординг (18.12.2026: с крестика на всё окно
 * 10.12 до конца доходили 18% новых вместо 33%). Последний шаг — конец без тура, как «Не надо».
 */
export function closeOnboardingStep(skipInviter = false) {
  if (useOnboarding.getState().step >= ONBOARDING_STEPS - 1) finishOnboarding(false)
  else onboardingNext(skipInviter)
}

export function finishOnboarding(withTour: boolean) {
  writePref(DONE, '1')
  useOnboarding.setState({ open: false, step: 0 })
  if (withTour) startTour()
}
