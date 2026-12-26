import type { CaseReward } from '../../lib/rubies'
import { rarityRank } from '../shop/rarity'
import type { Shown } from './fx/plan'
import { heroOf, type Prize } from './filmPlan'
import type { RevealData } from './revealData'

/**
 * Несколько сундуков подряд («1 · 10»): по призу на сундук, лучший — последним, чтобы ряд шёл к нему, а не от него. Первый показывается
 * целиком, остальные — тем же плеером с меньшим числом ударов. Один сундук — ряд из одного.
 */
export function rowOf(data: RevealData): Prize[] {
  if (Array.isArray(data)) return [heroOf(data)].filter((p): p is Prize => !!p)
  const list = data.opens.flatMap((o) => heroOf({ opens: [o] }) ?? [])
  const weight = ({ hero: { r } }: Prize) => (r.item ? rarityRank(r.item.rarity) + (r.dup || (r.kind === 'fragments' && !r.frag?.done) ? 0 : 0.5) : -1)
  return list.map((p, i) => ({ p, i })).sort((a, b) => weight(a.p) - weight(b.p) || a.i - b.i).map((x) => x.p)
}

/** Вещь итога: сколько раз выпала и сколько осколков пришло за повторы. */
export interface Won {
  s: Shown
  n: number
  back: number
}
export interface RowSum {
  /** Вещи всех сундуков, лучшие первыми; одинаковые — одной карточкой. */
  things: Won[]
  rubies: number
  /** Без тех, что пришли за повтор: они стоят на карточке самой вещи. */
  shards: number
}

const sumOf = (list: readonly CaseReward[], kind: CaseReward['kind']) => list.reduce((n, r) => n + (r.kind === kind && !r.item ? r.amount ?? 0 : 0), 0)

/** Итог ряда одной сеткой: вещи, за ними рубины, последними осколки — тот же порядок, что в окне «что внутри». */
export function rowSum(row: readonly Prize[]): RowSum {
  const things = new Map<string, Won>()
  const spare: CaseReward[] = []
  for (const p of row) {
    spare.push(...p.spare)
    for (const s of [p.hero, ...p.more]) {
      if (!s.r.item) {
        spare.push(s.r)
        continue
      }
      const key = s.r.item.code
      const was = things.get(key)
      if (!was) things.set(key, { s, n: 1, back: s.back ?? 0 })
      else {
        was.n++
        was.back += s.back ?? 0
        // Кусочки одной вещи: на карточке — сколько собрано после последнего, набежало за весь ряд.
        if (s.r.kind === 'fragments' && was.s.r.kind === 'fragments') {
          const last = (s.r.frag?.have ?? 0) >= (was.s.r.frag?.have ?? 0) ? s : was.s
          was.s = { ...last, r: { ...last.r, amount: (was.s.r.amount ?? 0) + (s.r.amount ?? 0) } }
        }
        // Первая была новой, вторая — повтор: карточка остаётся новой.
        else if (was.s.r.dup && !s.r.dup) was.s = s
      }
    }
  }
  const list = [...things.values()].sort((a, b) => rarityRank(b.s.r.item!.rarity) - rarityRank(a.s.r.item!.rarity))
  return { things: list, rubies: sumOf(spare, 'rubies'), shards: sumOf(spare, 'shards') }
}

/** «Надеть всё лучшее»: по одной вещи на каждое место тела, самая редкая. Кусочки и то, что не носят, не в счёт. */
export function bestLook(things: readonly Won[], placeOf: (r: CaseReward) => string | null): CaseReward[] {
  const out = new Map<string, CaseReward>()
  for (const { s: { r } } of things) {
    if (!r.item || (r.kind === 'fragments' && !r.frag?.done)) continue
    const place = placeOf(r)
    const was = place && out.get(place)
    if (place && (!was || rarityRank(r.item.rarity) > rarityRank(was.item!.rarity))) out.set(place, r)
  }
  return [...out.values()]
}
