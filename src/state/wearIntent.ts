import { create } from 'zustand'

/**
 * «Надеть» / «Примерить» вне гардероба (владелец 24.09.2026, 19:56): вещь из
 * сундука, пропуска или магазина сразу надевается (своя) или встаёт на фигуру
 * примеркой (чужая) — гардероб открывается уже с ней. Коды — как у службы:
 * «КОД» или «КОД~расцветка».
 */
export interface WearRef {
  code: string
  variant?: string
}

/** Набор, который примеряют: гардероб покажет «Докупить набор» с этой ценой. */
export interface SetOffer {
  setId: string
  colorway: string
  title: string
  price: number
}

interface WearIntent {
  refs: WearRef[] | null
  /** Примерить всё, даже своё: на фигуре весь набор, а не только чужие вещи. */
  fit: boolean
  offer: SetOffer | null
  set: (refs: WearRef[] | null, opts?: { fit?: boolean; offer?: SetOffer }) => void
}

export const useWearIntent = create<WearIntent>((set) => ({
  refs: null,
  fit: false,
  offer: null,
  set: (refs, opts) => set({ refs, fit: !!opts?.fit, offer: opts?.offer ?? null }),
}))

/**
 * Надеть прямо там, где нажали (владелец 18.12.2026: «клик по вещи кидает в Гардероб — так нельзя»).
 * Отдельного экрана гардероба больше нет: своё надевается и сохраняется на месте, чужое — примеркой на
 * фигуре магазина. Набор надетого перезаписывается целиком (служба не знает «сними одну»), поэтому
 * сначала читаем, что надето сейчас.
 */
export function wearNow(refs: WearRef[], opts?: { fit?: boolean; offer?: SetOffer; /** Без тоста: состояние видно на карточке и в панели («Мои вещи»). */ quiet?: boolean; /** Вещь уже села на героя: второй посадки нет. */ landed?: boolean }) {
  if (!refs.length) return
  useWearIntent.getState().set(refs, opts)
  void import('../lib/wearPrefetch').then((m) => m.prefetchWear(refs)).catch(() => {})
  void wearInPlace(refs, !!opts?.fit, !!opts?.quiet, !!opts?.landed)
}

async function wearInPlace(refs: WearRef[], fit: boolean, quiet = false, landed = false) {
  const [{ catalogKnowing, loadWornCosmetics, applyCosmetics, loadCosmeticOwned }, { playerUuid }, { hoverTry }, { showToast }] = await Promise.all([
    import('../lib/gameProfile'),
    import('../lib/playerUuid'),
    import('../lib/shopTry'),
    import('./ui'),
  ])
  const first = refs[0]!
  // Всегда — на фигуру сразу (примерка), чтобы нажатие было видно мгновенно.
  hoverTry(first.variant ? first.code + '~' + first.variant : first.code)
  if (fit) return
  if (!landed) landWorn(first.code)
  try {
    const cat = await catalogKnowing(refs.map((r) => r.code))
    const owned = new Set((await loadCosmeticOwned().catch(() => ({ items: [] as string[] }))).items || [])
    const items = refs.flatMap((r) => {
      const same = (cat.items || []).filter((c) => c.id === r.code || c.baseId === r.code)
      const hit = (r.variant && same.find((c) => c.id.endsWith('~' + r.variant))) || same.find((c) => c.id === r.code) || same[0]
      return hit && (hit.access === 'FREE' || owned.has(hit.id) || owned.has(hit.baseId || '')) ? [hit] : []
    })
    if (!items.length) return
    const uuid = await playerUuid()
    const worn = uuid ? await loadWornCosmetics(uuid) : []
    const next = worn.filter((w) => !items.some((c) => c.slot === w.slot)).concat(items.map((c) => ({ id: c.baseId || c.id, slot: c.slot, variant: c.id.includes('~') ? c.id.split('~')[1] : undefined })))
    await applyCosmetics(next)
    if (!quiet) showToast('Надето', 'ok')
    window.dispatchEvent(new CustomEvent('m-worn-changed'))
  } catch {
    showToast('Не удалось надеть', 'error')
  }
}

/** Короткая посадка на героя магазина: без лучей и радости, цвет — редкость вещи. */
function landWorn(code: string) {
  void Promise.all([import('./buyMoment'), import('../lib/gameProfile'), import('../lib/rarityPalette')]).then(([m, { catalogNow }, { RARITY_PALETTE }]) => {
    const base = code.split('~')[0]
    const rarity = catalogNow()?.items.find((c) => c.id === code || c.baseId === base || c.id === base)?.rarity as keyof typeof RARITY_PALETTE | undefined
    m.landOnHero({ tone: (RARITY_PALETTE[rarity ?? 'COMMON'] ?? RARITY_PALETTE.COMMON).tone, power: 0 })
  })
}
