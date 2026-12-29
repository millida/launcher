import type { CaseReward, Rarity } from '../../lib/rubies'
import { showOrder, type Shown } from './fx/plan'
import { openOfRewards, type RevealData } from './revealData'

/** `hero` — на герое, `more` — остальные вещи рядом, лучшая первой, `spare` — рубины и осколки. */
export interface Prize {
  hero: Shown
  more: Shown[]
  spare: CaseReward[]
}

/** «Надеть» — только то, что стало твоим: недособранный фрагмент не надевается (владелец 20.12). */
export const wearable = (r: CaseReward): boolean => !!r.item && !r.dup && (r.kind !== 'fragments' || !!r.frag?.done)

/**
 * Что покажет ролик: он снят под одного героя с одной вещью. Рубины и осколки рядом с ней — строкой под именем, выпал кусок вещи —
 * герой примеряет её целиком, а под именем полоса «собери ещё». Одни монеты — герой держит их над головой. Вещей несколько или
 * открыли пачку — на герое самая ценная. Наград нет вовсе — null.
 */
export function heroOf(data: RevealData): Prize | null {
  const opens = Array.isArray(data) ? [openOfRewards(data)] : data.opens
  const list = showOrder(opens.flatMap((o) => o.rewards))
  const items = list.filter(({ r }) => r.item).reverse()
  const hero = items[0] ?? list[0]
  if (!hero) return null
  // Рубины приходят двумя строками — за открытие и за повтор: человеку это одно число.
  const spare: CaseReward[] = []
  for (const { r } of list.filter((x) => x !== hero && !x.r.item)) {
    const same = spare.findIndex((x) => x.kind === r.kind)
    if (same < 0) spare.push(r)
    else spare[same] = { ...spare[same]!, amount: (spare[same]!.amount ?? 0) + (r.amount ?? 0) }
  }
  return { hero, more: items.slice(1), spare }
}

/** Сколько места в кадре у героя с вещью, блоки: в стороны до края окна и до имени, вверх до кромки (в окне 16:9 запись 16:10 срезана). */
const ROOM_X = 2.2
const ROOM_TOP = 1.86
const BEHIND = new Set(['WINGS', 'BACK', 'CAPE'])
/** Имя названо → повернулся спиной → постоял → лицом. Плащ продают со спины: он так и стоит, вполоборота. */
const WAIT_S = 1
const TURN_S = 0.7
const BACK_S = 2.8

const ease = (k: number) => k * k * (3 - 2 * k)

/** Угол, на который герой повёрнут спиной через `s` секунд после имени. */
export function turnAt(slot: string, s: number): number {
  if (!BEHIND.has(slot) || s <= WAIT_S) return 0
  const away = Math.min(1, (s - WAIT_S) / TURN_S)
  if (slot === 'CAPE') return ease(away) * Math.PI * 0.84
  const home = Math.min(1, Math.max(0, (s - WAIT_S - TURN_S - BACK_S) / TURN_S))
  return ease(away) * Math.PI + ease(home) * Math.PI
}

/** Во сколько раз герой меньше, чтобы вещь вошла целиком: `side` и `top` — сколько она занимает от середины тела. */
export const fitOf = (side: number, top: number): number => Math.max(0.5, Math.min(1, ROOM_X / side, ROOM_TOP / top))

const STEPS: readonly Rarity[] = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'RELIC']
/** Up to which step the light of the seams climbs. Coins keep it grey: nobody knows it from the blows. */
export const rankOf = (r: CaseReward): number => (r.item ? Math.max(0, STEPS.indexOf(r.item.rarity)) : 0)
