import { describe, expect, test } from 'bun:test'
import { collect, parseOwned, parseRarities, raritiesOf, rarestOf, shareOf, topOf, trophiesOf, worthOf, type Owned, type Rarities } from './collection'
import type { CosmeticItem } from './gameProfile'

const item = (id: string, rarity: string, over: Partial<CosmeticItem> = {}): CosmeticItem => ({ id, name: id, slot: 'HAT', access: 'PURCHASE', channel: 'SHOP', rarity, ...over })
const catalog = [
  item('HALO', 'UNCOMMON'),
  item('BUN', 'COMMON', { priceRubies: 100 }),
  item('W~white', 'LEGENDARY', { baseId: 'W', slot: 'WINGS', priceRubies: 900 }),
  item('W~black', 'MYTHIC', { baseId: 'W', slot: 'WINGS', priceRubies: 1500 }),
  item('CAPE', 'RELIC', { slot: 'CAPE', priceRubies: 3000 }),
  item('OLD', 'RARE', { channel: 'LEGACY' }),
  item('DANCE', 'EPIC', { slot: 'EMOTE', priceRubies: 500 }),
  item('B1', 'EPIC', { slot: 'BANNER' }),
]
const rare: Rarities = { players: 300_000, items: { HALO: 280_000, BUN: 9, 'W~white': 800, 'W~black': 12, CAPE: 1500, OLD: 50, DANCE: 40 }, sizes: [[1, 270_000], [2, 150_000], [6, 9_000], [40, 3]], gone: [] }
const own: Owned = { items: ['HALO', 'BUN', 'W', 'CAPE', 'OLD', 'DANCE', 'B1', 'HIDDEN'], variants: { W: ['white', 'black'] }, numbers: { 'W~black': 4, CAPE: 900, DANCE: 1, BUN: 9 } }
const codes = (list: { ref: { code: string } }[]) => list.map((t) => t.ref.code)

describe('the collection of a player', () => {
  const all = collect(own, catalog, rare)
  test('every colour is a thing of its own; page decorations and things the catalogue does not know are not things', () => {
    expect(codes(all).sort()).toEqual(['BUN', 'CAPE', 'DANCE', 'HALO', 'OLD', 'W~black', 'W~white'])
    expect(worthOf(all)).toBe(100 + 900 + 1500 + 3000 + 500)
  })
  test('the rarest come first, and a cheap thing nobody took does not pass the dear ones', () => {
    expect(codes(all)).toEqual(['W~black', 'W~white', 'CAPE', 'DANCE', 'OLD', 'BUN', 'HALO'])
  })
  test('pinned things lead in the order they were pinned', () => {
    const list = collect(own, catalog, rare, ['HALO', 'OLD', 'GONE'])
    expect(codes(list).slice(0, 3)).toEqual(['HALO', 'OLD', 'W~black'])
    expect(list.filter((t) => t.pinned)).toHaveLength(2)
    expect(rarestOf(list)!.ref.code).toBe('W~black')
    expect(rarestOf([])).toBeUndefined()
    expect(rarestOf(all.filter((t) => ['DANCE', 'HALO'].includes(t.base)))!.base).toBe('HALO')
    expect(rarestOf(all.filter((t) => t.base === 'DANCE'))!.base).toBe('DANCE')
  })
  test('without the counts of the service the step of rarity decides, and nothing is made up', () => {
    const list = collect({ ...own, numbers: {} }, catalog, { players: 0, items: {}, sizes: [], gone: [] })
    expect(codes(list).slice(0, 3)).toEqual(['CAPE', 'W~black', 'W~white'])
    expect(list.every((t) => !t.owners && !t.no && shareOf(t.owners, 0) === null)).toBe(true)
  })
  test('a season that is over takes its things off sale', () => {
    expect(collect(own, catalog, rare).filter((t) => t.gone).map((t) => t.base)).toEqual(['OLD'])
    expect(codes(collect(own, catalog, { ...rare, gone: ['CAPE', 'W~white'] }).filter((t) => t.gone)).sort()).toEqual(['CAPE', 'OLD', 'W~white'])
  })
})

describe('how rare it is', () => {
  const flat = (s: string) => s.replace(/\s/g, ' ')
  const say = (owners: number, players = 300_000) => {
    const s = shareOf(owners, players)
    return s && flat('one' in s ? '1 из ' + s.one : s.pct)
  }
  test('a share of players, for the very rare «1 of N», for the common nothing', () => {
    expect(say(180)).toBe('0,06 %')
    expect(say(30)).toBe('0,01 %')
    expect(say(25)).toBe('1 из 12 000')
    expect(say(5)).toBe('1 из 60 000')
    expect(say(6900)).toBe('2,3 %')
    expect(say(15_001)).toBeNull()
    expect(say(0)).toBeNull()
    expect(say(5, 0)).toBeNull()
  })
  test('the place by the size of the collection is told only to the best quarter', () => {
    expect(flat(topOf(6, rare)!)).toBe('3 %')
    expect(flat(topOf(41, rare)!)).toBe('0,01 %')
    expect(topOf(2, rare)).toBeNull()
    expect(topOf(0, rare)).toBeNull()
    expect(topOf(6, { ...rare, sizes: [] })).toBeNull()
  })
})

describe('the shelf of trophies', () => {
  const server = (name: string, rank: number | null, seasons = 0) => ({ name, slug: name, ip: name, icon: null, hours: 9, rank, of: 400, seasons })
  const all = collect(own, catalog, rare)
  test('what cannot be bought: the record, the cups, the thing off sale, the earliest number', () => {
    const list = trophiesOf(all, { kills: { best: 14, again: false }, servers: [server('far', 11), server('two', 2), server('one', 1, 2), server('three', 3)] })
    expect(list.map((t) => t.kind)).toEqual(['streak', 'cup', 'cup', 'gone', 'first'])
    expect(list.map((t) => ('gold' in t ? t.gold : null))).toEqual([true, true, false, null, null])
    expect(list.map((t) => ('thing' in t ? t.thing.base : 'server' in t ? t.server : ''))).toEqual(['', 'one', 'two', 'OLD', 'W'])
  })
  test('a lone thing is not left on a long shelf: the next early numbers join it up to three', () => {
    const list = trophiesOf(collect({ ...own, numbers: { 'W~black': 4, HALO: 30, BUN: 9, CAPE: 80 } }, catalog, { ...rare, gone: [] }).filter((t) => !t.gone), { kills: null, servers: [] })
    expect(list.map((t) => ('thing' in t ? t.thing.no : 0))).toEqual([4, 9, 30])
    expect(trophiesOf(all, { kills: null, servers: [server('one', 1)] }).map((t) => t.kind)).toEqual(['cup', 'gone', 'first'])
  })
  test('a record is gold from eleven, or when it was beaten twice', () => {
    const gold = (best: number, again = false) => (trophiesOf([], { kills: { best, again }, servers: [] })[0] as { gold: boolean }).gold
    expect([gold(10), gold(11), gold(3, true)]).toEqual([false, true, true])
  })
  test('nothing to show — no shelf; a late number is not a trophy', () => {
    expect(trophiesOf([], { kills: null, servers: [server('far', 4)] })).toEqual([])
    expect(trophiesOf(all.filter((t) => t.base === 'CAPE'), { kills: null, servers: [] })).toEqual([])
  })
})

describe('answers of the service', () => {
  test('garbage gives an empty answer, not a broken page', () => {
    expect(parseOwned(null)).toEqual({ items: [], variants: {}, numbers: {} })
    expect(parseOwned({ items: ['A', 5], variants: { A: ['red', null] }, numbers: { A: 3, B: 'x', C: 0 } })).toEqual({ items: ['A'], variants: { A: ['red'] }, numbers: { A: 3 } })
    expect(parseRarities({ players: '5', items: { A: 2, B: -1 }, sizes: [[5, 10], [1, 40], 'x', [2]], gone: ['A', 1] })).toEqual({ players: 0, items: { A: 2 }, sizes: [[1, 40], [5, 10]], gone: ['A'] })
  })
  test('the old service counts by thing: the page takes that count until the daily one comes', () => {
    const flex = { players: 400_000, owners: { W: 53 } }
    expect(raritiesOf(null, flex)).toEqual({ players: 400_000, items: { W: 53 }, sizes: [], gone: [] })
    expect(raritiesOf(rare, flex)).toBe(rare)
    expect(collect(own, catalog, raritiesOf(null, flex)).find((t) => t.ref.code === 'W~black')!.owners).toBe(53)
  })
})
