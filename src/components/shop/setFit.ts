import { wearSlot } from '../../lib/wearSlots'
import type { ItemRef, SetColorwayView, SetView } from '../../lib/rubies'
import { rarityRank } from './rarity'

/** Места, которые закрывает костюм целиком: верх, штаны и юбка при нём не надеваются. */
const COVERED_BY_BODY = ['TOP', 'PANTS', 'SKIRT']

export interface FitOpts {
  /** Гардероб: на место встаёт своя вещь, если есть, а не самая дорогая из набора. */
  ownedFirst?: boolean
}

/**
 * Что из набора встаёт на фигуру. В «Новогоднем наборе» полсотни вещей на одни и те же места: на персонаже
 * из каждого места одна вещь, самая дорогая, при ничьей — редкая (в гардеробе сначала своя). Остальные у игрока
 * появляются при покупке.
 */
export function fitSlots(way: SetColorwayView, opt: FitOpts = {}): ItemRef[] {
  type X = SetColorwayView['items'][number]
  const better = (x: X, cur: X) => {
    if (opt.ownedFirst && x.owned !== cur.owned) return x.owned
    return x.price > cur.price || (x.price === cur.price && rarityRank(x.item.rarity) > rarityRank(cur.item.rarity))
  }
  const best = new Map<string, X>()
  for (const x of way.items) {
    const cur = best.get(wearSlot(x.item.slot))
    if (!cur || better(x, cur)) best.set(wearSlot(x.item.slot), x)
  }
  const body = best.has('FULL_BODY')
  return way.items.filter((x) => best.get(wearSlot(x.item.slot)) === x && !(body && COVERED_BY_BODY.includes(x.item.slot))).map((x) => x.item)
}

/**
 * Что из расцветки надевается на персонажа: у обычного набора все вещи, у сезонного («Вся зима») по одной
 * на место через fitSlots. Гардероб надевал «Вся зима» целиком, все 49 вещей разом (portal fa724fe3).
 * Два предмета на одно место — тоже сезонный набор, даже если служба не пометила его `bundle`.
 */
export function wornOf(set: Pick<SetView, 'bundle'> | undefined, way: SetColorwayView, opt: FitOpts = {}): ItemRef[] {
  const slots = new Set(way.items.map((x) => x.item.slot))
  if (set?.bundle || slots.size < way.items.length) return fitSlots(way, opt)
  if (slots.has('HEAD') && slots.has('HAT')) {
    const items = way.items.filter((x) => wearSlot(x.item.slot) === 'HAT')
    const [head] = fitSlots({ ...way, items }, opt)
    return way.items.map((x) => x.item).filter((item) => wearSlot(item.slot) !== 'HAT' || item === head)
  }
  return way.items.map((x) => x.item)
}

/** Цена недостающих вещей поштучно. Свои не в счёт: `fullPrice` службы их считает, и рядом с «−20%» зачёркнутое давало −41%. */
export const apartSum = (way: SetColorwayView) => way.items.reduce((a, x) => a + (x.owned ? 0 : x.price), 0)

/** Код оплаты набора: по нему незавершённая оплата узнаёт свой набор и расцветку. */
export const setKey = (set: SetView, way: SetColorwayView) => 'set:' + set.id + (way.name ? '~' + way.name : '')
