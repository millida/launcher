import { describe, expect, test } from 'bun:test'
import type { SetColorwayView, SetView } from '../../lib/rubies'
import { tabOfAnchor } from '../../state/shopTab'
import { caseShelf, catAnchor, itemStats, ITEM_CATEGORIES, orderSets, rarestItems, shelfCols, SHOP_ANCHORS, SKIN_ANCHORS } from './wardrobeLayout'

describe('wardrobe layout', () => {
  test('every section of the bar has its own anchor on its own tab', () => {
    const shop = [...SHOP_ANCHORS.map(({ id }) => id), ...ITEM_CATEGORIES.map(({ id }) => catAnchor(id))]
    const skins = SKIN_ANCHORS.map(({ id }) => id)
    expect(new Set([...shop, ...skins]).size).toBe(20)
    expect(shop.every((id) => tabOfAnchor(id) === 'shop')).toBe(true)
    expect(skins.every((id) => tabOfAnchor(id) === 'skins')).toBe(true)
  })

  test('the showcase hides no chest: own ones first, the rest after them', () => {
    const cases = ['newyear', 'wings', 'pets', 'effects', 'capes', 'mythic', 'emotes', 'hats', 'starter', 'shards'].map((id) => ({ id }))
    expect(caseShelf(cases, new Set())).toEqual(cases)
    const own = caseShelf(cases, new Set(['pets', 'capes'])).map((c) => c.id)
    expect(own.slice(0, 2)).toEqual(['pets', 'capes'])
    expect(own).toHaveLength(cases.length)
  })

  test('the last row of chests is as full as the width allows', () => {
    const at = (width: number) => [10, 11, 12, 13].map((n) => shelfCols(width, n))
    expect(at(1017), 'a 1440 window').toEqual([5, 6, 6, 5])
    expect(at(837), 'a 1200 window').toEqual([5, 4, 4, 5])
    expect(shelfCols(600, 11)).toBe(4)
    expect(shelfCols(400, 11)).toBe(2)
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
