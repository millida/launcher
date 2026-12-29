import { applyCosmetics } from './applyCosmetics'
import { loadWornCosmetics } from './gameProfile'
import { playerUuid } from './playerUuid'
import { showToast } from '../state/ui'

/**
 * Снять вещь или весь набор («Мои вещи»: клик по надетой). Служба не знает «сними одну» — перезаписываем набор надетого
 * без этой вещи, как wearNow перезаписывает его с новой.
 */
export async function takeOff(...bases: string[]): Promise<boolean> {
  return (await takeOffBack(...bases)) !== null
}

/** То же, но с дорогой назад: ответ надевает всё, как было. null — не снялось, и об этом уже сказано. */
export async function takeOffBack(...bases: string[]): Promise<(() => Promise<void>) | null> {
  try {
    const uuid = await playerUuid()
    const worn = uuid ? await loadWornCosmetics(uuid) : []
    await applyCosmetics(worn.filter((w) => !bases.includes(w.id) && !bases.includes(w.id.split('~')[0]!)))
    window.dispatchEvent(new CustomEvent('m-worn-changed'))
    return async () => {
      await applyCosmetics(worn)
      window.dispatchEvent(new CustomEvent('m-worn-changed'))
    }
  } catch {
    showToast('Не удалось снять', 'error')
    return null
  }
}
