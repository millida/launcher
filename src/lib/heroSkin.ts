import { hasMillidaAccount } from './api'
import { MAIN_HERO } from './guestHero'
import { addToWardrobe, applyWardrobeItem, loadWardrobe } from './gameProfile'
import { toPngBase64 } from './localLook'
import { getAccount } from '../state/accounts'

/**
 * Новичок без своего скина входит в игру той же героиней, что стоит в лобби: иначе в лобби одна, а на сервере Стив.
 * Это обычный скин гардероба, сменить его можно как любой другой. По лицензии играют своим — его не трогаем.
 */
export async function wearHero(): Promise<boolean> {
  if (!hasMillidaAccount() || getAccount()?.kind === 'microsoft') return false
  const { active } = await loadWardrobe()
  if (!active || active.skinUrl) return false
  const made = await addToWardrobe({ kind: 'skin', name: 'Millida', pngBase64: await toPngBase64(MAIN_HERO.skin), slim: MAIN_HERO.slim })
  await applyWardrobeItem(made.id)
  return true
}
