import { hasParticles } from '../../lib/cosmeticParticleData'
import type { CaseContents, ItemRef } from '../../lib/rubies'
import type { Coin } from './CaseShowcase'
import { rarityRank } from './rarity'
import { rarestItems } from './wardrobeLayout'

export type Way = CaseContents['items'][number]
export interface Tile {
  base: string
  way: Way
  owned: boolean
  rank: number
}

/** Сколько вещей парит вокруг сундука. */
const FLOAT = 6

/** Картинка эмоции и эффекта — фигура игрока: мелко её не разобрать. */
const isFigure = (slot: string) => hasParticles(slot) || slot === 'EMOTE'

/** Вещи вокруг сундука: самые редкие, сначала из разных мест на теле. Фигуры игрока — только если больше нечего. */
export function floatItems(items: readonly ItemRef[], n = FLOAT): ItemRef[] {
  const solid = items.filter((it) => !isFigure(it.slot))
  const best = rarestItems(solid.length ? solid : items, 24)
  const slots = new Set<string>()
  const lead = best.filter((it) => !slots.has(it.slot) && slots.add(it.slot))
  return [...lead, ...best.filter((it) => !lead.includes(it))].slice(0, n)
}

/** Одна плитка на базовую вещь (расцветки сливаются), от самых редких. */
export function tiles(items: Way[]): Tile[] {
  const map = new Map<string, Tile & { all: boolean }>()
  for (const w of items) {
    const base = w.item.code.split('~')[0]!
    const g = map.get(base)
    if (!g) map.set(base, { base, way: w, owned: w.owned, all: w.owned, rank: rarityRank(w.item.rarity) })
    else {
      g.all = g.all && w.owned
      g.owned = g.all
      // Карточка показывает самую редкую расцветку: по ней стоит и в ряду.
      if (rarityRank(w.item.rarity) > g.rank) {
        g.way = w
        g.rank = rarityRank(w.item.rarity)
      }
    }
  }
  return [...map.values()].sort((a, b) => b.rank - a.rank)
}

export type Prize = { tile: Tile } | { coin: Coin }

/** Одна сетка (владелец 25.12.2026): вещи от лучших к обычным, за ними рубины, последними осколки. То, что падает всегда, — в самом конце. */
export function prizeList(tiles: readonly Tile[], coins: readonly Coin[]): Prize[] {
  const last = (c: Coin) => Number(c.kind === 'shards') * 2 + Number(!!c.always)
  return [...tiles.map((tile) => ({ tile })), ...[...coins].sort((a, b) => last(a) - last(b)).map((coin) => ({ coin }))]
}
