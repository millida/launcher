import { showPlus } from '../../state/plusFlow'
import type { PlusTier } from '../../lib/gameProfile'

/** A tier is already selected. Never start a checkout just because a screen opened. */
export function openPlusTermPick(tier: PlusTier) {
  showPlus(tier, 'term')
}
