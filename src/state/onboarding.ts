import { hydratePrefs, readPref, writePref } from '../lib/prefs'
import { hasPlayedOnce } from '../components/daily/playedOnce'
import { openFirstStart, passFirstStart } from './firstStart'

const DONE = 'm-onb-done'
const EVER = 'm-mil-ever'

export const millidaEver = (): boolean => readPref(EVER, '') === '1'

export function markMillidaEver() {
  if (millidaEver()) return
  writePref(EVER, '1')
}

export const onboardingDone = (): boolean => readPref(DONE, '') === '1'

/// The flag lives in the durable prefs file, which boot reads asynchronously —
/// deciding before it lands would show the first start to someone who already took it.
export async function maybeStartOnboarding() {
  await hydratePrefs()
  if (onboardingDone()) return
  // Уже играл: мастер прошлых версий бросали на середине, метки «пройден» нет, а новичком человек давно не является.
  if (hasPlayedOnce()) return passFirstStart()
  void openFirstStart()
  // Поставил лаунчер по ссылке друга — зовём к другу сразу, не заставляя искать ссылку снова.
  void import('../lib/heldInvite').then((m) => m.askHeldInvite()).catch(() => {})
}
