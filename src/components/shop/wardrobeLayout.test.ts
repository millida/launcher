import { describe, expect, test } from 'bun:test'
import type { SetColorwayView, SetView } from '../../lib/rubies'
import { tabOfAnchor } from '../../state/shopTab'
import { caseShelf, catAnchor, itemStats, ITEM_CATEGORIES, orderSets, rarestItems, SHOP_ANCHORS, SKIN_ANCHORS, wideFill } from './wardrobeLayout'

describe('wardrobe layout', () => {
  test('every section of the bar has its own anchor on its own tab', () => {
    const shop = [...SHOP_ANCHORS.map(({ id }) => id), ...ITEM_CATEGORIES.map(({ id }) => catAnchor(id))]
    const skins = SKIN_ANCHORS.map(({ id }) => id)
    expect(new Set([...shop, ...skins]).size).toBe(19)
    expect(shop.every((id) => tabOfAnchor(id) === 'shop')).toBe(true)
    expect(skins.every((id) => tabOfAnchor(id) === 'skins')).toBe(true)
  })

  test('the showcase has twelve places in total and every row is full', () => {
    const cases = ['newyear', 'wings', 'pets', 'effects', 'capes', 'mythic', 'emotes', 'hats', 'starter', 'shards'].map((id) => ({ id }))
    expect([wideFill(10, 4), wideFill(11, 4), wideFill(12, 4), wideFill(9, 2)]).toEqual([2, 1, 0, 1])
    expect(caseShelf(cases, new Set(), 0, true).map((c) => c.id)).toEqual(cases.map((c) => c.id))
    expect(caseShelf(cases, new Set(), 6, true).map((c) => c.id)).toEqual(['newyear', 'wings', 'effects', 'mythic', 'shards'])
    expect(caseShelf(cases, new Set(['pets']), 8, true).map((c) => c.id)).toEqual(['pets', 'mythic', 'shards'])
    expect(caseShelf(cases, new Set(['pets', 'capes']), 11, true).map((c) => c.id)).toEqual(['pets', 'capes'])
  })

  test('the chest preview shows the rarest items, one colour of each', () => {
    const it = (code: string, rarity: 'COMMON' | 'EPIC' | 'MYTHIC') => ({ code, rarity })
    const items = [it('A', 'COMMON'), it('B~red', 'EPIC'), it('B~blue', 'EPIC'), it('C', 'MYTHIC'), it('D', 'EPIC')]
    expect(rarestItems(items, 3).map((i) => i.code)).toEqual(['C', 'B~red', 'D'])
    expect(rarestItems(items, 9)).toHaveLength(4)
  })

  test('set sorting uses its own price, rarity and item statistics', () => {
    const set = (id: string, codes: string[], price: number): SetView => ({
      id, title: id, theme: 'flame', ofDay: false,
      colorways: [{ name: '', color: null, items: codes.map((code) => ({ item: { code, name: code, slot: 'HAT', rarity: 'COMMON', preview: null }, price, owned: false })), fullPrice: price, price, discountPct: 0, have: 0 }],
    })
    const sets = [set('cheap', ['A'], 100), set('popular', ['B~red'], 200), set('new', ['C'], 300)]
    const stats = itemStats([
      { id: 'A', sales30d: 1, releasedAt: '2026-01-01' },
      { id: 'B~blue', baseId: 'B', sold30d: 30, releasedAt: '2026-02-01' },
      { id: 'C', sold30d: 2, releasedAt: '2026-12-01' },
    ])
    const wayOf = (item: SetView) => item.colorways[0]!
    const rankOf = (way: SetColorwayView) => way.price / 100
    const ids = (sort: Parameters<typeof orderSets>[1]) => orderSets(sets, sort, wayOf, stats, rankOf, 3).map((item) => item.id)
    expect(ids('asc')).toEqual(['cheap', 'popular', 'new'])
    expect(ids('desc')).toEqual(['new', 'popular', 'cheap'])
    expect(ids('pop')).toEqual(['popular', 'new', 'cheap'])
    expect(ids('new')).toEqual(['new', 'popular', 'cheap'])
    expect(ids('rar')).toEqual(['new', 'popular', 'cheap'])
  })
})
