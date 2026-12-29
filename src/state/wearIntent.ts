import { wearSlot } from '../lib/wearSlots'
import { create } from 'zustand'
import { t } from '../i18n'
import { apiErrorText } from '../lib/apiError'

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
/** Чем кончилось: надето или почему нет — словами для игрока. */
export type WearAnswer = { ok: true } | { ok: false; why: string }

export function replaceWorn<T extends { slot: string }>(worn: readonly T[], incoming: readonly T[]): T[] {
  const next = [...worn]
  for (const item of incoming) {
    const slot = wearSlot(item.slot)
    for (let i = next.length - 1; i >= 0; i--) {
      if (wearSlot(next[i]!.slot) === slot) next.splice(i, 1)
    }
    next.push(item)
  }
  return next
}

export function wearNow(refs: WearRef[], opts?: { /** Экран скажет сам: ни «Надето», ни ошибки в углу. */ said?: boolean;  fit?: boolean; offer?: SetOffer; /** Без тоста: состояние видно на карточке и в панели («Мои вещи»). */ quiet?: boolean; /** Вещь уже села на героя: второй посадки нет. */ landed?: boolean }): Promise<WearAnswer> {
  if (!refs.length) return Promise.resolve({ ok: true })
  useWearIntent.getState().set(refs, opts)
  void import('../lib/wearPrefetch').then((m) => m.prefetchWear(refs)).catch(() => {})
  return wearInPlace(refs, !!opts?.fit, !!opts?.quiet, !!opts?.landed, !!opts?.said)
}

/**
 * Какая расцветка надевается: названная, иначе своя. Вещь без названного цвета раньше бралась первой из каталога, и если куплена
 * другая — кнопка молчала. `owned` = null: список не приехал, верим нажатию.
 */
export function pickOwned<T extends { id: string; baseId?: string; access?: string }>(r: WearRef, all: readonly T[], owned: ReadonlySet<string> | null): T | null {
  const same = all.filter((c) => c.id === r.code || c.baseId === r.code)
  const mine = (c: T) => !owned || c.access === 'FREE' || owned.has(c.id) || owned.has(c.baseId || '')
  const named = r.variant ? same.find((c) => c.id.endsWith('~' + r.variant)) : same.find((c) => c.id === r.code)
  if (named && mine(named)) return named
  // Назвали цвет, которого нет, — чужой не надеваем.
  return r.variant && named ? null : (same.find(mine) ?? null)
}

async function wearInPlace(refs: WearRef[], fit: boolean, quiet = false, landed = false, said = false): Promise<WearAnswer> {
  const [{ catalogKnowing, loadWornCosmetics, loadCosmeticOwned }, { applyCosmetics }, { playerUuid }, { hoverTry }, { showToast }] = await Promise.all([
    import('../lib/gameProfile'),
    import('../lib/applyCosmetics'),
    import('../lib/playerUuid'),
    import('../lib/shopTry'),
    import('./ui'),
  ])
  const first = refs[0]!
  // Всегда — на фигуру сразу (примерка), чтобы нажатие было видно мгновенно.
  hoverTry(first.variant ? first.code + '~' + first.variant : first.code)
  if (fit) return { ok: true }
  if (!landed) landWorn(first.code)
  try {
    const cat = await catalogKnowing(refs.map((r) => r.code))
    // Список своих вещей не приехал — не повод молчать: надеть просим всё равно, лишнее отклонит служба.
    const owned = await loadCosmeticOwned().then((o) => new Set(o.items || []), () => null)
    const items = refs.flatMap((r) => pickOwned(r, cat.items || [], owned) ?? [])
    // Нажатие без ответа читалось как сломанная кнопка («Грозовой шлем», 25.12.2026).
    if (!items.length) {
      if (!said) showToast('Не удалось надеть', 'error')
      return { ok: false, why: t('Вещь ещё не появилась в твоих. Попробуй через минуту') }
    }
    const uuid = await playerUuid()
    if (!uuid) throw new Error(t('Не удалось надеть'))
    const worn = await loadWornCosmetics(uuid)
    const next = replaceWorn(worn, items.map((c) => ({ id: c.baseId || c.id, slot: c.slot, variant: c.id.includes('~') ? c.id.split('~')[1] : undefined })))
    await applyCosmetics(next)
    if (!quiet && !said) showToast('Надето', 'ok')
    window.dispatchEvent(new CustomEvent('m-worn-changed'))
    return { ok: true }
  } catch (e) {
    if (!said) showToast('Не удалось надеть', 'error')
    return { ok: false, why: apiErrorText(e, t('Не удалось надеть')) }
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
