import { create } from 'zustand'

/**
 * Вещи «только из сундуков» (владелец 20.12.2026): Реликвия и 1–2 топовые вещи каждого платного ящика
 * не продаются. Вместо цены и «Купить» — «Открыть сундук» с иконкой сундука: ведёт в окно ящика,
 * как если бы игрок сам зашёл в «Ящики» и нажал на карточку.
 *
 * Служба (millida-services PR #511) отдаёт у такой вещи `caseOnly: true` и `caseCode` ящика.
 * Пока не отдаёт — опора на редкость: Реликвия магазина (channel SHOP, access PURCHASE) выпадает только
 * из «Мифического». Событийные, за часы и подписочные реликвии (EVENT/HOURS/SUB…) запасной вариант не трогает.
 */

/** Код «Мифического» ящика в списке ящиков службы (/rubies/cases, CaseView.id). */
export const MYTHIC_CASE = 'mythic'

export interface ChestOnlyLike {
  rarity?: string | null
  caseOnly?: boolean | null
  caseCode?: string | null
  /** Канал каталога (SHOP, EVENT, HOURS, SUB…); нет — вещь пришла из ручки магазина. */
  channel?: string | null
  /** Доступ каталога (PURCHASE, FREE, PLUS…). */
  access?: string | null
}

/** Вещь магазина: канал SHOP и доступ PURCHASE (чего служба не прислала, то не мешает). */
const fromShop = (it: ChestOnlyLike) => (!it.channel || it.channel.toUpperCase() === 'SHOP') && (!it.access || it.access.toUpperCase() === 'PURCHASE')

/**
 * Код ящика, из которого выпадает вещь; null — вещь продаётся как обычно.
 * Пустая строка — вещь только из ящиков, но какого именно, служба не сказала: ведём в раздел «Ящики».
 */
export function chestOf(it: ChestOnlyLike | null | undefined): string | null {
  if (!it) return null
  const relic = String(it.rarity ?? '').toUpperCase() === 'RELIC' && fromShop(it)
  if (!it.caseOnly && !relic) return null
  return it.caseCode || (relic ? MYTHIC_CASE : '')
}

/**
 * Просьба открыть окно ящика. Раздел «Ящики» грузится лениво: просьбу забирает CasesSection,
 * когда список ящиков пришёл. Старше минуты — не выполняется (человек ушёл, окно само не всплывает).
 */
export const useChestAsk = create<{ code: string | null; at: number }>(() => ({ code: null, at: 0 }))

const ASK_TTL_MS = 60_000

/** Забрать просьбу: код ящика или null, если просьбы нет или она устарела. Забранная просьба гасится. */
export function takeChestAsk(now = Date.now()): string | null {
  const { code, at } = useChestAsk.getState()
  if (code === null) return null
  useChestAsk.setState({ code: null, at: 0 })
  return now - at <= ASK_TTL_MS ? code : null
}

/** «Открыть сундук»: магазин, раздел «Ящики» и окно нужного ящика. */
export function openChest(code: string) {
  useChestAsk.setState({ code, at: Date.now() })
  void import('../../lib/openShopAt').then((m) => m.openShopAt('shop-cases'))
}
