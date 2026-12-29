import { loadCosmeticCatalog } from './gameProfile'
import { cosmeticModel, warmModel } from './characterStage'
import { maskUrl } from './cosmeticCover'
import { picture, wornItem } from './wearReady'
import type { WearRef } from '../state/wearIntent'

/**
 * «Надеть» из магазина, сундука или пропуска (04.11.2026: «надевание набора очень долгое»):
 * модели и картинки вещей начинают качаться в момент нажатия, а не когда гардероб открылся,
 * дождался каталога, прав и надетого и только потом стал одевать фигуру. Гардероб берёт их из
 * того же кэша моделей (lib/characterStage) и картинок (lib/wearReady).
 */
export function prefetchWear(refs: WearRef[]): void {
  void loadCosmeticCatalog()
    .then((cat) => {
      for (const r of refs) void fetchWear(cat.items || [], r.variant ? r.code + '~' + r.variant : r.code, cosmeticModel)
    })
    .catch(() => {})
}

/** Вещи карточек на экране заранее: модели — в пределах суточного запаса. Разрешится, когда пачка встала в память. */
export async function warmWear(codes: string[]): Promise<void> {
  const cat = await loadCosmeticCatalog()
  await Promise.all(codes.map((code) => fetchWear(cat.items || [], code, warmModel)))
}

async function fetchWear(items: Parameters<typeof wornItem>[0], code: string, model: (id: string) => Promise<unknown>): Promise<void> {
  const worn = wornItem(items, code)
  if (!worn) return
  // Маски скина под одеждой нужны вместе с вещью; под какие руки скин — здесь неизвестно, поэтому обе.
  const urls = new Set([worn.texture, worn.glow, maskUrl(worn.item, true), maskUrl(worn.item, false)])
  await Promise.all([model(worn.item.model as string), ...[...urls].map((url) => (url ? picture(url).catch(() => null) : null))])
}
